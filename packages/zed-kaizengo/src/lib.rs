use zed_extension_api::{self as zed, LanguageServerId, Result, Worktree};

const SERVER_PATH: &str = "packages/kaizengo-lsp/out/server.js";

struct KaizenGoExtension;

impl zed::Extension for KaizenGoExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &LanguageServerId,
        worktree: &Worktree,
    ) -> Result<zed::Command> {
        if worktree.read_text_file(SERVER_PATH).is_err() {
            return Err(format!(
                "KaizenGo LSP server not found at {SERVER_PATH}. Run `make lsp` in the KaizenGo workspace."
            ));
        }
        let node = worktree.which("node").ok_or_else(|| {
            "KaizenGo LSP requires Node.js, but `node` was not found in PATH.".to_string()
        })?;
        let server = format!("{}/{SERVER_PATH}", worktree.root_path());
        Ok(zed::Command::new(node).arg(server).arg("--stdio"))
    }
}

zed::register_extension!(KaizenGoExtension);
