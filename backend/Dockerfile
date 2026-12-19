FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY migrations/ migrations/
COPY cmd/ cmd/
COPY internal/ internal/
RUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -trimpath -o /build/ ./cmd/...

FROM alpine:3.23
RUN mkdir -p /data/sources /data/backups && chown -R 65532:65532 /data && chmod 700 /data
COPY --from=build /build/ /usr/local/bin/
USER 65532:65532
ENV GIN_MODE=release DATA_DIR=/data
CMD ["api"]
