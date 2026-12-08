#!/usr/bin/env bash
# Legt aus dem Grundgerüst templates/addon ein neues Add-on im Repository-Root an.
#
# Aufruf:
#   scripts/new-addon.sh <slug> "<Name>" <mdi-icon> ["<Beschreibung>"]
#
#   slug          Verzeichnisname und Add-on-Slug: a-z, 0-9 und _, beginnt mit einem
#                 Buchstaben, z. B. mein_addon
#   Name          Anzeigename (Add-on Store, Seitenleiste, README), z. B. "Mein Add-on"
#   mdi-icon      Panel-Icon, z. B. mdi:calendar-clock (ohne Präfix wird mdi: ergänzt)
#   Beschreibung  Optional: Kurzbeschreibung für config.yaml, Dockerfile und READMEs
#                 (Standard: die Beschreibung des Grundgerüsts)
#
# Das Skript führt die Schritte aus CONTRIBUTING.md → „Neues Add-on anlegen“ aus:
#   - kopiert templates/addon nach <slug>/ (ohne node_modules, dist, coverage, .angular)
#   - macht aus config.yaml.template die config.yaml (ohne den Kommentar am Anfang,
#     `stage: experimental` und `watchdog` bleiben, `image` bleibt auskommentiert bis zum ersten
#     Release) und ersetzt alle Platzhalter (Neues Add-on, new_addon, new-addon, NewAddon,
#     mdi:puzzle)
#   - trägt das Add-on in README.md, die Issue-Vorlagen, den Workflow Issue-Labels und
#     .github/dependabot.yml ein
#
# Es ändert erst etwas, wenn alle Prüfungen bestanden und alle Einträge vorbereitet sind;
# bei einem Fehler bleibt das Repository unverändert. Benötigt nur bash, awk, sed, grep und find
# (GNU oder BSD/macOS).
set -euo pipefail

usage() {
  sed -n '4,12p' "$0" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

die() {
  echo "Fehler: $*" >&2
  exit 1
}

script_dir=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$script_dir/.." && pwd)
template="$root/templates/addon"
repo_url="https://github.com/dunuld/hassio-addons"

[ $# -ge 3 ] && [ $# -le 4 ] || usage
slug=$1
name=$2
icon=$3
description=${4:-}

# ---- Eingaben prüfen ----

[[ "$slug" =~ ^[a-z][a-z0-9_]*$ ]] \
  || die "Ungültiger slug „$slug“: nur a-z, 0-9 und _ erlaubt, erstes Zeichen ein Buchstabe."
case "$slug" in
  templates | scripts | new_addon) die "Der slug „$slug“ ist reserviert." ;;
esac

# Name und Beschreibung landen in YAML, HTML, TypeScript-Strings, Markdown und im Dockerfile.
check_text() {
  local label=$1 value=$2
  [ -n "${value//[[:space:]]/}" ] || die "$label darf nicht leer sein."
  case "$value" in
    *[\"\'\`\$\\\<\>\&\|]* | *[[:cntrl:]]*)
      die "$label „$value“ enthält unzulässige Zeichen" \
        "(\" ' \` \$ \\ < > & | oder Steuerzeichen)." ;;
  esac
  [ "$value" = "$(printf '%s' "$value" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')" ] \
    || die "$label darf nicht mit Leerzeichen beginnen oder enden."
}
check_text "Name" "$name"
if [ -n "$description" ]; then check_text "Beschreibung" "$description"; fi

icon=${icon#mdi:}
[[ "$icon" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] \
  || die "Ungültiges Icon „$3“: erwartet mdi:<name>, z. B. mdi:calendar-clock."
icon="mdi:$icon"

[ -f "$template/config.yaml.template" ] || die "Grundgerüst $template nicht gefunden."
[ ! -e "$root/$slug" ] || die "Das Verzeichnis $slug existiert bereits."

kebab=$(printf '%s' "$slug" | tr '_' '-')
pascal=$(printf '%s' "$slug" \
  | awk -F_ '{ for (i = 1; i <= NF; i++) printf "%s%s", toupper(substr($i, 1, 1)), substr($i, 2) }')
template_description=$(sed -n 's/^description: *//p' "$template/config.yaml.template")
[ -n "$template_description" ] || die "Keine description in $template/config.yaml.template gefunden."
[ -n "$description" ] || description=$template_description

# YAML-Wert unverändert oder in einfachen Anführungszeichen ausgeben (' ist ausgeschlossen)
yaml_special='^([][{}!*%@,?-]|[0-9.]+$|(true|false|yes|no|on|off|null|~)$)'
yaml_value() {
  if [[ "$1" == *:* || "$1" == *#* || "$1" =~ $yaml_special ]]; then
    printf "'%s'" "$1"
  else
    printf '%s' "$1"
  fi
}

# ---- Änderungen vorbereiten (noch nichts im Repository anfassen) ----

work=$(mktemp -d "${TMPDIR:-/tmp}/new-addon.XXXXXX")
staged="$root/.$slug.new-addon.$$"
cleanup() {
  rm -rf "$work"
  if [ -n "${staged:-}" ]; then rm -rf "$staged"; fi
}
trap cleanup EXIT

# Ziel-Datei → vorbereiteter Inhalt; geschrieben wird erst ganz am Ende
pending=()
stage_file() { # <relativer Pfad> <Datei mit neuem Inhalt>
  pending+=("$1")
  cp "$2" "$work/$(printf '%s' "$1" | tr '/' '_')"
}

# Fügt Zeilen aus $work/insert vor der ersten Zeile ein, die der Regex $2 entspricht
# (nur, wenn $3 noch nicht vorkommt). Gibt die Anzahl der Einfügungen aus.
insert_before() { # <Datei> <Regex> <Kennung bereits vorhanden> <erwartete Anzahl>
  local file=$1 pattern=$2 marker=$3 expected=$4 count
  if grep -qF -- "$marker" "$root/$file"; then
    echo "  $file: Eintrag für $slug ist schon vorhanden – übersprungen."
    return
  fi
  # Muster über ENVIRON statt -v übergeben: -v wertet Escape-Sequenzen aus, gawk macht dabei aus
  # \( ein ( und das Muster passt nicht mehr (mawk lässt es stehen).
  pattern="$pattern" LC_ALL=C awk -v insert="$work/insert" '
    BEGIN { pattern = ENVIRON["pattern"] }
    $0 ~ pattern && !done { while ((getline line < insert) > 0) print line; close(insert); done = 1; n++ }
    { print }
    END { print n + 0 > "/dev/stderr" }
  ' "$root/$file" > "$work/out" 2> "$work/count"
  count=$(cat "$work/count")
  [ "$count" = "$expected" ] || die "$file: Einfügestelle ($pattern) nicht gefunden – Struktur geändert?"
  stage_file "$file" "$work/out"
  echo "  $file: Eintrag ergänzt."
}

# Zeilen umbrechen wie in der README (max. 100 Zeichen); $2 = Einrückung der Folgezeilen
wrap() { # <Text> <Einrückung>
  printf '%s\n' "$1" | awk -v indent="$2" '{
    line = ""
    for (i = 1; i <= NF; i++) {
      if (line != "" && length(line) + 1 + length($i) > 100) { print line; line = indent $i }
      else line = (line == "" ? $i : line " " $i)
    }
    print line
  }'
}

echo "Neues Add-on „$name“ ($slug) wird vorbereitet:"

# README.md: Aufzählung in der Einleitung, Abschnitt unter „Add-ons“ und Badge-Links
if grep -qF "](./$slug)" "$root/README.md"; then
  echo "  README.md: Eintrag für $slug ist schon vorhanden – übersprungen."
else
  wrap "- **$name** – ${description%.}." "  " > "$work/bullet"
  {
    printf '### [%s](./%s)\n\n' "$name" "$slug"
    printf '![Version][%s-version-badge]\n' "$kebab"
    printf '[![GitHub Release][%s-release-badge]][%s-releases]\n' "$kebab" "$kebab"
    printf '![amd64][amd64-badge]\n![aarch64][aarch64-badge]\n\n'
    wrap "_${description%.}._" ""
    printf '\n[Dokumentation](%s/DOCS.md) · [Changelog](%s/CHANGELOG.md)\n\n' "$slug" "$slug"
  } > "$work/section"
  {
    printf '[%s-version-badge]: https://img.shields.io/badge/dynamic/yaml?label=Version&query=%%24.version&url=https%%3A%%2F%%2Fraw.githubusercontent.com%%2Fdunuld%%2Fhassio-addons%%2Fmain%%2F%s%%2Fconfig.yaml\n' "$kebab" "$slug"
    printf '[%s-release-badge]: https://img.shields.io/github/v/release/dunuld/hassio-addons?filter=%s-v*&label=Release\n' "$kebab" "$slug"
    printf '[%s-releases]: %s/releases?q=%s-v&expanded=true\n' "$kebab" "$repo_url" "$slug"
  } > "$work/refs"
  # Aufzählung: vor der Leerzeile über dem Button „Repository zu Home Assistant hinzufügen“
  LC_ALL=C awk -v bullet="$work/bullet" -v section="$work/section" -v refs="$work/refs" '
    function emit(f,   line) { while ((getline line < f) > 0) print line; close(f) }
    { lines[NR] = $0 }
    /^\[!\[Repository zu Home Assistant/ && !button { button = NR }
    /^## Installation/ && !install { install = NR }
    /^\[amd64-badge\]:/ && !amd64 { amd64 = NR }
    END {
      ok = button > 2 && lines[button - 1] == "" && lines[button - 2] ~ /^(- |  )/ && install && amd64
      if (!ok) { print "0" > "/dev/stderr"; exit }
      for (i = 1; i <= NR; i++) {
        if (i == button - 1) emit(bullet)
        if (i == install) emit(section)
        if (i == amd64) emit(refs)
        print lines[i]
      }
      print "3" > "/dev/stderr"
    }
  ' "$root/README.md" > "$work/out" 2> "$work/count"
  [ "$(cat "$work/count")" = 3 ] || die "README.md: Einfügestellen nicht gefunden – Struktur geändert?"
  stage_file README.md "$work/out"
  echo "  README.md: Einleitung, Abschnitt und Badges ergänzt."
fi

# Issue-Vorlagen: Auswahl im Dropdown „Add-on“ (vor dem Grundgerüst)
for form in bug_report feature_request; do
  file=".github/ISSUE_TEMPLATE/$form.yml"
  indent=$(sed -n 's/^\( *\)- Add-on-Grundgerüst (templates\/addon)$/\1/p' "$root/$file" | head -n 1)
  printf '%s- %s\n' "$indent" "$(yaml_value "$name ($slug)")" > "$work/insert"
  insert_before "$file" '^ *- Add-on-Grundgerüst \(templates/addon\)$' "($slug)" 1
done

# Kontakt-Links: Dokumentation des Add-ons (vor der Home Assistant Community)
{
  printf '  - name: %s\n' "$(yaml_value "📖 Dokumentation $name")"
  printf '    url: %s/blob/main/%s/DOCS.md\n' "$repo_url" "$slug"
  printf '    about: %s\n' "$(yaml_value "Installation, Bedienung und häufige Fragen zum Add-on „$name“.")"
} > "$work/insert"
insert_before .github/ISSUE_TEMPLATE/config.yml '^  - name: .*Home Assistant Community' "/$slug/DOCS.md" 1

# Workflow Issue-Labels: Dropdown-Wert „… (<slug>)“ → Label <slug>
file=.github/workflows/issue-labels.yml
indent=$(sed -n "s/^\( *\)'Repository allgemein'\*) echo repository ;;\$/\1/p" "$root/$file" | head -n 1)
printf "%s*'(%s)'*) echo %s ;;\n" "$indent" "$slug" "$slug" > "$work/insert"
insert_before "$file" "^ *'Repository allgemein'\\*\\) echo repository ;;\$" "'($slug)'" 1

# dependabot.yml: in jedem `directories`-Block (npm, docker) alphabetisch einsortieren
file=.github/dependabot.yml
if grep -qE "^ *- /$slug\$" "$root/$file"; then
  echo "  $file: Eintrag für $slug ist schon vorhanden – übersprungen."
else
  LC_ALL=C awk -v slug="$slug" '
    /^ *directories:$/ { block = 1; print; next }
    block {
      entry = ($0 ~ /^ *- \/[a-z0-9_]+$/)
      if (entry) { indent = $0; sub(/-.*/, "", indent); dir = $0; sub(/^ *- \//, "", dir) }
      if (!entry || dir > slug) {
        if (indent == "") indent = "      "
        print indent "- /" slug
        n++; block = 0; indent = ""
      }
    }
    { print }
    END { print n + 0 > "/dev/stderr" }
  ' "$root/$file" > "$work/out" 2> "$work/count"
  count=$(cat "$work/count")
  [ "$count" = 2 ] || die "$file: $count statt 2 directories-Blöcke (npm, docker) gefunden – Struktur geändert?"
  stage_file "$file" "$work/out"
  echo "  $file: Verzeichnis bei npm und docker ergänzt."
fi

# ---- Grundgerüst kopieren und Platzhalter ersetzen ----

mkdir "$staged"
for entry in "$template"/* "$template"/.[!.]*; do
  [ -e "$entry" ] || continue
  case "$(basename "$entry")" in
    node_modules | dist | coverage | .angular | out-tsc | tmp | .data) continue ;;
  esac
  cp -R "$entry" "$staged/"
done
find "$staged" -name '*.log' -type f -exec rm -f {} +

# config.yaml: Kommentar am Anfang entfernen, Werte setzen; stage: experimental bleibt
awk -v name="$(yaml_value "$name")" -v slug="$slug" -v desc="$(yaml_value "$description")" -v icon="$icon" '
  !started && /^#/ { next }
  { started = 1 }
  /^name: / { $0 = "name: " name }
  /^slug: / { $0 = "slug: " slug }
  /^description: / { $0 = "description: " desc }
  /^panel_icon: / { $0 = "panel_icon: " icon }
  /^panel_title: / { $0 = "panel_title: " name }
  { print }
' "$staged/config.yaml.template" > "$staged/config.yaml"
rm "$staged/config.yaml.template"

# Übrige Dateien: Platzhalter ersetzen (Inhalt per cat zurückschreiben, Rechte bleiben erhalten).
# Name/Beschreibung enthalten weder | noch & noch \ (siehe check_text) – sicher als sed-Ersatz.
{ grep -rlIE 'Neues Add-on|new_addon|new-addon|NewAddon|mdi:puzzle' "$staged" || true; } \
  | while IFS= read -r f; do
    sed -e "s|$template_description|$description|g" \
      -e "s|Neues Add-on|$name|g" \
      -e "s|new_addon|$slug|g" \
      -e "s|new-addon|$kebab|g" \
      -e "s|NewAddon|$pascal|g" \
      -e "s|mdi:puzzle|$icon|g" \
      "$f" > "$work/out"
    cat "$work/out" > "$f"
  done

# Kontrolle: Es dürfen keine Platzhalter übrig sein
if leftovers=$(grep -rniE 'neues add-on|new.?addon|mdi:puzzle' "$staged"); then
  echo "$leftovers" >&2
  die "Im neuen Add-on sind noch Platzhalter übrig (siehe oben)."
fi

# ---- Übernehmen ----

mv "$staged" "$root/$slug"
staged=
for file in "${pending[@]+"${pending[@]}"}"; do
  cat "$work/$(printf '%s' "$file" | tr '/' '_')" > "$root/$file"
done

cat << EOF

Add-on „$name“ unter $slug/ angelegt.

Nächste Schritte (siehe CONTRIBUTING.md → „Neues Add-on anlegen“):
  - cd $slug && npm ci && npm run check
  - README.md, DOCS.md und CHANGELOG.md von $slug/ mit Inhalt füllen
  - icon.png und logo.png ergänzen (Checkliste fürs erste Release)
  - zum ersten Release: image in $slug/config.yaml aktivieren (Images baut der Release-Workflow)
  - Backlog-Project: Option „$name“ im Feld „Add-on“ und in .github/workflows/backlog-sync.yml ergänzen
EOF
