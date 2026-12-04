#!/usr/bin/env bash
# Hilfsskript für den Workflow „Monatliches Release“ (.github/workflows/monthly-release.yml).
# Ein Add-on ist jedes Verzeichnis im Repository-Root mit config.yaml; Add-ons mit
# `stage: experimental` werden übersprungen. Das Grundgerüst templates/addon (nur
# config.yaml.template) ist kein Add-on und wird nie veröffentlicht.
#
#   monthly-release.sh plan
#       Gibt die Tags der Add-ons als JSON-Array aus, deren Version aus config.yaml noch kein
#       Release hat, z. B. ["budget_tracker-v1.4.0"]. Ist ONLY gesetzt (JSON-Array von Add-ons),
#       werden nur diese betrachtet.
#
#   monthly-release.sh bump
#       Erhöht für jedes Add-on, das seit dem Tag seiner aktuellen Version Änderungen hat, die
#       Patch-Version (config.yaml, package.json, package-lock.json) und ergänzt CHANGELOG.md um
#       die Commit-Titel. Schreibt eine Markdown-Liste der Änderungen nach stdout (leer = nichts).
#
# Erwartet die vollständige Git-Historie inklusive Tags.
set -euo pipefail

addons() {
  for config in */config.yaml; do
    [ -f "$config" ] || continue
    [ "$(yq -r '.stage // ""' "$config")" = experimental ] && continue
    dirname "$config"
  done
}

version_of() { yq -r '.version' "$1/config.yaml"; }

tag_exists() { git rev-parse -q --verify "refs/tags/$1" >/dev/null; }

plan() {
  local only="${ONLY:-}"
  addons | while read -r addon; do
    if [ -n "$only" ] && ! jq -e --arg a "$addon" 'index($a) != null' <<<"$only" >/dev/null; then
      continue
    fi
    tag="$addon-v$(version_of "$addon")"
    tag_exists "$tag" || echo "$tag"
  done | jq --raw-input --slurp --compact-output 'split("\n") | map(select(length > 0))'
}

bump() {
  local today
  today=$(date -u +%F)
  addons | while read -r addon; do
    version=$(version_of "$addon")
    tag="$addon-v$version"
    # Version ohne Release → wird von „plan“ veröffentlicht, nicht erneut erhöhen.
    tag_exists "$tag" || continue

    commits=$(git log --no-merges --format='%s' "$tag..HEAD" -- "$addon/")
    [ -n "$commits" ] || continue

    if ! [[ "$version" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
      echo "::warning file=$addon/config.yaml::$addon: Version '$version' ist keine reine X.Y.Z-Version, wird nicht automatisch erhöht." >&2
      continue
    fi
    new="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.$((BASH_REMATCH[3] + 1))"

    sed -i -E "s/^version:.*/version: '$new'/" "$addon/config.yaml"
    (cd "$addon" && npm version "$new" --no-git-tag-version --ignore-scripts >/dev/null)

    changelog="$addon/CHANGELOG.md"
    entry=$(printf '## %s (%s)\n\n### Technik\n\n%s\n' "$new" "$today" "$(sed 's/^/- /' <<<"$commits")")
    if [ -f "$changelog" ]; then
      # Neuen Abschnitt vor dem ersten „## “-Abschnitt einfügen
      ENTRY="$entry" awk '!done && /^## / { print ENVIRON["ENTRY"]; print ""; done = 1 } { print } END { if (!done) { print ""; print ENVIRON["ENTRY"] } }' \
        "$changelog" >"$changelog.tmp"
      mv "$changelog.tmp" "$changelog"
    else
      printf '# Changelog\n\n%s\n' "$entry" >"$changelog"
    fi

    echo "- **$(yq -r '.name' "$addon/config.yaml")** (\`$addon\`): $version → $new"
    sed 's/^/  - /' <<<"$commits"
  done
}

case "${1:-}" in
  plan) plan ;;
  bump) bump ;;
  *)
    echo "Aufruf: $0 plan|bump" >&2
    exit 2
    ;;
esac
