FROM node:24-alpine AS web-build
WORKDIR /src/frontend
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY frontend/ ./
RUN pnpm run build

FROM golang:1.26-alpine AS go-build
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
COPY --from=web-build /src/backend/internal/web/dist ./internal/web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/account-hub ./cmd/account-hub

FROM alpine:3.23
RUN apk add --no-cache ca-certificates tzdata su-exec
WORKDIR /app
COPY --from=go-build /out/account-hub /app/account-hub
RUN mkdir -p /app/data && chown -R 65532:65532 /app
# Generate the entrypoint here (not COPY) to avoid Windows CRLF breaking the shebang.
RUN printf '#!/bin/sh\nset -e\nchown -R 65532:65532 /app/data\nexec su-exec 65532:65532 /app/account-hub "$@"\n' > /app/entrypoint.sh \
    && chmod +x /app/entrypoint.sh
VOLUME ["/app/data"]
EXPOSE 8500
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD wget -qO- http://127.0.0.1:8500/health/live >/dev/null || exit 1
ENTRYPOINT ["/app/entrypoint.sh"]
