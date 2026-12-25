# KaizenGo language server

A stdio Language Server Protocol server for KaizenGo specs and code, shared by:

- [`packages/zed-kaizengo`](../zed-kaizengo/README.md) (Zed dev extension)
- [`packages/vscode-kaizengo`](../vscode-kaizengo/README.md) (VS Code/Cursor extension)

## Features

- Go to Definition (F12 / Ctrl+click)
- Find All References (Shift+F12)
- Hover
- Completion in `apps/**/*.yaml`, Go, and TSX
- Diagnostics for view/layout problems in `app.yaml`
- `workspace/executeCommand` `kaizengo.reindex`

## Install

The server is not published to npm; install it by building it from this repository.

Requirements:

- Node.js 18+ and npm (Node 20+ recommended)
- A KaizenGo checkout (the server finds the repo root by walking up to `go.mod` + `apps/`)

From the KaizenGo repo root:

```bash
make lsp
```

This runs `npm install` in `packages/kaizengo-lsp` and writes the self-contained server bundle to:

```text
packages/kaizengo-lsp/out/server.js
```

There is no separate global install step. Re-run `make lsp` after pulling or editing files under `packages/kaizengo-lsp` (the Zed extension loads this bundle from the workspace).

### Use it in Zed

Install [`packages/zed-kaizengo`](../zed-kaizengo/README.md) as a dev extension after `make lsp` — see its README for the exact steps.

### Use it in VS Code / Cursor

Build and install the `.vsix` from `packages/vscode-kaizengo` — it bundles its own copy of `out/server.js`, so no separate LSP install is needed. See [`packages/vscode-kaizengo/README.md`](../vscode-kaizengo/README.md).

### Use it with any other LSP client

Launch the server over stdio:

```bash
node /absolute/path/to/kaizengo/packages/kaizengo-lsp/out/server.js --stdio
```

The server only serves `file://` documents inside a KaizenGo workspace and advertises definition, references, hover, completion (`"`, `'`, `.` triggers), diagnostics, and the `kaizengo.reindex` execute command.

## Build and test

```bash
make lsp
make lsp-test
```

Or directly:

```bash
cd packages/kaizengo-lsp
npm install
npm test
npm run check
npm run compile
```

`out/server.js` is a self-contained bundle (except Node's built-ins).

## Layout

| File | Role |
|------|------|
| `src/server.ts` | LSP connection, capabilities, handlers, diagnostics |
| `src/catalog.ts` | Loads and caches every app spec under `apps/*` |
| `src/parse.ts` | Extracts YAML symbols and classifies navigation paths |
| `src/resolve.ts` | Definitions and references for spec symbols |
| `src/complete.ts` | YAML / Go / TSX completion |
| `src/model-index.ts` | Model, field, query, command index |
| `src/view-model.ts` | Parses `app.yaml` into the Vis spec tree and issues |
| `src/offsets.ts` | Byte-offset ↔ LSP line/character conversion |
