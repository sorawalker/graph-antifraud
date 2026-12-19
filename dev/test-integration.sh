#!/bin/sh
set -eu
export TEST_NETWORK_ID=$(( $$ % 256 ))
compose() {
    docker compose -p "graph-antifraud-test-$$" -f compose.integration.yaml "$@"
}
trap 'compose down --volumes' EXIT
compose up --wait --wait-timeout 120
NEO4J_TEST_URI="bolt://$(compose port graph 7687)"
export NEO4J_TEST_URI
go -C backend test -count=1 -tags integration -v ./internal/analysis
