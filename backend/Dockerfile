FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
RUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -o /api ./cmd/api

FROM alpine:3.23
COPY --from=build /api /api
USER 65532:65532
ENV GIN_MODE=release
ENTRYPOINT ["/api"]
