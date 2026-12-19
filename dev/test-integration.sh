#!/bin/sh
set -eu
export TEST_NETWORK_ID=$(( $$ % 256 ))
export KAFKA_PORT=${TEST_KAFKA_PORT:-$(( 39000 + $$ % 1000 ))}
compose() {
    docker compose -p "graph-antifraud-test-$$" -f compose.integration.yaml "$@"
}
trap 'compose down --volumes' EXIT
compose up --wait --wait-timeout 180
NEO4J_TEST_URI="bolt://$(compose port graph 7687)"
TEST_DATABASE_URL="postgres://postgres@$(compose port postgres 5432)/graph_test?sslmode=disable"
KAFKA_TEST_BROKERS="127.0.0.1:$KAFKA_PORT"
export NEO4J_TEST_URI TEST_DATABASE_URL KAFKA_TEST_BROKERS
go -C backend test -race -count=1 -tags integration -v ./...
