import * as vscode from "vscode";
import {
  LanguageClient,
  type LanguageClientOptions,
  type ServerOptions,
  TransportKind,
} from "vscode-languageclient/node";
import { isAppYaml, ViewEditor } from "./view-editor";

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const viewEditor = new ViewEditor(context);
  const serverModule = context.asAbsolutePath("out/server.js");
  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.stdio, args: ["--stdio"] },
    debug: { module: serverModule, transport: TransportKind.stdio, args: ["--stdio"] },
  };
  const fileWatcher = vscode.workspace.createFileSystemWatcher("**/apps/**/*.{yaml,yml}");
  const clientOptions: LanguageClientOptions = {
    documentSelector: [
      { language: "yaml", scheme: "file", pattern: "**/apps/**/*.{yaml,yml}" },
      { language: "go", scheme: "file", pattern: "**/*.go" },
      { language: "typescriptreact", scheme: "file", pattern: "**/apps/**/*.tsx" },
    ],
    synchronize: {
      fileEvents: fileWatcher,
    },
  };
  client = new LanguageClient("kaizengo", "KaizenGo", serverOptions, clientOptions);

  context.subscriptions.push(
    fileWatcher,
    vscode.commands.registerCommand("kaizengo.reindex", async () => {
      if (client) {
        await client.sendRequest("workspace/executeCommand", { command: "kaizengo.reindex" });
      }
      vscode.window.showInformationMessage("KaizenGo: app.yaml catalog reindexed");
    }),
    vscode.commands.registerCommand("kaizengo.openViewEditor", () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !isAppYaml(editor.document)) {
        vscode.window.showInformationMessage("KaizenGo: open an app.yaml spec to use Vis");
        return;
      }
      viewEditor.open(editor.document);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor && isAppYaml(editor.document)) viewEditor.follow(editor.document);
    }),
    vscode.workspace.onDidChangeTextDocument((event) => viewEditor.sync(event.document)),
  );

  await client.start();
}

export async function deactivate(): Promise<void> {
  if (!client) return;
  await client.stop();
  client = undefined;
}
