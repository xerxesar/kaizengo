.PHONY: spa-build generate build run debug spa-dev dev tidy cli kaizen plugins proto new-app db-up db-down db-logs storage-up storage-down docs docs-build docs-check demo-seed ai-bench lsp lsp-test vscode-ext vscode-ext-test vscode-ext-vsix zed-ext release

# DEBUG=1: disable inlining/optimizations so breakpoints behave (make build|run|dev-server DEBUG=1).
DEBUG ?= 0
ifeq ($(DEBUG),1)
GO_DEBUG_FLAGS := -gcflags="all=-N -l"
endif

SPA_DIR := internal/spa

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
	go build $(GO_DEBUG_FLAGS) -o bin/server ./cmd/server

run: generate spa-build
	go run $(GO_DEBUG_FLAGS) ./cmd/server

# Stage a self-contained directory + tarball (binary plus the runtime files it
# reads relative to CWD: SPA dist, static assets, app specs/locales/migrations).
RELEASE_VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
RELEASE_NAME := kaizengo-$(RELEASE_VERSION)-$(shell go env GOOS)-$(shell go env GOARCH)
RELEASE_ROOT := bin/release
# Stable staged path used by Dockerfile.release / docker-compose.yml.
RELEASE_DIR := $(RELEASE_ROOT)/current

release: build
	rm -rf "$(RELEASE_DIR)" "$(RELEASE_ROOT)/$(RELEASE_NAME).tar.gz"
	mkdir -p "$(RELEASE_DIR)/internal/spa" "$(RELEASE_DIR)/.kaizengo-example"
	cp .env.example "$(RELEASE_DIR)/.env.example"
	cp scripts/ai.json.example "$(RELEASE_DIR)/.kaizengo-example/ai.json"
	cp bin/server "$(RELEASE_DIR)/server"
	install -m 0755 scripts/run-release.sh "$(RELEASE_DIR)/run.sh"
	cp -R internal/spa/dist "$(RELEASE_DIR)/internal/spa/dist"
	cp -R static "$(RELEASE_DIR)/static"
	@# *.page.tsx paths are validated at runtime even though views are bundled in dist/.
	@find apps -path '*/node_modules' -prune -o -type f \( -name '*.yaml' -o -name '*.po' -o -name '*.sql' -o -name '*.png' -o -name '*.svg' -o -path '*/views/*' \) -print | while read -r f; do \
		mkdir -p "$(RELEASE_DIR)/$$(dirname "$$f")"; \
		cp "$$f" "$(RELEASE_DIR)/$$f"; \
	done
	tar -C "$(RELEASE_ROOT)" --transform "s,^current,$(RELEASE_NAME)," \
		-czf "$(RELEASE_ROOT)/$(RELEASE_NAME).tar.gz" current
	@echo "Release staged: $(RELEASE_DIR)"
	@echo "Tarball:        $(RELEASE_ROOT)/$(RELEASE_NAME).tar.gz"

# API under Delve (install: go install github.com/go-delve/delve/cmd/dlv@latest).
# Cursor: Run → "Attach to Server (make debug)" while this runs, set breakpoints, then Continue.
# SPA=false skips Vite; default starts core Vite (:5173). CONTINUE=true auto-runs (breakpoints need attach first).
SPA ?= true
CONTINUE ?= false
DLV_LISTEN := 127.0.0.1:2345
ifeq ($(CONTINUE),true)
DLV_CONTINUE_FLAG := --continue
endif
debug: generate
	@mkdir -p bin
	go build -gcflags="all=-N -l" -o bin/server.debug ./cmd/server
	@echo ""
	@echo "  Delve   → $(DLV_LISTEN) (attach from Cursor before Continue)"
ifeq ($(SPA),true)
	@echo "  Shell   → http://localhost:5173/app/"
	@echo "  API     → http://localhost:8080 (proxied via Vite)"
else
	@echo "  API     → http://localhost:8080"
endif
	@echo ""
ifeq ($(SPA),true)
	@trap 'kill 0' INT TERM EXIT; \
	(cd $(SPA_DIR) && npm run dev) & \
	dlv exec ./bin/server.debug --headless --listen=$(DLV_LISTEN) --api-version=2 --accept-multiclient $(DLV_CONTINUE_FLAG); \
	wait
else
	dlv exec ./bin/server.debug --headless --listen=$(DLV_LISTEN) --api-version=2 --accept-multiclient $(DLV_CONTINUE_FLAG)
endif

dev-spa-core:
	cd $(SPA_DIR) && npm run dev

# Standard dev: Go (:8080) + core Vite (:5173). App views hot-reload via Vite.
dev-server: generate
	@echo ""
	@echo "  API     → http://localhost:8080 (proxied via Vite)"
	@echo ""
	@trap 'kill 0' INT TERM EXIT; \
	go run $(GO_DEBUG_FLAGS) ./cmd/server & \
	wait

dev-apps: generate
	@echo ""
	@echo "  Shell   → http://localhost:5173/app/"
	@echo ""
	@trap 'kill 0' INT TERM EXIT; \
	(cd $(SPA_DIR) && npm run dev) & \
	wait

# Public websites are served by the Go platform on its own port at
# /s/<siteSlug>/ from each site's uploaded prebuilt dist (no separate frontend process).

# Zip the KaizenGo demo site (data/website) for upload in the Sites panel.
website-demo-zip:
	@mkdir -p bin
	@python3 -c "import os,zipfile; root='data/website'; z=zipfile.ZipFile('bin/website-demo.zip','w',zipfile.ZIP_DEFLATED); z.write(os.path.join(root,'index.html'),'index.html'); [z.write(os.path.join(d,f), os.path.relpath(os.path.join(d,f), root)) for d,_,fs in os.walk(os.path.join(root,'assets')) for f in fs]; z.close()"
	@echo "Website demo zip -> bin/website-demo.zip"

# DEV_AUTO_RELOAD=1 — browser reloads when the Go API restarts (off by default).
DEV_AUTO_RELOAD ?= 0
# SPEC_AUTO_RELOAD=0 — disable watching app YAML (no gen-types/API reload on save).
SPEC_AUTO_RELOAD ?= 1
dev: generate
	@reload_args=; \
	if [ "$(DEV_AUTO_RELOAD)" = "1" ]; then reload_args=--auto-reload; fi; \
	if [ "$(SPEC_AUTO_RELOAD)" = "0" ]; then reload_args="$$reload_args --spec-auto-reload=false"; fi; \
	go run ./cmd/kaizengo dev $$reload_args

cli:
	go build -o bin/kaizengo ./cmd/kaizengo

# Runtime CLI (GraphQL client for platformShell).
kaizen:
	go build -o bin/kaizen ./cmd/kaizen

DEMO_SCALE ?= medium
AI_BENCH_SUITE ?= benchmarks/ai/suites
AI_BENCH_ARGS ?=

demo-seed:
	go run ./cmd/aibench --seed-only --scale $(DEMO_SCALE) $(AI_BENCH_ARGS)

ai-bench:
	go run ./cmd/aibench --suite $(AI_BENCH_SUITE) $(AI_BENCH_ARGS)

# External Go apps (go-plugin). Run the server with KaizenGo_PLUGINS=./bin/plugins/notes.
plugins:
	@mkdir -p bin/plugins
	@for d in plugins/*/; do n=$$(basename $$d); echo "building bin/plugins/$$n"; go build -o bin/plugins/$$n ./$$d || exit 1; done

# Regenerate the plugin gRPC contract (needs protoc, protoc-gen-go, protoc-gen-go-grpc).
proto:
	protoc --go_out=. --go_opt=module=kaizengo --go-grpc_out=. --go-grpc_opt=module=kaizengo \
		internal/plugin/proto/plugin.proto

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

# Local SeaweedFS S3 gateway for the central storage app.
storage-up:
	docker compose up -d seaweedfs
	@echo ""
	@echo "  SeaweedFS S3 → http://localhost:8333  (bucket: kaizengo)"
	@echo ""

storage-down:
	docker compose stop seaweedfs

# Developer docs (Zensical). Install once: pip install -r requirements-docs.txt
ZENSICAL := $(shell if [ -x .venv/bin/zensical ]; then echo .venv/bin/zensical; else echo zensical; fi)

docs:
	$(ZENSICAL) serve

docs-build:
	$(ZENSICAL) build

docs-check:
	python3 scripts/check_docs.py

# KaizenGo language server (used by Zed and the VS Code/Cursor extension).
lsp:
	cd packages/kaizengo-lsp && npm install --prefer-offline --no-audit --no-fund && npm run compile

lsp-test: lsp
	cd packages/kaizengo-lsp && npm test && npm run check

# VS Code / Cursor extension (LSP client + Vis view). F5 → "Run KaizenGo Extension".
vscode-ext: lsp
	cd packages/vscode-kaizengo && npm install --prefer-offline --no-audit --no-fund && npm run compile

vscode-ext-test: vscode-ext
	cd packages/kaizengo-lsp && npm test && npm run check
	cd packages/vscode-kaizengo && npm run check

# Build a .vsix, then: cursor --install-extension packages/vscode-kaizengo/kaizengo-*.vsix
vscode-ext-vsix: vscode-ext
	cd packages/vscode-kaizengo && npm run package

# Build the server, then in Zed: Extensions → Install Dev Extension → packages/zed-kaizengo
zed-ext: lsp
	@echo "Server built at packages/kaizengo-lsp/out/server.js. Install packages/zed-kaizengo in Zed."

