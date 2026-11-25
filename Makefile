.PHONY: spa-build generate build run spa-dev dev tidy cli kaizen plugins proto new-app db-up db-down db-logs docs docs-build vscode-ext vscode-ext-test vscode-ext-vsix

SPA_DIR := apps/core/spa

# Load local env (KaizenGo_POSTGRES_DSN, …) when present.
ifneq (,$(wildcard .env))
include .env
export
endif

spa-build:
	cd $(SPA_DIR) && npm install --prefer-offline --no-audit --no-fund && npm run build

# Generate apps/*/__types__ (.go + .ts) and locale/template.pot from app.yaml + sources.
generate:
	go run ./cmd/kaizengo gen-types

build: generate spa-build
	go build -o bin/server ./cmd/server

run: generate spa-build
	go run ./cmd/server

dev-spa-core:
	cd $(SPA_DIR) && npm run dev

# Standard dev: Go (:8080) + core Vite (:5173). App views hot-reload via Vite.
dev-server: generate
	@echo ""
	@echo "  API     → http://localhost:8080 (proxied via Vite)"
	@echo ""
	@trap 'kill 0' INT TERM EXIT; \
	go run ./cmd/server & \
	wait

dev-apps: generate
	@echo ""
	@echo "  Shell   → http://localhost:5173/app/"
	@echo ""
	@trap 'kill 0' INT TERM EXIT; \
	(cd $(SPA_DIR) && npm run dev) & \
	wait

dev: generate
	@echo ""
	@echo "  Shell   → http://localhost:5173/app/"
	@echo "  API     → http://localhost:8080 (proxied via Vite)"
	@echo ""
	@trap 'kill 0' INT TERM EXIT; \
	go run ./cmd/server & \
	(cd $(SPA_DIR) && npm run dev) & \
	make docs &\
	wait

cli:
	go build -o bin/kaizengo ./cmd/kaizengo

# Runtime CLI (GraphQL client for platformShell).
kaizen:
	go build -o bin/kaizen ./cmd/kaizen

# External Go apps (go-plugin). Run the server with KaizenGo_PLUGINS=./bin/plugins/notes.
plugins:
	@mkdir -p bin/plugins
	@for d in plugins/*/; do n=$$(basename $$d); echo "building bin/plugins/$$n"; go build -o bin/plugins/$$n ./$$d || exit 1; done

# Regenerate the plugin gRPC contract (needs protoc, protoc-gen-go, protoc-gen-go-grpc).
proto:
	protoc --go_out=. --go_opt=module=kaizengo --go-grpc_out=. --go-grpc_opt=module=kaizengo \
		packages/sdk-go/plugin/proto/plugin.proto

# Usage: make new-app NAME=notes TYPE=react EXTRA='--with-graphql'
new-app: cli
	./bin/kaizengo new-app $(NAME) --type $(or $(TYPE),react) $(EXTRA)

tidy:
	go mod tidy

# Local PostgreSQL for model-backed apps.
db-up:
	docker compose up -d postgres
	@if [ ! -f .env ]; then cp .env.example .env && echo "Created .env from .env.example"; fi
	@echo ""
	@echo "  Postgres → localhost:6432  (user/db: kaizengo; avoids system postgres on :5432)"
	@echo "  DSN loaded from .env when you run make dev / make run"
	@echo ""

db-down:
	docker compose down

db-logs:
	docker compose logs -f postgres

# Developer docs (Zensical). Install once: pip install -r requirements-docs.txt
ZENSICAL := $(shell if [ -x .venv/bin/zensical ]; then echo .venv/bin/zensical; else echo zensical; fi)

docs:
	$(ZENSICAL) serve

docs-build:
	$(ZENSICAL) build

# VS Code / Cursor extension (app.yaml navigation). F5 → "Run KaizenGo Extension".
vscode-ext:
	cd packages/vscode-kaizengo && npm install --prefer-offline --no-audit --no-fund && npm run compile

vscode-ext-test: vscode-ext
	cd packages/vscode-kaizengo && npm test && npm run check

# Build a .vsix, then: cursor --install-extension packages/vscode-kaizengo/kaizengo-*.vsix
vscode-ext-vsix: vscode-ext
	cd packages/vscode-kaizengo && npm run package

