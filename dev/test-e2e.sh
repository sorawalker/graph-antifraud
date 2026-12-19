#!/bin/sh
set -eu
project=graph-antifraud-e2e-$$
export FRONTEND_PORT=${TEST_FRONTEND_PORT:-15311} API_PORT=15312 POSTGRES_PORT=15434 NEO4J_PORT=15687 NEO4J_HTTP_PORT=15474 KAFKA_PORT=39091
export DEV_SUBNET=${E2E_SUBNET:-10.225.$(( $$ % 256 )).0/28}
compose() {
    docker compose -p "$project" "$@"
}
trap 'compose down --volumes' EXIT
compose up --build --wait --wait-timeout 180
corepack pnpm -C frontend test:e2e
