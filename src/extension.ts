import * as vscode from 'vscode';
import { GitRunner } from './git/gitRunner';
import { GitService } from './git/gitService';
import { GitBridge } from './gitBridge';
import { LineResolver } from './lineResolver';
import { Logger } from './logger';
import { SECTION, Settings, affectsCoexistence, detectOtherInlineBlame, readSettings } from './config';
import { InlineAnnotation } from './ui/inlineAnnotation';
import { BlameHoverProvider } from './ui/hoverProvider';
import { RevisionContentProvider, SCHEME } from './ui/diff';
import { registerCommands } from './commands';

/** Exposed for integration tests only. */
export interface WhoDidThisApi {
  service: GitService;
  resolver: LineResolver;
  inline: InlineAnnotation;
  ready: Promise<void>;
  /** Time spent in activate(), in milliseconds. */
  activationMs: number;
}

export function activate(context: vscode.ExtensionContext): WhoDidThisApi {
  const activationStart = performance.now();
  const log = new Logger();
  let settings: Settings = readSettings();
  const getSettings = () => settings;

  const runner = new GitRunner();
  const service = new GitService(runner);
  const resolver = new LineResolver(service, getSettings);
  const inline = new InlineAnnotation(resolver, getSettings, log);
  const bridge = new GitBridge();
  inline.setSuppression(detectOtherInlineBlame());

  context.subscriptions.push(
    log,
    bridge,
    inline,
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, new RevisionContentProvider(service)),
    vscode.languages.registerHoverProvider({ scheme: 'file' }, new BlameHoverProvider(resolver, inline, getSettings)),
    ...registerCommands({ resolver, inline, settings: getSettings, log }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SECTION)) {
        const previous = settings;
        settings = readSettings();
        if (previous.ignoreWhitespace !== settings.ignoreWhitespace) service.invalidateAll();
        inline.refresh();
      }
      if (affectsCoexistence(e)) inline.setSuppression(detectOtherInlineBlame());
    }),
    vscode.extensions.onDidChange(() => inline.setSuppression(detectOtherInlineBlame())),

    // HEAD moved (commit, checkout, pull, rebase…): cached attribution may be stale.
    bridge.onHeadChange(() => {
      service.invalidateAll();
      resolver.reset();
      inline.refresh();
    }),
    bridge.onRepositoriesChange(() => {
      resolver.reset();
      inline.refresh();
    }),

    // Git may have run outside VS Code while the window was in the background.
    vscode.window.onDidChangeWindowState(async (state) => {
      if (!state.focused || bridge.available) return;
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const repo = await resolver.repoFor(editor.document).catch(() => undefined);
      if (!repo) return;
      if (service.updateHead(repo.root, await service.readHead(repo.root))) {
        resolver.reset();
        inline.refresh();
      }
    }),

    vscode.workspace.onDidSaveTextDocument((document) => {
      if (vscode.window.activeTextEditor?.document === document) inline.refresh();
    }),
  );

  // Connecting to the built-in Git extension happens after activation returns,
  // so it never delays startup. Until then Git from PATH is used.
  const ready = bridge.initialize().then((gitPath) => {
    if (gitPath && gitPath !== runner.getGitPath()) {
      runner.setGitPath(gitPath);
      service.invalidateAll();
    }
    inline.refresh();
  });

  return { service, resolver, inline, ready, activationMs: performance.now() - activationStart };
}

export function deactivate(): void {
  // Everything is disposed through the extension context.
}
