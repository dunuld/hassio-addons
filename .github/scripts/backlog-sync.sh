#!/usr/bin/env bash
# Liest bzw. ändert das GitHub Project „hassio Backlog“ per GraphQL.
#
#   backlog-sync.sh check                 Token prüfen (Login + Scopes ausgeben)
#   backlog-sync.sh export <datei>        alle Issues als JSON exportieren
#   backlog-sync.sh set-status <n> <s>    Status von Issue #n auf <s> setzen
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

cmd_set_status() {
  local issue="$1" status="$2"
  [[ "$issue" =~ ^[0-9]+$ ]] || { echo "::error::Ungültige Issue-Nummer: $issue"; exit 1; }

  local meta project_id field_id option_id item_id
  meta=$(gh api graphql -f owner="$OWNER" -F number="$PROJECT_NUMBER" -f query='
    query($owner: String!, $number: Int!) { user(login: $owner) { projectV2(number: $number) {
      id
      field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } }
    } } }')
  project_id=$(jq -r '.data.user.projectV2.id' <<<"$meta")
  field_id=$(jq -r '.data.user.projectV2.field.id' <<<"$meta")
  option_id=$(jq -r --arg s "$status" '.data.user.projectV2.field.options[] | select(.name == $s) | .id' <<<"$meta")
  item_id=$(fetch_items | jq -r --argjson n "$issue" \
    '.[] | select(.content.__typename == "Issue" and .content.number == $n) | .id')

  if [ -z "$option_id" ]; then echo "::error::Unbekannter Status: $status"; exit 1; fi
  if [ -z "$item_id" ]; then echo "::error::Issue #$issue ist nicht im Project"; exit 1; fi

  gh api graphql -f project="$project_id" -f item="$item_id" -f field="$field_id" -f option="$option_id" -f query='
    mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {projectId: $project, itemId: $item, fieldId: $field,
        value: {singleSelectOptionId: $option}}) { projectV2Item { id } } }' > /dev/null
  echo "#$issue -> $status"
}

case "${1:-}" in
  check) cmd_check ;;
  export) cmd_export "${2:?Ausgabedatei fehlt}" ;;
  set-status) cmd_set_status "${2:?Issue fehlt}" "${3:?Status fehlt}" ;;
  *) echo "Aufruf: $0 check | export <datei> | set-status <issue> <status>" >&2; exit 2 ;;
esac
