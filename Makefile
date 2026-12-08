.PHONY: dev dev-api dev-web seed build build-api build-web test test-api test-web lint check

GO ?= go
PNPM ?= pnpm

## Run Go 1.24 API (:8080) and Svelte 5 Vite Dev Server (:5173) concurrently
dev:
	@trap 'trap - INT TERM EXIT; kill 0 2>/dev/null || true' INT TERM EXIT; \
	(cd apps/api && $(GO) run ./cmd/server) & \
	$(PNPM) --filter @duro/web run dev & \
	wait

dev-api:
	cd apps/api && $(GO) run ./cmd/server

dev-web:
	$(PNPM) --filter @duro/web run dev

## Compile open-data Milestone 1 curated corpus into SQLite FTS5 duro_dict.db
seed:
	cd apps/api && mkdir -p data && $(GO) run ./cmd/seed-builder --input=./data/seed --output=./data/duro_dict.db

## Production builds for both Go static binary (CGO_ENABLED=0) and SvelteKit bundle
build: build-api build-web

build-api:
	cd apps/api && mkdir -p bin && CGO_ENABLED=0 $(GO) build -trimpath -ldflags="-s -w" -o bin/duro-api ./cmd/server

build-web:
	$(PNPM) --filter @duro/web run build

## Run full verification suite (Go race tests + Svelte 5 typecheck + Vitest unit tests)
test: test-api check test-web

test-api:
	cd apps/api && $(GO) test -race -count=1 ./...

test-web:
	$(PNPM) --filter @duro/web run test:unit

check:
	$(PNPM) --filter @duro/web run check

## Static analysis and linting across Go 1.24 and Svelte 5 TypeScript
lint:
	cd apps/api && $(GO) vet ./...
	$(PNPM) --filter @duro/web run check
	$(PNPM) --filter @duro/web run lint
