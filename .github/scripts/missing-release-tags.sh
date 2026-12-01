#!/usr/bin/env bash
# Ermittelt Add-on-Versionen, für die noch kein Release-Tag <addon>-v<version> existiert, und gibt
# sie als JSON-Array für eine Workflow-Matrix aus (chronologisch sortiert), z. B.
#   [{"addon":"budget_tracker","version":"1.2.0","tag":"budget_tracker-v1.2.0","sha":"…","checks":false}]
# Das Skript ändert nichts (kein Tag, kein Push) und eignet sich daher auch als Trockenlauf.
#
# Regeln je Add-on (jedes Verzeichnis im Repository-Root mit config.yaml):
#   - Betrachtet werden die Commits der First-Parent-Historie von HEAD (Merge-Commits auf main),
#     in denen sich `version` (oder der Status `stage: experimental`) in config.yaml geändert hat.
#   - Nachgezogen werden nur Versionen NACH der neuesten Version, die bereits einen Tag
#     <addon>-v<version> hat. Als Startpunkt zählt auch ein alter Tag ohne Präfix (v<version>,
#     Haushaltsbuch bis 1.1.0), sofern er auf genau diesen Versions-Commit zeigt. Ältere Versionen
#     werden also nie neu getaggt. Add-ons ohne jeden Tag werden komplett betrachtet.
#   - Versionen mit `stage: experimental` werden nicht veröffentlicht.
#   - Ungültige Versionen oder abweichende package.json-Versionen werden als Warnung gemeldet und
#     übersprungen (der Release-Workflow würde sonst fehlschlagen).
#   - checks=true nur für den Commit HEAD_SHA (die gerade gepushte Version); nachgezogene ältere
#     Versionen wurden beim Merge bereits geprüft und laufen auf altem Stand ohne erneute Prüfung.
#
# Erwartet: vollständige Git-Historie; optional HEAD_SHA (Standard: HEAD) und REMOTE (Standard:
# origin). Vorhandene Tags werden per `git ls-remote --tags` beim Remote abgefragt; für Tests kann
# EXISTING_TAGS (Ausgabe im Format von `git ls-remote --tags`) diese Abfrage ersetzen.
# Hinweise und Warnungen gehen als GitHub-Annotationen auf stderr.
set -euo pipefail

head_sha=$(git rev-parse "${HEAD_SHA:-HEAD}^{commit}")
remote="${REMOTE:-origin}"
version_pattern='^[0-9]+\.[0-9]+\.[0-9]+([-.+][0-9A-Za-z.-]+)?$'

if [ -n "${EXISTING_TAGS+x}" ]; then
  ls_remote="$EXISTING_TAGS"
else
  ls_remote=$(git ls-remote --tags "$remote")
fi
# "<tag> <commit>" je Tag; bei annotierten Tags zählt der Commit aus der Zeile "<tag>^{}".
tags=$(awk '{ sub("^refs/tags/", "", $2) }
  $2 ~ /\^\{\}$/ { sub(/\^\{\}$/, "", $2); peeled[$2] = $1; next }
  { direct[$2] = $1 }
  END { for (t in direct) print t, (t in peeled ? peeled[t] : direct[t]) }' <<<"$ls_remote")
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

tag_exists() { awk -v t="$1" '$1 == t { found = 1 } END { exit !found }' <<<"$tags"; }
tag_points_to() { awk -v t="$1" -v c="$2" '$1 == t && $2 == c { found = 1 } END { exit !found }' <<<"$tags"; }

for config in */config.yaml; do
  [ -f "$config" ] || continue
  addon=$(dirname "$config")

  # Versionsstände in chronologischer Reihenfolge: "<sha> <zeit> <version> <experimental>"
  entries=()
  prev=""
  while read -r sha time; do
    git show "$sha:$config" >"$tmp" 2>/dev/null || { prev=""; continue; }
    version=$(yq -r '.version // "-"' "$tmp")
    experimental=false
    [ "$(yq -r '.stage // ""' "$tmp")" = experimental ] && experimental=true
    [ "$version|$experimental" = "$prev" ] && continue
    prev="$version|$experimental"
    entries+=("$sha $time $version $experimental")
  done < <(git log --first-parent --reverse --format='%H %ct' "$head_sha" -- "$config")

  # Startpunkt: hinter dem letzten Versionsstand, der bereits einen Tag hat
  start=0
  for i in "${!entries[@]}"; do
    read -r sha _ version _ <<<"${entries[$i]}"
    if tag_exists "$addon-v$version" || tag_points_to "v$version" "$sha"; then start=$((i + 1)); fi
  done

  seen=" "
  for ((i = start; i < ${#entries[@]}; i++)); do
    read -r sha time version experimental <<<"${entries[$i]}"
    tag="$addon-v$version"
    [ "$experimental" = true ] && continue
    case "$seen" in *" $tag "*) continue ;; esac
    seen="$seen$tag "
    if tag_exists "$tag"; then continue; fi
    if ! [[ "$version" =~ $version_pattern ]]; then
      echo "::warning file=$config::$addon: '$version' (Commit ${sha:0:7}) ist keine gültige Version – übersprungen." >&2
      continue
    fi
    if git show "$sha:$addon/package.json" >"$tmp" 2>/dev/null; then
      package_version=$(jq -r '.version' "$tmp")
      if [ "$package_version" != "$version" ]; then
        echo "::warning file=$addon/package.json::$tag: package.json trägt in Commit ${sha:0:7} '$package_version' – übersprungen." >&2
        continue
      fi
    fi
    checks=false
    [ "$sha" = "$head_sha" ] && checks=true
    echo "::notice::Fehlender Release-Tag $tag → Commit ${sha:0:7} (Prüfungen: $checks)" >&2
    jq --null-input --compact-output \
      --arg addon "$addon" --arg version "$version" --arg tag "$tag" --arg sha "$sha" \
      --argjson time "$time" --argjson checks "$checks" \
      '{addon: $addon, version: $version, tag: $tag, sha: $sha, checks: $checks, time: $time}'
  done
done | jq --slurp --compact-output 'sort_by(.time) | map(del(.time))'
