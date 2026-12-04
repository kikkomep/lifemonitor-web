#!/usr/bin/env bash
set -euo pipefail

CERTS_DIR="${CERTS_DIR:-/certs}"
CA_NAME="${CA_NAME:-ca}"
DEFAULT_DOMAINS="lm,lm.local,lifemonitor,lifemonitor.local,lmtests,seek,nginx,wfhub,$(hostname),localhost"
DOMAINS="${CERT_DOMAINS:-${DEFAULT_DOMAINS}}"
if [[ -n "${EXTRA_DOMAINS:-}" ]]; then
    DOMAINS="${DOMAINS},${EXTRA_DOMAINS}"
fi

mkdir -p "${CERTS_DIR}"
cd "${CERTS_DIR}"

if [[ -f "${CERTS_DIR}/lm.crt" && -f "${CERTS_DIR}/lm.key" ]]; then
    echo "Existing certificates found in ${CERTS_DIR}; skipping generation."
    [[ -e "${CERTS_DIR}/tls.crt" ]] || ln -sf lm.crt "${CERTS_DIR}/tls.crt"
    [[ -e "${CERTS_DIR}/tls.key" ]] || ln -sf lm.key "${CERTS_DIR}/tls.key"
    exit 0
fi

if [[ -z "${IP_ADDRESSES:-}" ]]; then
    IP_ADDRESSES="$(ip -oneline addr 2>/dev/null | sed -En 's/127\.0\.0\.1//;s/.*inet (addr:)?(([0-9]*\.){3}[0-9]*).*/\2/p;' | tr '\n' ',' | sed 's/,$//')"
fi

if [[ -n "${IP_ADDRESSES:-}" ]]; then
    IFS=',' read -ra _ips <<< "${IP_ADDRESSES}"
    for _ip in "${_ips[@]}"; do
        [[ -n "${_ip}" ]] && DOMAINS="${DOMAINS},${_ip}.nip.io,*.${_ip}.nip.io,*.lm.${_ip}.nip.io"
    done
fi

echo "Generating self-signed certificates with minica for domains: ${DOMAINS}"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "${tmp_dir}"' EXIT
cd "${tmp_dir}"

minica_args=(
    -ca-cert "${CA_NAME}.pem"
    -ca-key "${CA_NAME}.key"
    -domains "${DOMAINS}"
)
if [[ -n "${IP_ADDRESSES:-}" ]]; then
    minica_args+=(-ip-addresses "${IP_ADDRESSES}")
fi

minica "${minica_args[@]}"

cp "${CA_NAME}.pem" "${CERTS_DIR}/lifemonitor.ca.crt"
cp "${CA_NAME}.key" "${CERTS_DIR}/ca.key"

# minica places the leaf cert/key under a directory named after the first domain
first_domain="${DOMAINS%%,*}"
cp "${first_domain}/cert.pem" "${CERTS_DIR}/lm.crt"
cp "${first_domain}/key.pem" "${CERTS_DIR}/lm.key"

ln -sf lm.crt "${CERTS_DIR}/tls.crt"
ln -sf lm.key "${CERTS_DIR}/tls.key"
chmod 644 "${CERTS_DIR}/lifemonitor.ca.crt" "${CERTS_DIR}/ca.key" "${CERTS_DIR}/lm.crt" "${CERTS_DIR}/lm.key"

echo "Certificates generated in ${CERTS_DIR}."
