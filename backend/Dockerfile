FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY migrations/ migrations/
COPY cmd/ cmd/
COPY internal/ internal/
RUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -trimpath -o /build/ ./cmd/...

FROM node:22.24.0-bookworm-slim AS demo
COPY --from=build /build/generate /usr/local/bin/
WORKDIR /tmp
ENTRYPOINT ["sh", "-ec"]
CMD ["generate -seed \"$SEED\" -groups \"$DEMO_GROUPS\" -out .cache/data && exec node --env-file=dev/local/admin.env dev/demo.mjs"]

FROM alpine:3.23
RUN mkdir -p /data/sources /data/backups && chown -R 65532:65532 /data && chmod 700 /data
COPY --from=build /build/ /usr/local/bin/
USER 65532:65532
ENV GIN_MODE=release DATA_DIR=/data
CMD ["api"]
