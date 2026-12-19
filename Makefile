.DEFAULT_GOAL := up
.PHONY: init up down logs lint fmt test check test-integration

init:
	@sh dev/init.sh

up: init
	docker compose up --build --wait --wait-timeout 180

down:
	docker compose down

logs:
	docker compose logs --follow

lint fmt test:
	$(MAKE) -C backend $@

check: lint test
	sh dev/test-init.sh
	docker compose config --no-env-resolution --quiet
	docker compose -f compose.integration.yaml config --quiet

test-integration:
	@sh dev/test-integration.sh
