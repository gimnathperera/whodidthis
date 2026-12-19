import * as vscode from 'vscode';
import { LineContext, LineResolver } from '../lineResolver';
import { CoexistenceReason, Settings } from '../config';
import { formatAnnotation } from './format';
import { isAbortError } from '../git/cache';
import type { Logger } from '../logger';

/** Delay before blaming after the cursor settles on a line that is not cached yet. */
const CURSOR_DELAY_MS = 80;
/** Idle time after typing before the edited document is blamed again. */
const TYPING_DELAY_MS = 600;

interface Rendered {
  editor: vscode.TextEditor;
  line: number;
}

/** Shows who last changed the line under the primary cursor, at the end of that line. */
export class InlineAnnotation implements vscode.Disposable {
  private readonly decoration = vscode.window.createTextEditorDecorationType({
    after: {
      color: new vscode.ThemeColor('whodidthis.annotationForeground'),
      margin: '0 0 0 3em',
      fontStyle: 'normal',
      fontWeight: 'normal',
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
  private readonly disposables: vscode.Disposable[] = [];
  private rendered: Rendered | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private ticket = 0;
  private pending: { uri: string; version: number; controller: AbortController } | undefined;
  private suppressedBy: CoexistenceReason | undefined;
  private typingUntil = 0;

  constructor(
    private readonly resolver: LineResolver,
    private readonly settings: () => Settings,
    private readonly log: Logger,
  ) {
    this.disposables.push(
      this.decoration,
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        this.clear();
        if (editor) this.schedule(editor, 0);
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor === vscode.window.activeTextEditor) this.onCursorMoved(e.textEditor);
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || e.document !== editor.document || e.contentChanges.length === 0) return;
        // Never show possibly-stale attribution while the user types.
        this.typingUntil = Date.now() + TYPING_DELAY_MS;
        this.clear();
        this.schedule(editor, TYPING_DELAY_MS);
      }),
      vscode.workspace.onDidCloseTextDocument((document) => this.resolver.forgetDocument(document.uri)),
    );
  }

  /** Whether a line in a document currently shows (or would show) the annotation. */
  isAnnotated(document: vscode.TextDocument, line: number): boolean {
    return !!this.rendered && this.rendered.editor.document === document && this.rendered.line === line;
  }

  get suppression(): CoexistenceReason | undefined {
    return this.suppressedBy;
  }

  setSuppression(reason: CoexistenceReason | undefined): void {
    this.suppressedBy = reason;
    this.refresh();
  }

  /** Re-render for the active editor, e.g. after settings or repository changes. */
  refresh(): void {
    this.clear();
    const editor = vscode.window.activeTextEditor;
    if (editor) this.schedule(editor, 0);
  }

  private enabled(): boolean {
    return this.settings().inlineEnabled && !this.suppressedBy;
  }

  private onCursorMoved(editor: vscode.TextEditor): void {
    if (!this.enabled()) return;
    // Typing also moves the cursor; the document-change handler already scheduled a render.
    if (Date.now() < this.typingUntil) return;
    const line = editor.selection.active.line;
    if (this.rendered?.editor === editor && this.rendered.line === line) return;
    // Cached: render at once, no debounce and no flicker.
    const cached = this.resolver.peek(editor.document, line);
    if (cached) {
      this.cancelTimer();
      this.ticket++;
      this.apply(editor, cached);
      return;
    }
    this.clear();
    this.schedule(editor, CURSOR_DELAY_MS);
  }

  private schedule(editor: vscode.TextEditor, delay: number): void {
    this.cancelTimer();
    if (!this.enabled()) return;
    if (delay === 0) {
      void this.render(editor);
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.render(editor);
    }, delay);
  }

  private cancelTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  /** One abort signal per document version; work for other documents or versions is cancelled. */
  private signalFor(document: vscode.TextDocument): AbortSignal {
    const uri = document.uri.toString();
    if (this.pending && (this.pending.uri !== uri || this.pending.version !== document.version)) {
      this.pending.controller.abort();
      this.pending = undefined;
    }
    if (!this.pending) this.pending = { uri, version: document.version, controller: new AbortController() };
    return this.pending.controller.signal;
  }

  private async render(editor: vscode.TextEditor): Promise<void> {
    if (!this.enabled() || editor !== vscode.window.activeTextEditor) return;
    const document = editor.document;
    if (LineResolver.check(document)) return;
    const line = editor.selection.active.line;
    if (document.lineAt(line).isEmptyOrWhitespace) {
      this.clear();
      return;
    }
    const cached = this.resolver.peek(document, line);
    if (cached) {
      this.apply(editor, cached);
      return;
    }
    const ticket = ++this.ticket;
    const version = document.version;
    try {
      const result = await this.resolver.resolve(document, line, this.signalFor(document));
      const stillCurrent =
        ticket === this.ticket &&
        editor === vscode.window.activeTextEditor &&
        editor.selection.active.line === line &&
        document.version === version &&
        this.enabled();
      if (!stillCurrent) return;
      if (typeof result === 'string') {
        this.clear();
        return;
      }
      this.apply(editor, result);
    } catch (error) {
      if (isAbortError(error)) return;
      this.log.errorOnce(error);
      if (ticket === this.ticket) this.clear();
    }
  }

  private apply(editor: vscode.TextEditor, context: LineContext): void {
    const line = editor.document.lineAt(context.line);
    if (line.isEmptyOrWhitespace) {
      this.clear();
      return;
    }
    const settings = this.settings();
    const { commit } = context.blame;
    const text = formatAnnotation(
      {
        author: context.authorLabel,
        time: commit.authorTime,
        sha: commit.sha,
        summary: commit.summary,
        uncommitted: commit.uncommitted,
      },
      { mode: settings.displayMode, dateFormat: settings.dateFormat, maxMessageLength: settings.maxMessageLength },
    );
    if (this.rendered && this.rendered.editor !== editor) {
      this.rendered.editor.setDecorations(this.decoration, []);
    }
    const end = line.range.end;
    editor.setDecorations(this.decoration, [
      { range: new vscode.Range(end, end), renderOptions: { after: { contentText: text } } },
    ]);
    this.rendered = { editor, line: context.line };
  }

  clear(): void {
    this.ticket++;
    this.cancelTimer();
    if (this.rendered) {
      this.rendered.editor.setDecorations(this.decoration, []);
      this.rendered = undefined;
    }
  }

  dispose(): void {
    this.clear();
    this.pending?.controller.abort();
    for (const d of this.disposables) d.dispose();
  }
}
