#!/usr/bin/env bash
# Testet scripts/new-addon.sh in einer temporären Kopie des Repositorys (README.md, .github/,
# scripts/, templates/): Fehlerfälle ändern nichts, ein neues Add-on enthält keine Platzhalter
# mehr und ist in README, Issue-Vorlagen, Issue-Labels und dependabot.yml eingetragen.
#
# Aufruf:
#   scripts/test-new-addon.sh          # nur die Prüfungen oben (wenige Sekunden)
#   scripts/test-new-addon.sh --full   # zusätzlich npm ci, npm run check und npm run build:all
#                                      # im neuen Add-on (braucht Node.js 24 und Netzzugriff)
set -euo pipefail

full=false
case "${1:-}" in
  '') ;;
  --full) full=true ;;
  *) echo "Aufruf: $0 [--full]" >&2; exit 2 ;;
esac

root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/test-new-addon.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

failures=0
pass() { echo "  ok: $*"; }
fail() { echo "  FEHLER: $*" >&2; failures=$((failures + 1)); }
check() { # <Beschreibung> <Befehl…>
  local label=$1
  shift
  if "$@" > /dev/null 2>&1; then pass "$label"; else fail "$label"; fi
}

# Repository-Teile kopieren, die das Skript liest oder ändert (ohne Build-Ausgaben)
repo="$tmp/repo"
mkdir "$repo"
(cd "$root" && tar cf - --exclude=node_modules --exclude=dist --exclude=coverage \
  --exclude=.angular README.md .github scripts templates) | tar xf - -C "$repo"
mkdir "$repo/vorhanden"
cp -R "$repo" "$tmp/orig"
script="$repo/scripts/new-addon.sh"
tracked="README.md .github/ISSUE_TEMPLATE/bug_report.yml .github/ISSUE_TEMPLATE/feature_request.yml
  .github/ISSUE_TEMPLATE/config.yml .github/workflows/issue-labels.yml .github/dependabot.yml"

unchanged() {
  diff -r "$tmp/orig" "$repo" > /dev/null
}

expect_error() { # <Beschreibung> <Argumente…>
  local label=$1
  shift
  if "$script" "$@" > "$tmp/out" 2>&1; then
    fail "$label: Skript hätte fehlschlagen müssen"
  elif ! unchanged; then
    fail "$label: Repository wurde trotz Fehler verändert"
  else
    pass "$label ($(grep -m1 '^Fehler' "$tmp/out" || echo 'Aufruf'))"
  fi
}

echo "Fehlerfälle:"
expect_error "zu wenige Argumente" foo "Foo"
expect_error "slug mit Bindestrich" foo-bar "Foo" mdi:star
expect_error "slug mit Großbuchstaben" Foo "Foo" mdi:star
expect_error "slug beginnt mit Ziffer" 1foo "Foo" mdi:star
expect_error "Ziel existiert" vorhanden "Foo" mdi:star
expect_error "reservierter slug" templates "Foo" mdi:star
expect_error "ungültiges Icon" foo "Foo" "mdi:Star Bar"
expect_error "Name mit Anführungszeichen" foo 'Foo "Bar"' mdi:star
expect_error "leerer Name" foo " " mdi:star
expect_error "Beschreibung mit &" foo "Foo" mdi:star "Foo & Bar"

echo "Neues Add-on anlegen:"
slug=test_addon
name="Test: Add-on"
description="Testbeschreibung mit Doppelpunkt: und einem Text, der in der README umbrochen werden muss, weil er lang ist"
if "$script" "$slug" "$name" calendar-clock "$description" > "$tmp/out" 2>&1; then
  pass "Skript läuft durch"
else
  cat "$tmp/out" >&2
  fail "Skript läuft durch"
fi

addon="$repo/$slug"
check "Verzeichnis $slug angelegt" test -d "$addon"
check "config.yaml statt config.yaml.template" test -f "$addon/config.yaml" -a ! -e "$addon/config.yaml.template"
for d in node_modules dist coverage .angular; do
  check "kein $d kopiert" test ! -e "$addon/$d"
done
if grep -rniE 'neues add-on|new.?addon|mdi:puzzle' "$addon"; then
  fail "keine Platzhalter übrig"
else
  pass "keine Platzhalter übrig"
fi
check "config.yaml ohne Kommentar am Anfang" grep -q '^name: ' <(head -n 1 "$addon/config.yaml")
check "config.yaml: name" grep -qxF "name: 'Test: Add-on'" "$addon/config.yaml"
check "config.yaml: slug" grep -qx "slug: $slug" "$addon/config.yaml"
check "config.yaml: version 0.1.0" grep -qx "version: '0.1.0'" "$addon/config.yaml"
check "config.yaml: stage experimental" grep -qx 'stage: experimental' "$addon/config.yaml"
check "config.yaml: watchdog" grep -qxF 'watchdog: http://[HOST]:[PORT:8099]/api/health' "$addon/config.yaml"
check "config.yaml: image vorbereitet, noch nicht aktiv" \
  grep -qxF "# image: ghcr.io/dunuld/{arch}-addon-$slug" "$addon/config.yaml"
check "config.yaml: panel_icon" grep -qx 'panel_icon: mdi:calendar-clock' "$addon/config.yaml"
check "config.yaml: panel_title" grep -qxF "panel_title: 'Test: Add-on'" "$addon/config.yaml"
check "CHANGELOG beginnt mit 0.1.0" grep -q '^## 0.1.0' <(grep -m1 '^## ' "$addon/CHANGELOG.md")
check "package.json: name" grep -q '"name": "test-addon"' "$addon/package.json"
check "package-lock.json: name" grep -q '"name": "test-addon"' "$addon/package-lock.json"
check "angular.json: Projekt TestAddon" grep -q '"TestAddon"' "$addon/angular.json"
check "config.ts: staticDir" grep -q 'dist/TestAddon/browser' "$addon/server/src/config.ts"
check "theme.service.ts: STORAGE_KEY" grep -q "'test-addon-theme'" "$addon/src/app/core/theme.service.ts"
check "main.ts: Start-Log" grep -qF 'Test: Add-on v${config.version}' "$addon/server/src/main.ts"
check "Dockerfile: Label" grep -qF 'io.hass.name="Test: Add-on"' "$addon/Dockerfile"
check "Dockerfile: Beschreibung" grep -qF "io.hass.description=\"$description\"" "$addon/Dockerfile"
check "README: Badge-URL" grep -q '%2Ftest_addon%2Fconfig.yaml' "$addon/README.md"
check "DOCS: Icon" grep -q 'mdi:calendar-clock' "$addon/DOCS.md"

check "README: Einleitung" grep -qF -- "- **$name** – " "$repo/README.md"
check "README: Abschnitt" grep -qxF "### [$name](./$slug)" "$repo/README.md"
check "README: Badges" grep -qF "[test-addon-releases]: " "$repo/README.md"
check "README: Zeilen höchstens 100 Zeichen (außer Links)" \
  test -z "$(grep -vE '^\[' "$repo/README.md" | awk 'length > 100')"
for form in bug_report feature_request; do
  check "$form: Auswahl" grep -qF -- "- 'Test: Add-on (test_addon)'" "$repo/.github/ISSUE_TEMPLATE/$form.yml"
done
check "Issue-Vorlagen: Dokumentations-Link" grep -qF "/blob/main/$slug/DOCS.md" "$repo/.github/ISSUE_TEMPLATE/config.yml"
check "Issue-Labels: Zuordnung" grep -qF "*'($slug)'*) echo $slug ;;" "$repo/.github/workflows/issue-labels.yml"
check "dependabot: npm und docker" test "$(grep -cx "      - /$slug" "$repo/.github/dependabot.yml")" = 2

# Geänderte YAML-Dateien müssen gültig bleiben (falls PyYAML verfügbar ist)
if python3 -c 'import yaml' 2> /dev/null; then
  for f in .github/ISSUE_TEMPLATE/bug_report.yml .github/ISSUE_TEMPLATE/feature_request.yml \
    .github/ISSUE_TEMPLATE/config.yml .github/workflows/issue-labels.yml .github/dependabot.yml \
    "$slug/config.yaml"; do
    check "gültiges YAML: $f" python3 -c 'import sys, yaml; yaml.safe_load(open(sys.argv[1]))' "$repo/$f"
  done
  check "Dropdown-Wert in YAML" python3 -c '
import sys, yaml
opts = yaml.safe_load(open(sys.argv[1]))["body"][1]["attributes"]["options"]
assert "Test: Add-on (test_addon)" in opts, opts' "$repo/.github/ISSUE_TEMPLATE/bug_report.yml"
  check "dependabot: Add-ons alphabetisch, Grundgerüst am Ende" python3 -c '
import sys, yaml
for u in yaml.safe_load(open(sys.argv[1]))["updates"]:
    d = u.get("directories")
    if d: assert "/test_addon" in d and d[:-1] == sorted(d[:-1]) and d[-1] == "/templates/addon", d' "$repo/.github/dependabot.yml"
else
  echo "  (PyYAML nicht verfügbar – YAML-Prüfung übersprungen)"
fi

echo "Erneuter Aufruf und zweites Add-on:"
cp -R "$repo" "$tmp/orig2"
rm -rf "$tmp/orig"
mv "$tmp/orig2" "$tmp/orig"
expect_error "gleicher slug erneut" "$slug" "$name" mdi:star
if "$script" aaa_first "Erstes" mdi:star > "$tmp/out" 2>&1; then
  pass "zweites Add-on ohne Beschreibung"
else
  cat "$tmp/out" >&2
  fail "zweites Add-on ohne Beschreibung"
fi
check "dependabot: aaa_first steht vor budget_tracker" \
  test "$(grep -A1 -x '      - /aaa_first' "$repo/.github/dependabot.yml" | grep -cx '      - /budget_tracker')" = 2
check "Standardbeschreibung übernommen" grep -q '^description: Grundgerüst' "$repo/aaa_first/config.yaml"
for f in $tracked; do
  check "$f: Eintrag für test_addon noch genau einmal" \
    test "$(grep -c 'test_addon' "$repo/$f")" = "$(grep -c 'test_addon' "$tmp/orig/$f")"
done

if [ "$full" = true ]; then
  echo "npm ci, npm run check und npm run build:all im neuen Add-on:"
  if (cd "$addon" && npm ci --no-audit --no-fund && npm run check && npm run build:all); then
    pass "npm run check und build:all"
  else
    fail "npm run check und build:all"
  fi
  check "Frontend unter dist/TestAddon/browser gebaut" test -f "$addon/dist/TestAddon/browser/index.html"
  check "Server gebaut" test -f "$addon/dist/server/server/src/main.js"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures Prüfung(en) fehlgeschlagen." >&2
  exit 1
fi
echo "Alle Prüfungen bestanden."
