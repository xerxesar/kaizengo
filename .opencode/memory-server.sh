#!/usr/bin/env bash
# Launcher for the memory MCP server with a repo-local knowledge graph.
#
# server-memory resolves a *relative* MEMORY_FILE_PATH against its own package
# directory, so a relative path like .opencode/memory.jsonl lands inside the npx
# package dir and fails (parent directory missing). This wrapper computes the
# absolute repo root from its own location, so the graph file lives in the repo
# and works on any fresh clone without machine-specific config.
set -euo pipefail
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MEMORY_FILE_PATH="${MEMORY_FILE_PATH:-$repo_root/.opencode/memory.jsonl}"
exec npx -y @modelcontextprotocol/server-memory
