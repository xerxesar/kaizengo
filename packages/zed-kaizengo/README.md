# KaizenGo Zed extension

Zed extension that runs the KaizenGo language server (`packages/kaizengo-lsp`) for YAML, Go, and TSX files.

## What it does

Same language features as the VS Code extension (it is the same language server):

- Go to Definition / Find All References / Hover in `app.yaml` and model specs
- Completion in `apps/**/*.yaml`, Go `ModelRegistry` calls, and TSX `query` / `command` / `model` / field attributes
- Diagnostics for view/layout problems in `app.yaml`

The **Vis** side panel is VS Code/Cursor only; Zed has no webview/custom-editor equivalent.

## Install

Requirements:

- **Node.js** on your `PATH` (the extension launches the server with `node`)
- **Rust** installed via [rustup](https://www.rust-lang.org/tools/install) — Zed compiles extensions to WebAssembly and installs the `wasm32-wasip2` target automatically when Rust comes from rustup
- The KaizenGo repo open as the Zed worktree root

Steps:

1. Build the language server from the KaizenGo repo root:

   ```bash
   make lsp
   ```

   This creates `packages/kaizengo-lsp/out/server.js`. (`make zed-ext` does the same and prints a reminder.)

2. In Zed, open the command palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and run **zed: install dev extension** (also available as the **Install Dev Extension** button on the Extensions page).

3. Select the `packages/zed-kaizengo` directory (the folder containing `extension.toml`), not a file inside it.

4. Wait for Zed to compile the extension. Open the KaizenGo repo root in Zed and open `apps/<name>/app.yaml`; the extension starts `kaizengo-lsp` for Zed's built-in `YAML`, `Go`, and `TSX` languages.

5. Try **F12** on a `depends` / `uses` / `models` value, hover a symbol, or trigger completion with `Ctrl+Space`.

## Verify and troubleshoot

- The server is launched as `<worktree>/packages/kaizengo-lsp/out/server.js --stdio`.
- If Zed reports that the server is missing, run `make lsp` in the repo root and restart Zed (or reload the dev extension).
- Check the log from the command palette with **zed: open log**, or launch Zed from a terminal with `zed --foreground` for extension/compiler output.
- If you override `language_servers` for one of these languages in Zed settings, include `"kaizengo-lsp"` (or `"..."`), for example:

  ```json
  {
    "languages": {
      "YAML": {
        "language_servers": ["kaizengo-lsp", "..."]
      }
    }
  }
  ```

- After changing files under `packages/kaizengo-lsp`, run `make lsp` again and restart Zed so the new bundle is loaded.
- To remove it, uninstall the dev extension from Zed's Extensions page.

The **Vis** panel is not available in Zed; open the same workspace in VS Code or Cursor if you need it.
