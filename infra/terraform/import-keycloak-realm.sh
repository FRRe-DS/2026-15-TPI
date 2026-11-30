#!/usr/bin/env bash
set -euo pipefail

# Importa el realm `m3` en el Keycloak desplegado en Azure usando los outputs de Terraform.
# Uso:
#   KEYCLOAK_ADMIN_PASSWORD="..." \
#   KEYCLOAK_M3_CLIENT_SECRET="..." \
#   M3_OPERADOR_PASSWORD="..." \
#   M3_CONDUCTOR_PASSWORD="..." \
#   M3_SERVICIO_PASSWORD="..." \
#   ./import-keycloak-realm.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KEYCLOAK_ADMIN_USERNAME="${KEYCLOAK_ADMIN_USERNAME:-admin}"
REALM_NAME="${REALM_NAME:-m3}"
M3_SERVICIO_USERNAME="${M3_SERVICIO_USERNAME:-servicio.m4}"

for var_name in \
  KEYCLOAK_ADMIN_PASSWORD \
  KEYCLOAK_M3_CLIENT_SECRET \
  M3_OPERADOR_PASSWORD \
  M3_CONDUCTOR_PASSWORD \
  M3_SERVICIO_PASSWORD; do
  if [[ -z "${!var_name:-}" ]]; then
    echo "Error: definí ${var_name} antes de ejecutar este script." >&2
    exit 1
  fi
done

KEYCLOAK_URL="$(terraform -chdir="$SCRIPT_DIR" output -raw keycloak_url)"
FRONTEND_URL="$(terraform -chdir="$SCRIPT_DIR" output -raw frontend_url)"

echo "Keycloak URL: $KEYCLOAK_URL"
echo "Frontend URL: $FRONTEND_URL"
echo "Realm:        $REALM_NAME"

TMP_REALM="$(mktemp)"
TMP_RESP="$(mktemp)"
trap 'rm -f "$TMP_REALM" "$TMP_RESP"' EXIT

echo "Obteniendo token de administrador de Keycloak..."
TOKEN_HTTP_CODE="$(curl --silent --show-error -o "$TMP_RESP" -w "%{http_code}" -X POST \
  "${KEYCLOAK_URL}/realms/master/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data-urlencode "client_id=admin-cli" \
  --data-urlencode "grant_type=password" \
  --data-urlencode "username=${KEYCLOAK_ADMIN_USERNAME}" \
  --data-urlencode "password=${KEYCLOAK_ADMIN_PASSWORD}")"

if [[ "$TOKEN_HTTP_CODE" != "200" ]]; then
  echo "Error al obtener token de Keycloak (HTTP ${TOKEN_HTTP_CODE}):" >&2
  cat "$TMP_RESP" >&2
  echo >&2
  exit 1
fi

TOKEN="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["access_token"])' "$TMP_RESP")"

export REALM_NAME FRONTEND_URL M3_SERVICIO_USERNAME
python3 - "${SCRIPT_DIR}/templates/realm-azure.json.tftpl" "$TMP_REALM" <<'PY'
import json
import os
import sys

src, dst = sys.argv[1], sys.argv[2]
replacements = {
    "__REALM_NAME__": os.environ["REALM_NAME"],
    "__FRONTEND_URL__": os.environ["FRONTEND_URL"],
    "__KEYCLOAK_M3_CLIENT_SECRET__": os.environ["KEYCLOAK_M3_CLIENT_SECRET"],
    "__M3_OPERADOR_PASSWORD__": os.environ["M3_OPERADOR_PASSWORD"],
    "__M3_CONDUCTOR_PASSWORD__": os.environ["M3_CONDUCTOR_PASSWORD"],
    "__M3_SERVICIO_USERNAME__": os.environ["M3_SERVICIO_USERNAME"],
    "__M3_SERVICIO_PASSWORD__": os.environ["M3_SERVICIO_PASSWORD"],
}

def transform(obj):
    if isinstance(obj, str):
        for k, v in replacements.items():
            obj = obj.replace(k, v)
        return obj
    if isinstance(obj, list):
        return [transform(item) for item in obj]
    if isinstance(obj, dict):
        return {k: transform(v) for k, v in obj.items()}
    return obj

with open(src, encoding="utf-8") as fh:
    data = json.load(fh)

with open(dst, "w", encoding="utf-8") as fh:
    json.dump(transform(data), fh, ensure_ascii=False, indent=2)
PY

echo "Importando realm '${REALM_NAME}'..."
HTTP_CODE="$(curl --silent --show-error -o "$TMP_RESP" -w "%{http_code}" \
  -X POST "${KEYCLOAK_URL}/admin/realms" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  --data-binary "@${TMP_REALM}")"

if [[ "$HTTP_CODE" == "201" ]]; then
  echo "Realm '${REALM_NAME}' importado correctamente."
elif [[ "$HTTP_CODE" == "409" ]]; then
  echo "El realm '${REALM_NAME}' ya existía en Keycloak (409 Conflict)."
else
  echo "Error al importar realm (HTTP ${HTTP_CODE}):" >&2
  cat "$TMP_RESP" >&2
  exit 1
fi
