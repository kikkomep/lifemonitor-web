#!/bin/bash

ng serve \
  --verbose \
  --disable-host-check \
  --ssl --ssl-key ./certs/tls.key --ssl-cert ./certs/tls.crt \
  --allowed-hosts "${NG_ALLOWED_HOSTS:-localhost}" \
  --proxy-config proxy.conf.json \
  --host "${NG_HOST:-0.0.0.0}"
