FROM golang:1.24.2-alpine

# Install runtime dependencies for certificate generation
RUN --mount=type=cache,target=/var/cache/apk \
    apk update && apk upgrade && \
    apk add --cache-dir=/var/cache/apk bash git openssh iproute2

# Install minica
RUN --mount=type=cache,target=/go/pkg/mod \
    go install github.com/jsha/minica@latest

COPY entrypoint.sh /usr/local/bin/ensure-certs.sh
RUN chmod +x /usr/local/bin/ensure-certs.sh && mkdir -p /certs

WORKDIR /certs
ENTRYPOINT ["/usr/local/bin/ensure-certs.sh"]
