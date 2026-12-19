import * as path from 'node:path';
import * as vscode from 'vscode';
import type { GitService } from '../git/gitService';
import type { LogEntry } from '../git/logParser';
import type { LineContext } from '../lineResolver';
import { shortSha } from './format';

export const SCHEME = 'whodidthis';

interface RevisionQuery {
  root: string;
  /** Commit-ish, or '' for an empty document. */
  ref: string;
  path: string;
}

/** A read-only document showing a file at a revision. */
export function revisionUri(root: string, ref: string, relPath: string): vscode.Uri {
  const query: RevisionQuery = { root, ref, path: relPath };
  // The path keeps the file name so the language mode is detected as usual.
  return vscode.Uri.from({ scheme: SCHEME, path: '/' + relPath, query: JSON.stringify(query) });
}

export class RevisionContentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly service: GitService) {}

  async provideTextDocumentContent(uri: vscode.Uri, token: vscode.CancellationToken): Promise<string> {
    let query: RevisionQuery;
    try {
      query = JSON.parse(uri.query) as RevisionQuery;
    } catch {
      return '';
    }
    if (!query.ref || typeof query.root !== 'string' || typeof query.path !== 'string') return '';
    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    try {
      return (await this.service.readFileAt(query.root, query.ref, query.path, controller.signal)) ?? '';
    } catch {
      return '';
    } finally {
      sub.dispose();
    }
  }
}

export interface DiffOptions {
  /** Keep focus where it is (for example in a Quick Pick that stays open). */
  preserveFocus?: boolean;
}

async function openDiff(
  left: vscode.Uri,
  right: vscode.Uri,
  title: string,
  line: number | undefined,
  diffOptions: DiffOptions = {},
): Promise<void> {
  const options: vscode.TextDocumentShowOptions = { preview: true, preserveFocus: diffOptions.preserveFocus ?? false };
  if (line !== undefined && line >= 0) {
    options.selection = new vscode.Range(line, 0, line, 0);
  }
  await vscode.commands.executeCommand('vscode.diff', left, right, title, options);
}

/** Opens the change that last touched a line, positioned on that line. */
export async function viewLineChanges(service: GitService, context: LineContext, options: DiffOptions = {}): Promise<void> {
  const { repo, blame, document, line } = context;
  const name = path.posix.basename(repo.relPath);

  if (blame.commit.uncommitted) {
    const head = await service.readHead(repo.root);
    const left = head ? revisionUri(repo.root, 'HEAD', repo.relPath) : revisionUri(repo.root, '', repo.relPath);
    await openDiff(left, document.uri, `${name} (HEAD ↔ Working Tree)`, line, options);
    return;
  }

  const { commit } = blame;
  await viewCommitFile(repo.root, commit.sha, blame.line.filename || repo.relPath, commit.previous, blame.line.origLine, options);
}

/** Opens the change a history entry made to the file. */
export async function viewHistoryEntry(root: string, entry: LogEntry): Promise<void> {
  const parent = entry.parents[0];
  const left =
    parent && entry.status !== 'A'
      ? revisionUri(root, parent, entry.previousPath ?? entry.path)
      : revisionUri(root, '', entry.path);
  const right = entry.status === 'D' ? revisionUri(root, '', entry.path) : revisionUri(root, entry.sha, entry.path);
  const name = path.posix.basename(entry.path);
  const title = parent ? `${name} (${shortSha(entry.sha)}^ ↔ ${shortSha(entry.sha)})` : `${name} (added in ${shortSha(entry.sha)})`;
  await openDiff(left, right, title, undefined);
}

/**
 * Opens a commit's change to a file, positioned on a line of that commit's version.
 * Without a known previous version (first commit, file added, or the edge of a shallow
 * clone) the left side is the parent's version when it exists, otherwise empty.
 */
export async function viewCommitFile(
  root: string,
  sha: string,
  filename: string,
  previous: { sha: string; filename: string } | undefined,
  origLine: number | undefined,
  options: DiffOptions = {},
): Promise<void> {
  const left = previous ? revisionUri(root, previous.sha, previous.filename) : revisionUri(root, `${sha}^`, filename);
  const right = revisionUri(root, sha, filename);
  const name = path.posix.basename(filename);
  const title = previous ? `${name} (${shortSha(sha)}^ ↔ ${shortSha(sha)})` : `${name} (added in ${shortSha(sha)})`;
  await openDiff(left, right, title, origLine !== undefined ? origLine - 1 : undefined, options);
}
