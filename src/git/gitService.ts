import * as path from 'node:path';
import { GitError, GitRunner } from './gitRunner';
import { BlameCommit, BlameLine, BlameResult, UNCOMMITTED_SHA, parseBlamePorcelain } from './blameParser';
import { CoalescingCache, LruCache } from './cache';
import { COMMIT_FORMAT, CommitDetails, LOG_FORMAT, LogEntry, parseCommitDetails, parseFileLog } from './logParser';
import { ParsedRemote, chooseRemote, parseRemoteConfig } from './remotes';
import type { Identity } from '../ui/format';

export interface RepoInfo {
  /** Repository (or worktree/submodule) root as reported by Git. */
  root: string;
  /** Path of the file relative to the root, with forward slashes. */
  relPath: string;
}

export interface BlameRequest {
  root: string;
  relPath: string;
  /** Changes whenever the text being blamed changes (e.g. the document version). */
  version: string | number;
  /** Unsaved text to blame instead of the file on disk. */
  contents?: string;
  /** 1-based inclusive line range; omit to blame the whole file. */
  range?: [number, number];
  ignoreWhitespace: boolean;
}

export type BlameOutcome =
  | { kind: 'ok'; result: BlameResult }
  /** Untracked file, or a repository without commits: every line is uncommitted. */
  | { kind: 'untracked' }
  /** Ignored by .gitignore: no attribution is shown. */
  | { kind: 'ignored' };

export interface LineBlame {
  line: BlameLine;
  commit: BlameCommit;
}

export interface HistoryPage {
  entries: LogEntry[];
  hasMore: boolean;
}

export interface RemoteInfo {
  name: string;
  remote: ParsedRemote;
}

const UNCOMMITTED_COMMIT: BlameCommit = Object.freeze({
  sha: UNCOMMITTED_SHA,
  author: '',
  authorEmail: '',
  authorTime: 0,
  authorTz: '',
  committer: '',
  committerEmail: '',
  committerTime: 0,
  summary: '',
  boundary: false,
  uncommitted: true,
}) as BlameCommit;

/** Returns blame information for a 0-based line, if known. */
export function lineBlame(outcome: BlameOutcome | undefined, line: number, relPath: string): LineBlame | undefined {
  if (!outcome || outcome.kind === 'ignored') return undefined;
  if (outcome.kind === 'untracked') {
    return {
      line: { sha: UNCOMMITTED_SHA, origLine: line + 1, finalLine: line + 1, filename: relPath },
      commit: UNCOMMITTED_COMMIT,
    };
  }
  const blameLine = outcome.result.lines[line];
  if (!blameLine) return undefined;
  const commit = outcome.result.commits.get(blameLine.sha);
  return commit ? { line: blameLine, commit } : undefined;
}

/** A full or abbreviated hash, optionally followed by `^`, or HEAD. Nothing that Git could read as an option. */
const SAFE_REF = /^(?:[0-9a-f]{4,64}|HEAD)\^?$/;
const SAFE_SHA = /^[0-9a-f]{4,64}$/;

export function isSafeRef(ref: string): boolean {
  return SAFE_REF.test(ref);
}

function isUntrackedError(error: unknown): boolean {
  if (!(error instanceof GitError) || error.kind !== 'failed') return false;
  return /no such path .* in HEAD|no such ref: ?HEAD|bad revision 'HEAD'|does not have any commits|ambiguous argument 'HEAD'/i.test(
    error.stderr || error.message,
  );
}

/**
 * Git operations used by the extension, with caching. It has no dependency on the
 * VS Code API so it can be unit tested and benchmarked in plain Node.
 */
export class GitService {
  private readonly repos = new LruCache<string, Promise<{ root: string; prefix: string } | null>>(500);
  private readonly blames = new CoalescingCache<BlameOutcome>(30);
  private readonly commits = new CoalescingCache<CommitDetails | null>(500);
  private readonly identities = new Map<string, Promise<Identity>>();
  private readonly remotes = new Map<string, Promise<RemoteInfo | undefined>>();
  private readonly heads = new Map<string, string>();

  constructor(readonly runner: GitRunner) {}

  private git(root: string, args: string[], signal?: AbortSignal, input?: string): Promise<string> {
    return this.runner.run(args, { cwd: root, ...(signal ? { signal } : {}), ...(input !== undefined ? { input } : {}) });
  }

  /** Finds the repository containing a file. Results are cached per directory. */
  async locate(filePath: string): Promise<RepoInfo | undefined> {
    const dir = path.dirname(filePath);
    let pending = this.repos.get(dir);
    if (!pending) {
      pending = this.runner
        .run(['rev-parse', '--show-toplevel', '--show-prefix'], { cwd: dir })
        .then((out) => {
          const [root, prefix = ''] = out.split('\n');
          // Git prints C:/forward/slashes on Windows; use the platform's native form.
          return root ? { root: path.normalize(root), prefix } : null;
        })
        .catch((error: unknown) => {
          if (error instanceof GitError && error.kind === 'notFound') throw error;
          return null;
        });
      this.repos.set(dir, pending);
      // Do not cache Git-not-found failures; Git may be installed later.
      pending.catch(() => this.repos.delete(dir));
    }
    const repo = await pending;
    if (!repo) return undefined;
    // Inside the .git directory itself there is no work tree path.
    if (filePath.split(path.sep).includes('.git')) return undefined;
    const relPath = (repo.prefix + path.basename(filePath)).replace(/\\/g, '/');
    return { root: repo.root, relPath };
  }

  /** Forgets cached repository locations (e.g. after a repository was created or removed). */
  resetRepositories(): void {
    this.repos.clear();
  }

  private blameKey(request: BlameRequest): string {
    const range = request.range ? `${request.range[0]}-${request.range[1]}` : 'all';
    return [request.root, request.relPath, request.version, request.ignoreWhitespace ? 'w' : '', range].join('\0');
  }

  peekBlame(request: BlameRequest): BlameOutcome | undefined {
    return this.blames.peek(this.blameKey(request));
  }

  blame(request: BlameRequest, signal?: AbortSignal): Promise<BlameOutcome> {
    return this.blames.get(this.blameKey(request), (inner) => this.runBlame(request, inner), signal);
  }

  private async runBlame(request: BlameRequest, signal: AbortSignal): Promise<BlameOutcome> {
    const args = ['blame', '--porcelain'];
    if (request.ignoreWhitespace) args.push('-w');
    if (request.range) args.push('-L', `${request.range[0]},${request.range[1]}`);
    if (request.contents !== undefined) args.push('--contents', '-');
    args.push('--', request.relPath);
    try {
      const output = await this.git(request.root, args, signal, request.contents);
      return { kind: 'ok', result: parseBlamePorcelain(output) };
    } catch (error) {
      if (!isUntrackedError(error)) throw error;
      const ignored = await this.isIgnored(request.root, request.relPath, signal);
      return { kind: ignored ? 'ignored' : 'untracked' };
    }
  }

  private async isIgnored(root: string, relPath: string, signal?: AbortSignal): Promise<boolean> {
    try {
      await this.git(root, ['check-ignore', '-q', '--', relPath], signal);
      return true;
    } catch (error) {
      if (error instanceof GitError && error.kind === 'failed' && error.exitCode === 1) return false;
      if (error instanceof GitError && error.kind === 'aborted') throw error;
      return false;
    }
  }

  /** Full commit message and metadata. Cached by repository and hash. */
  async commitDetails(root: string, sha: string, signal?: AbortSignal): Promise<CommitDetails | undefined> {
    if (sha === UNCOMMITTED_SHA || !SAFE_SHA.test(sha)) return undefined;
    const details = await this.commits.get(
      `${root}\0${sha}`,
      async (inner) => {
        try {
          const out = await this.git(root, ['show', '-s', `--format=${COMMIT_FORMAT}`, sha, '--'], inner);
          return parseCommitDetails(out) ?? null;
        } catch (error) {
          if (error instanceof GitError && error.kind === 'failed') return null;
          throw error;
        }
      },
      signal,
    );
    return details ?? undefined;
  }

  /**
   * One page of a file's history, newest first, following renames.
   * `git log --follow` does not combine reliably with `--skip`, so earlier pages are
   * read again and dropped; people rarely load more than a few pages.
   */
  async fileHistory(root: string, relPath: string, skip: number, count: number, signal?: AbortSignal): Promise<HistoryPage> {
    const args = ['log', '--follow', '-z', `--format=${LOG_FORMAT}`, '--name-status', `--max-count=${skip + count}`, '--', relPath];
    try {
      const out = await this.git(root, args, signal);
      const { entries } = parseFileLog(out, relPath);
      return { entries: entries.slice(skip), hasMore: entries.length >= skip + count };
    } catch (error) {
      if (isUntrackedError(error)) return { entries: [], hasMore: false };
      throw error;
    }
  }

  /** File contents at `ref:path`, or undefined when it does not exist there. */
  async readFileAt(root: string, ref: string, relPath: string, signal?: AbortSignal): Promise<string | undefined> {
    if (!isSafeRef(ref) || !path.isAbsolute(root)) return undefined;
    try {
      return await this.git(root, ['cat-file', '-p', `${ref}:${relPath}`], signal);
    } catch (error) {
      if (error instanceof GitError && error.kind === 'failed') return undefined;
      throw error;
    }
  }

  /** The repository's configured identity (`user.name`, `user.email`). */
  identity(root: string): Promise<Identity> {
    let pending = this.identities.get(root);
    if (!pending) {
      pending = this.git(root, ['config', '--get-regexp', '^user\\.(name|email)$'])
        .then((out) => {
          const identity: Identity = {};
          for (const line of out.split('\n')) {
            const m = /^user\.(name|email) (.*)$/i.exec(line.trim());
            if (!m) continue;
            if ((m[1] as string).toLowerCase() === 'name') identity.name = m[2] as string;
            else identity.email = m[2] as string;
          }
          return identity;
        })
        .catch(() => ({}));
      this.identities.set(root, pending);
    }
    return pending;
  }

  /** The remote used for "Open Commit on …", if a supported one exists. Never contacts the network. */
  remote(root: string): Promise<RemoteInfo | undefined> {
    let pending = this.remotes.get(root);
    if (!pending) {
      pending = (async () => {
        let config = '';
        try {
          config = await this.git(root, ['config', '--get-regexp', '^remote\\..*\\.url$']);
        } catch {
          return undefined;
        }
        const remotes = parseRemoteConfig(config);
        if (remotes.size === 0) return undefined;
        let upstreamRemote: string | undefined;
        try {
          const upstream = (await this.git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])).trim();
          upstreamRemote = [...remotes.keys()]
            .filter((name) => upstream.startsWith(name + '/'))
            .sort((a, b) => b.length - a.length)[0];
        } catch {
          // No upstream (detached HEAD, local branch).
        }
        return chooseRemote(remotes, upstreamRemote);
      })();
      this.remotes.set(root, pending);
    }
    return pending;
  }

  /** Current HEAD commit, or '' when the repository has no commits. */
  async readHead(root: string): Promise<string> {
    try {
      return (await this.git(root, ['rev-parse', '--verify', '-q', 'HEAD'])).trim();
    } catch {
      return '';
    }
  }

  /**
   * Records the HEAD commit for a repository. When it changed, cached blame and
   * repository details for that repository are dropped. Returns true when changed.
   */
  updateHead(root: string, head: string): boolean {
    const previous = this.heads.get(root);
    this.heads.set(root, head);
    if (previous === undefined || previous === head) return false;
    this.invalidateRepository(root);
    return true;
  }

  knownHead(root: string): string | undefined {
    return this.heads.get(root);
  }

  invalidateRepository(root: string): void {
    const prefix = root + '\0';
    this.blames.invalidate((key) => key.startsWith(prefix));
    this.remotes.delete(root);
    this.identities.delete(root);
  }

  /** Drops cached blame for one file (e.g. after it was saved or changed on disk). */
  invalidateFile(root: string, relPath: string): void {
    const prefix = `${root}\0${relPath}\0`;
    this.blames.invalidate((key) => key.startsWith(prefix));
  }

  invalidateAll(): void {
    this.blames.invalidate();
    this.remotes.clear();
    this.identities.clear();
    this.repos.clear();
  }

  /** For diagnostics and tests. */
  get stats(): { blameEntries: number; commitEntries: number; processes: number } {
    return { blameEntries: this.blames.size, commitEntries: this.commits.size, processes: this.runner.processCount };
  }
}
