import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CompletionItemKind,
  DidChangeWatchedFilesNotification,
  DiagnosticSeverity,
  MarkupKind,
  ProposedFeatures,
  TextDocumentSyncKind,
  TextDocuments,
  TextEdit,
  createConnection,
  type CompletionItem,
  type Diagnostic,
  type Hover,
  type InitializeParams,
  type InitializeResult,
  type Location,
  type Position,
  type Range,
  type TextDocumentPositionParams,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { appNameFromFile, findRepoRoot, loadCatalog, type Catalog } from "./catalog";
import { complete, type Completion } from "./complete";
import { offsetToPosition, positionToOffset } from "./offsets";
import { classify, collectSymbols, symbolAt, type YamlSymbol } from "./parse";
import { resolveDefinition, resolveReferences, type NavTarget, type ResolveContext } from "./resolve";
import { parseSpec } from "./view-model";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const catalogs = new Map<string, Catalog>();
const pendingDiagnostics = new Map<string, ReturnType<typeof setTimeout>>();
let supportsWatchedFiles = false;

const completionKind: Record<Completion["kind"], CompletionItemKind> = {
  model: CompletionItemKind.Class,
  field: CompletionItemKind.Field,
  query: CompletionItemKind.Function,
  command: CompletionItemKind.Method,
  type: CompletionItemKind.Interface,
  enum: CompletionItemKind.EnumMember,
};

function toRange(text: string, start: number, end: number): Range {
  const from = offsetToPosition(text, start);
  const to = offsetToPosition(text, Math.max(start, end));
  return {
    start: { line: from.line, character: from.character },
    end: { line: to.line, character: to.character },
  };
}

function fileFromUri(uri: string): string {
  try {
    return path.normalize(fileURLToPath(uri));
  } catch {
    return "";
  }
}

function slashPath(file: string): string {
  return file.replace(/\\/g, "/");
}

function isAppYaml(file: string): boolean {
  return /(^|\/)apps\/[^/]+\/app\.yaml$/.test(slashPath(file));
}

function isSpecYaml(file: string): boolean {
  const norm = slashPath(file);
  return (
    /(^|\/)apps\/[^/]+\/app\.yaml$/.test(norm) ||
    /(^|\/)apps\/[^/]+\/models\/.+\.ya?ml$/.test(norm)
  );
}

function canComplete(file: string): boolean {
  const norm = slashPath(file);
  if (/\.ya?ml$/i.test(file)) return /(^|\/)apps\//.test(norm);
  if (/\.(tsx|jsx)$/i.test(file)) return /(^|\/)apps\//.test(norm);
  if (file.endsWith(".go")) return true;
  return false;
}

function catalogFor(file: string): Catalog | undefined {
  const root = findRepoRoot(file);
  if (!root) return undefined;
  let catalog = catalogs.get(root);
  if (!catalog) {
    catalog = loadCatalog(root);
    catalogs.set(root, catalog);
  }
  return catalog;
}

function reindexFile(file: string): void {
  const root = findRepoRoot(file);
  if (root) catalogs.set(root, loadCatalog(root));
}

function reindexAll(): void {
  for (const root of catalogs.keys()) {
    catalogs.set(root, loadCatalog(root));
  }
}

function resolveCtx(doc: TextDocument): ResolveContext | undefined {
  const file = fileFromUri(doc.uri);
  if (!file) return undefined;
  const catalog = catalogFor(file);
  if (!catalog) return undefined;
  const text = doc.getText();
  const symbols = collectSymbols(text);
  const appName = appNameFromFile(file) ?? symbols.find((s) => s.path === "name")?.value;
  if (!appName) return undefined;
  return { catalog, appName, file, text, symbols };
}

function symbolAtPosition(ctx: ResolveContext, pos: Position): YamlSymbol | undefined {
  const offset = positionToOffset(ctx.text, pos.line, pos.character);
  return symbolAt(ctx.symbols, offset);
}

function textFor(file: string): string {
  for (const doc of documents.all()) {
    if (fileFromUri(doc.uri) === file) return doc.getText();
  }
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function toLocation(target: NavTarget): Location {
  return {
    uri: pathToFileURL(path.resolve(target.file)).toString(),
    range: toRange(textFor(target.file), target.start, target.end),
  };
}

function toCompletionItem(text: string, item: Completion): CompletionItem {
  return {
    label: item.label,
    kind: completionKind[item.kind],
    detail: item.detail,
    documentation: { kind: MarkupKind.Markdown, value: item.documentation },
    sortText: item.sort,
    filterText: item.label,
    textEdit: TextEdit.replace(toRange(text, item.replace.start, item.replace.end), item.label),
  };
}

function diagnosticsFor(doc: TextDocument): Diagnostic[] {
  const text = doc.getText();
  const spec = parseSpec(text);
  const out: Diagnostic[] = [];
  for (const issue of spec.issues) {
    out.push({
      severity: issue.severity === "error" ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
      range: toRange(text, issue.range.start, issue.range.end),
      message: issue.message,
      source: "kaizengo",
    });
  }
  if (spec.error) {
    out.push({
      severity: DiagnosticSeverity.Error,
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
      message: spec.error,
      source: "kaizengo",
    });
  }
  return out;
}

function validate(doc: TextDocument): void {
  const file = fileFromUri(doc.uri);
  if (!isAppYaml(file)) {
    connection.sendDiagnostics({ uri: doc.uri, diagnostics: [] });
    return;
  }
  connection.sendDiagnostics({ uri: doc.uri, diagnostics: diagnosticsFor(doc) });
}

function scheduleValidate(doc: TextDocument): void {
  const prev = pendingDiagnostics.get(doc.uri);
  if (prev) clearTimeout(prev);
  pendingDiagnostics.set(
    doc.uri,
    setTimeout(() => {
      pendingDiagnostics.delete(doc.uri);
      validate(doc);
    }, 120),
  );
}

connection.onInitialize((params: InitializeParams): InitializeResult => {
  supportsWatchedFiles = !!params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration;
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      definitionProvider: true,
      referencesProvider: true,
      hoverProvider: true,
      completionProvider: {
        triggerCharacters: ['"', "'", "."],
      },
      executeCommandProvider: {
        commands: ["kaizengo.reindex"],
      },
    },
  };
});

connection.onInitialized(() => {
  if (!supportsWatchedFiles) return;
  void connection.client
    .register(DidChangeWatchedFilesNotification.type, {
      watchers: [
        { globPattern: "**/apps/**/*.yaml" },
        { globPattern: "**/apps/**/*.yml" },
      ],
    })
    .catch(() => {});
});

connection.onDidChangeWatchedFiles((params) => {
  for (const change of params.changes) {
    const file = fileFromUri(change.uri);
    if (file) reindexFile(file);
  }
});

connection.onExecuteCommand((params) => {
  if (params.command === "kaizengo.reindex") {
    reindexAll();
    return { ok: true };
  }
  return null;
});

connection.onDefinition((params): Location[] => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return [];
  if (!isSpecYaml(fileFromUri(doc.uri))) return [];
  const ctx = resolveCtx(doc);
  if (!ctx) return [];
  const sym = symbolAtPosition(ctx, params.position);
  if (!sym) return [];
  return resolveDefinition(ctx, sym).map(toLocation);
});

connection.onReferences((params): Location[] => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return [];
  if (!isSpecYaml(fileFromUri(doc.uri))) return [];
  const ctx = resolveCtx(doc);
  if (!ctx) return [];
  const sym = symbolAtPosition(ctx, params.position);
  if (!sym) return [];
  return resolveReferences(ctx, sym).map(toLocation);
});

connection.onHover((params): Hover | null => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return null;
  if (!isSpecYaml(fileFromUri(doc.uri))) return null;
  const ctx = resolveCtx(doc);
  if (!ctx) return null;
  const sym = symbolAtPosition(ctx, params.position);
  if (!sym) return null;
  const kind = classify(sym.path);
  if (kind === "none") return null;
  const defs = resolveDefinition(ctx, sym);
  const refs =
    kind === "provides" || kind === "screen-component"
      ? resolveReferences(ctx, sym).filter((t) => t.file !== ctx.file || t.start !== sym.range.start)
      : [];
  let value: string;
  if (defs.length) {
    value = `${defs.map((d) => `\`${d.tooltip}\``).join(" · ")}\n\nGo to Definition (**F12** / Ctrl+click)`;
  } else if (refs.length) {
    value = `${refs.length} reference${refs.length === 1 ? "" : "s"}\n\nFind All References (**Shift+F12**)`;
  } else {
    return null;
  }
  return {
    contents: { kind: MarkupKind.Markdown, value },
    range: toRange(ctx.text, sym.range.start, sym.range.end),
  };
});

connection.onCompletion((params: TextDocumentPositionParams): CompletionItem[] => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return [];
  const file = fileFromUri(doc.uri);
  if (!file || !canComplete(file)) return [];
  const catalog = catalogFor(file);
  if (!catalog) return [];
  const text = doc.getText();
  const offset = positionToOffset(text, params.position.line, params.position.character);
  return complete({ catalog, file, text, offset }).map((item) => toCompletionItem(text, item));
});

documents.onDidOpen((event) => scheduleValidate(event.document));
documents.onDidChangeContent((event) => scheduleValidate(event.document));
documents.onDidSave((event) => {
  const file = fileFromUri(event.document.uri);
  if (/\.ya?ml$/i.test(file)) reindexFile(file);
});
documents.onDidClose((event) => {
  const pending = pendingDiagnostics.get(event.document.uri);
  if (pending) {
    clearTimeout(pending);
    pendingDiagnostics.delete(event.document.uri);
  }
  connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

documents.listen(connection);
connection.listen();
