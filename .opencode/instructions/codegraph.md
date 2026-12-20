# CodeGraph — always use it for code analysis

This repo is indexed by CodeGraph (index in `.codegraph/`, kept local via `.gitignore`).
The CodeGraph MCP server (`codegraph serve`) is wired into `.opencode/opencode.json`, so it
is available in every OpenCode session in this project. **Always prefer CodeGraph tools over
grep/glob/read and Explore subagents for finding, understanding, or analyzing code.**

## Rules

1. **Never start a code question with grep or glob.** Start with `codegraph_query`
   (hybrid semantic + keyword search) or `codegraph_structure` (project/module overview
   with dependency summary).
2. **Get a file's symbols before reading it**: `codegraph_file` lists what a file defines.
3. **Trace relationships with the graph, not by opening files:**
   - imports / what a symbol uses → `codegraph_dependencies`
   - who calls a symbol → `codegraph_callers`
   - what a symbol calls → `codegraph_callees`
   - all cross-file references → `codegraph_find_references`
   - exact symbol lookup (with source) → `codegraph_node`
   - shortest call path A→B → `codegraph_find_path`
4. **Instead of Explore subagents** for "what does X do / where is Y / how do these connect",
   use `codegraph_query`, `codegraph_node`, and `codegraph_context` (token-budgeted context packing).
5. **Before refactoring**, check the blast radius with `codegraph_impact`; for cross-cutting
   changes check `codegraph_circular_imports`.
6. **Git questions** (recent commits, working-tree changes, file/symbol history, blame):
   prefer `codegraph_recent_changes`, `codegraph_modified_files`, `codegraph_file_history`,
   `codegraph_symbol_history`, `codegraph_blame` over raw `git` commands.
7. **Diagrams** for docs or reviews: `codegraph_diagram` / `codegraph_import_graph`
   emit Mermaid output.

## How to call

Under Code Mode the tools live in the `codegraph` namespace inside `execute`:
`tools.codegraph.codegraph_query({ query: "..." })`. If a tool's signature is not in the
Code Mode catalog, look it up first with `search({ namespace: "codegraph" })` and use the
exact `path` and signature it returns.

## Index freshness

The index is a snapshot. If results look stale (recent files/symbols missing, stale line
numbers), refresh and retry — do not silently fall back to grep:

```sh
codegraph index   # incremental re-index
codegraph stats   # index health: node/edge/file counts
```

## Fallbacks

CodeGraph is the wrong tool for: non-code text (docs, markdown, `.env`, generated files —
use grep/read), viewing a file's exact bytes (use `read`), and builds/tests (use shell).
If the server is disconnected (check `/mcps`), fall back to grep/glob/read and say so.
