#!/usr/bin/env bash
# Liest bzw. ändert das GitHub Project „hassio Backlog“ per GraphQL.
#
#   backlog-sync.sh check                 Token prüfen (Login + Scopes ausgeben)
#   backlog-sync.sh export <datei>        alle Issues als JSON exportieren
#   backlog-sync.sh set-status <n> <s>    Status von Issue #n auf <s> setzen
#   backlog-sync.sh add <n> <status> <add-on> <priorität>
#                                         Issue #n ins Project aufnehmen und Felder setzen
#
# Erwartet GH_TOKEN mit den Scopes `project` und `repo`.
set -euo pipefail

OWNER="${OWNER:-dunuld}"
PROJECT_NUMBER="${PROJECT_NUMBER:-3}"

ITEMS_QUERY='query($owner: String!, $number: Int!, $endCursor: String) {
  user(login: $owner) { projectV2(number: $number) {
    items(first: 100, after: $endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        content { __typename ... on Issue { number title state } }
        status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        addon: fieldValueByName(name: "Add-on") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        priority: fieldValueByName(name: "Priorität") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
      }
    }
  } }
}'

# Alle Items als ein JSON-Array (Reihenfolge wie im Project)
fetch_items() {
  gh api graphql --paginate -f query="$ITEMS_QUERY" -f owner="$OWNER" -F number="$PROJECT_NUMBER" \
    | jq -s '[.[] | .data.user.projectV2.items.nodes[]]'
}

cmd_check() {
  echo "Login: $(gh api user --jq .login)"
  echo "Scopes: $(gh api -i user 2>/dev/null | tr -d '\r' | awk -F': ' 'tolower($1)=="x-oauth-scopes"{print $2}')"
}

cmd_export() {
  local out="$1"
  fetch_items | jq '{exported_at: (now | todate), items: (to_entries
      | map(select(.value.content.__typename == "Issue")
      | {position: (.key + 1), number: .value.content.number, title: .value.content.title,
         state: .value.content.state, status: .value.status.name,
         addon: .value.addon.name, priority: .value.priority.name}))}' > "$out"
  echo "$(jq '.items | length' "$out") Issues exportiert"
}

# Single-Select-Feld <feld> eines Items auf <wert> setzen
set_field() {
  local project_id="$1" item_id="$2" field="$3" value="$4" meta field_id option_id
  meta=$(gh api graphql -f owner="$OWNER" -F number="$PROJECT_NUMBER" -f name="$field" -f query='
    query($owner: String!, $number: Int!, $name: String!) { user(login: $owner) { projectV2(number: $number) {
      field(name: $name) { ... on ProjectV2SingleSelectField { id options { id name } } }
    } } }')
  field_id=$(jq -r '.data.user.projectV2.field.id // empty' <<<"$meta")
  option_id=$(jq -r --arg s "$value" '.data.user.projectV2.field.options[]? | select(.name == $s) | .id' <<<"$meta")
  if [ -z "$field_id" ]; then echo "::error::Unbekanntes Feld: $field"; exit 1; fi
  if [ -z "$option_id" ]; then echo "::error::Unbekannter Wert für $field: $value"; exit 1; fi

  gh api graphql -f project="$project_id" -f item="$item_id" -f field="$field_id" -f option="$option_id" -f query='
    mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {projectId: $project, itemId: $item, fieldId: $field,
        value: {singleSelectOptionId: $option}}) { projectV2Item { id } } }' > /dev/null
}

project_id() {
  gh api graphql -f owner="$OWNER" -F number="$PROJECT_NUMBER" -f query='
    query($owner: String!, $number: Int!) { user(login: $owner) { projectV2(number: $number) { id } } }' \
    --jq '.data.user.projectV2.id'
}

check_issue() {
  [[ "$1" =~ ^[0-9]+$ ]] || { echo "::error::Ungültige Issue-Nummer: $1"; exit 1; }
}

cmd_set_status() {
  local issue="$1" status="$2" item_id
  check_issue "$issue"
  item_id=$(fetch_items | jq -r --argjson n "$issue" \
    '.[] | select(.content.__typename == "Issue" and .content.number == $n) | .id')
  if [ -z "$item_id" ]; then echo "::error::Issue #$issue ist nicht im Project"; exit 1; fi

  set_field "$(project_id)" "$item_id" "Status" "$status"
  echo "#$issue -> $status"
}

cmd_add() {
  local issue="$1" status="$2" addon="$3" priority="$4" project content_id item_id
  check_issue "$issue"
  project=$(project_id)
  content_id=$(gh api "repos/${GITHUB_REPOSITORY:-$OWNER/hassio-addons}/issues/$issue" --jq .node_id)
  # Idempotent: liefert das bestehende Item, falls das Issue schon im Project ist
  item_id=$(gh api graphql -f project="$project" -f content="$content_id" -f query='
    mutation($project: ID!, $content: ID!) {
      addProjectV2ItemById(input: {projectId: $project, contentId: $content}) { item { id } } }' \
    --jq '.data.addProjectV2ItemById.item.id')

  [ -n "$status" ] && set_field "$project" "$item_id" "Status" "$status"
  [ -n "$addon" ] && set_field "$project" "$item_id" "Add-on" "$addon"
  [ -n "$priority" ] && set_field "$project" "$item_id" "Priorität" "$priority"
  echo "#$issue im Project (Status: ${status:-–}, Add-on: ${addon:-–}, Priorität: ${priority:-–})"
}

case "${1:-}" in
  check) cmd_check ;;
  export) cmd_export "${2:?Ausgabedatei fehlt}" ;;
  set-status) cmd_set_status "${2:?Issue fehlt}" "${3:?Status fehlt}" ;;
  add) cmd_add "${2:?Issue fehlt}" "${3:-}" "${4:-}" "${5:-}" ;;
  *) echo "Aufruf: $0 check | export <datei> | set-status <issue> <status> | add <issue> [status] [add-on] [priorität]" >&2; exit 2 ;;
esac
