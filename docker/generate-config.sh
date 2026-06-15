#!/bin/sh
set -eu

OUTPUT_PATH="${CONFIG_OUTPUT:-/config/config.json}"
API_BASE_URL="${LM_API_BASE_URL:-https://localhost/api}"
APP_DOMAIN="${LM_APP_DOMAIN:-localhost}"
SOCKET_BASE_URL="${LM_SOCKET_BASE_URL:-https://localhost}"
CLIENT_ID="${LM_CLIENT_ID:-}"
MAINTENANCE_MODE="${LM_MAINTENANCE_MODE:-}"
MAINTENANCE_MESSAGE="${LM_MAINTENANCE_MESSAGE:-}"

json_escape() {
    printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

mkdir -p "$(dirname "${OUTPUT_PATH}")"

{
    printf '{\n'
    printf '  "apiBaseUrl": "%s",\n' "$(json_escape "${API_BASE_URL}")"
    printf '  "appDomain": "%s",\n' "$(json_escape "${APP_DOMAIN}")"
    printf '  "socketBaseUrl": "%s"' "$(json_escape "${SOCKET_BASE_URL}")"
    if [ -n "${CLIENT_ID}" ]; then
        printf ',\n  "clientId": "%s"' "$(json_escape "${CLIENT_ID}")"
    fi
    if [ "${MAINTENANCE_MODE}" = "true" ] || [ "${MAINTENANCE_MODE}" = "1" ]; then
        printf ',\n  "maintenanceMode": "true"'
    fi
    if [ -n "${MAINTENANCE_MESSAGE}" ]; then
        printf ',\n  "maintenanceMessage": "%s"' "$(json_escape "${MAINTENANCE_MESSAGE}")"
    fi
    printf '\n}\n'
} > "${OUTPUT_PATH}"

chmod 644 "${OUTPUT_PATH}"
echo "Generated ${OUTPUT_PATH}"
