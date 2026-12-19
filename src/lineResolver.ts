import * as vscode from 'vscode';
import { BlameOutcome, BlameRequest, GitService, LineBlame, RepoInfo, lineBlame } from './git/gitService';
import { Identity, isCurrentUser } from './ui/format';
import type { Settings } from './config';

/** Files with more lines than this are blamed in windows around the cursor. */
export const LARGE_FILE_LINES = 5000;
export const WINDOW_LINES = 400;
/** Documents larger than this (in characters) are not blamed automatically. */
export const MAX_DOCUMENT_CHARS = 5 * 1024 * 1024;

export type Unavailable = 'notFile' | 'noRepo' | 'ignored' | 'tooLarge' | 'noBlame';

export interface LineContext {
  document: vscode.TextDocument;
  /** 0-based line in the document. */
  line: number;
  repo: RepoInfo;
  blame: LineBlame;
  /** True for changes by the current Git user (and for uncommitted changes). */
  isYou: boolean;
  /** "You", the author name, or '' for uncommitted changes when "You" is turned off and no name is configured. */
  authorLabel: string;
}

function gitLineCount(document: vscode.TextDocument): number {
  const last = document.lineAt(document.lineCount - 1);
  return last.text.length === 0 && document.lineCount > 1 ? document.lineCount - 1 : document.lineCount;
}

function documentChars(document: vscode.TextDocument): number {
  return document.offsetAt(document.lineAt(document.lineCount - 1).range.end);
}

/** Resolves blame information for document lines, with synchronous access to cached results. */
export class LineResolver {
  private readonly repoByUri = new Map<string, RepoInfo | null>();
  private readonly identityByRoot = new Map<string, Identity>();

  constructor(
    readonly service: GitService,
    private readonly settings: () => Settings,
  ) {}

  /** Whether a document can have blame at all, without running Git. */
  static check(document: vscode.TextDocument): Unavailable | undefined {
    if (document.uri.scheme !== 'file') return 'notFile';
    if (documentChars(document) > MAX_DOCUMENT_CHARS) return 'tooLarge';
    return undefined;
  }

  async repoFor(document: vscode.TextDocument): Promise<RepoInfo | undefined> {
    const key = document.uri.toString();
    if (this.repoByUri.has(key)) return this.repoByUri.get(key) ?? undefined;
    const repo = await this.service.locate(document.uri.fsPath);
    this.repoByUri.set(key, repo ?? null);
    if (repo && !this.identityByRoot.has(repo.root)) {
      this.identityByRoot.set(repo.root, await this.service.identity(repo.root));
    }
    return repo;
  }

  forgetDocument(uri: vscode.Uri): void {
    this.repoByUri.delete(uri.toString());
  }

  /** Called when repositories appear or disappear, or HEAD changes. */
  reset(): void {
    this.repoByUri.clear();
    this.identityByRoot.clear();
    this.service.resetRepositories();
  }

  private request(document: vscode.TextDocument, repo: RepoInfo, line: number, withContents: boolean): BlameRequest {
    const total = gitLineCount(document);
    const request: BlameRequest = {
      root: repo.root,
      relPath: repo.relPath,
      version: document.version,
      ignoreWhitespace: this.settings().ignoreWhitespace,
    };
    // Unsaved text is blamed as-is so local edits are attributed correctly.
    if (withContents && document.isDirty) request.contents = document.getText();
    if (total > LARGE_FILE_LINES) {
      const index = Math.floor(line / WINDOW_LINES);
      request.range = [index * WINDOW_LINES + 1, Math.min(total, (index + 1) * WINDOW_LINES)];
    }
    return request;
  }

  private context(document: vscode.TextDocument, repo: RepoInfo, line: number, outcome: BlameOutcome): LineContext | undefined {
    const blame = lineBlame(outcome, line, repo.relPath);
    if (!blame) return undefined;
    const settings = this.settings();
    const identity = this.identityByRoot.get(repo.root);
    const { commit } = blame;
    const isYou = commit.uncommitted || isCurrentUser(commit.author, commit.authorEmail, identity);
    let authorLabel: string;
    if (commit.uncommitted) {
      authorLabel = settings.showYou ? 'You' : (identity?.name ?? '');
    } else {
      authorLabel = settings.showYou && isYou ? 'You' : commit.author || commit.authorEmail || 'Unknown author';
    }
    return { document, line, repo, blame, isYou, authorLabel };
  }

  /** Cached information only; never runs Git. */
  peek(document: vscode.TextDocument, line: number): LineContext | undefined {
    if (LineResolver.check(document)) return undefined;
    const repo = this.repoByUri.get(document.uri.toString());
    if (!repo || line >= gitLineCount(document)) return undefined;
    const outcome = this.service.peekBlame(this.request(document, repo, line, false));
    return outcome ? this.context(document, repo, line, outcome) : undefined;
  }

  /** Blame for one 0-based line, running Git when it is not cached. */
  async resolve(document: vscode.TextDocument, line: number, signal?: AbortSignal): Promise<LineContext | Unavailable> {
    const unavailable = LineResolver.check(document);
    if (unavailable) return unavailable;
    const repo = await this.repoFor(document);
    if (!repo) return 'noRepo';
    if (signal?.aborted) return 'noBlame';
    if (line >= gitLineCount(document)) return 'noBlame';
    const outcome = await this.service.blame(this.request(document, repo, line, true), signal);
    if (outcome.kind === 'ignored') return 'ignored';
    return this.context(document, repo, line, outcome) ?? 'noBlame';
  }

  /**
   * Blame for a block of lines (0-based, inclusive). Large files are blamed for exactly
   * this range; smaller files reuse the cached full-file blame.
   */
  async resolveRange(
    document: vscode.TextDocument,
    startLine: number,
    endLine: number,
    signal?: AbortSignal,
  ): Promise<{ repo: RepoInfo; outcome: BlameOutcome; start: number; end: number } | Unavailable> {
    const unavailable = LineResolver.check(document);
    if (unavailable) return unavailable;
    const repo = await this.repoFor(document);
    if (!repo) return 'noRepo';
    const total = gitLineCount(document);
    const start = Math.max(0, Math.min(startLine, total - 1));
    const end = Math.max(start, Math.min(endLine, total - 1));
    const request = this.request(document, repo, start, true);
    if (total > LARGE_FILE_LINES) request.range = [start + 1, end + 1];
    const outcome = await this.service.blame(request, signal);
    if (outcome.kind === 'ignored') return 'ignored';
    return { repo, outcome, start, end };
  }

  identity(root: string): Identity | undefined {
    return this.identityByRoot.get(root);
  }
}
