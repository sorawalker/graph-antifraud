.DEFAULT_GOAL := up
.PHONY: init up down logs install web lint fmt test check test-integration test-e2e demo data experiment
PNPM := corepack pnpm
WEB := $(PNPM) -C frontend
GROUPS ?= 24
SEED ?= 42
REPEATS ?= 7

init:
	@sh dev/init.sh

up: init
	docker compose up --build --wait --wait-timeout 180

down:
	docker compose down

logs:
	docker compose logs --follow

install:
	$(PNPM) install --frozen-lockfile
	$(WEB) generate-api

web: install
	$(WEB) dev

lint fmt test: install
	$(MAKE) -C backend $@
	$(WEB) $@

check: init lint test
	sh dev/test-init.sh
	docker compose config --quiet
	docker compose -f compose.integration.yaml config --quiet
	go -C backend vet -tags integration ./...
	$(WEB) typecheck
	$(WEB) build

test-integration:
	@sh dev/test-integration.sh

test-e2e: init install
	@sh dev/test-e2e.sh

data: init
	@mkdir -p .cache/data
	docker compose run --rm -T --build --no-deps --user "$$(id -u):$$(id -g)" -v "$(CURDIR)/.cache/data:/results" api generate -seed $(SEED) -groups $(GROUPS) -out /results

demo: init
	@flock -n -E 75 dev/local/demo.lock $(MAKE) --no-print-directory fill-demo

.PHONY: fill-demo
fill-demo: up data
	@address=$$(docker compose port frontend 8080) && FRONTEND_PORT=$${address##*:} node --env-file=dev/local/admin.env dev/demo.mjs

experiment: up data
	docker compose run --rm -T --no-deps --user "$$(id -u):$$(id -g)" -v "$(CURDIR)/.cache/data:/results" api experiment -seed $(SEED) -groups $(GROUPS) -repeats $(REPEATS) -out /results
