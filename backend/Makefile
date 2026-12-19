LINT_VERSION := v2.13.2
LINT := $(CURDIR)/../.cache/$(LINT_VERSION)/golangci-lint

.PHONY: lint test fmt

$(LINT):
	GOBIN="$(dir $(LINT))" go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(LINT_VERSION)

lint: $(LINT)
	$(LINT) config verify
	$(LINT) run ./...
	$(LINT) fmt --diff ./...

fmt: $(LINT)
	$(LINT) fmt ./...

test:
	go test -race -count=1 ./...
