import { spawn } from 'node:child_process';

export type GitErrorKind = 'notFound' | 'failed' | 'aborted' | 'timeout' | 'tooLarge';

export class GitError extends Error {
  constructor(
    message: string,
    readonly kind: GitErrorKind,
    readonly exitCode?: number,
    readonly stderr = '',
  ) {
    super(message);
    this.name = 'GitError';
  }
}

export interface GitRunOptions {
  /** Working directory. Always a repository root or a directory inside one. */
  cwd: string;
  signal?: AbortSignal;
  /** Written to the process's stdin (used for `git blame --contents -`). */
  input?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_OUTPUT = 64 * 1024 * 1024;

/**
 * Runs Git with an argument array (never through a shell), with a concurrency cap,
 * cancellation, timeouts and an output limit.
 */
export class GitRunner {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  /** Number of Git processes started. Used by tests and benchmarks. */
  processCount = 0;

  constructor(
    private gitPath = 'git',
    private readonly maxConcurrent = 4,
  ) {}

  setGitPath(path: string): void {
    this.gitPath = path;
  }

  getGitPath(): string {
    return this.gitPath;
  }

  async run(args: readonly string[], options: GitRunOptions): Promise<string> {
    await this.acquire(options.signal);
    try {
      return await this.spawnGit(args, options);
    } finally {
      this.release();
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(new GitError('Aborted', 'aborted'));
    }
    if (this.active < this.maxConcurrent) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const start = () => {
        signal?.removeEventListener('abort', onAbort);
        this.active++;
        resolve();
      };
      const onAbort = () => {
        const index = this.waiting.indexOf(start);
        if (index >= 0) this.waiting.splice(index, 1);
        reject(new GitError('Aborted', 'aborted'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiting.push(start);
    });
  }

  private release(): void {
    this.active--;
    const next = this.waiting.shift();
    if (next) next();
  }

  private spawnGit(args: readonly string[], options: GitRunOptions): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new GitError('Aborted', 'aborted'));
        return;
      }
      this.processCount++;
      const child = spawn(this.gitPath, ['-c', 'core.quotePath=false', ...args], {
        cwd: options.cwd,
        shell: false,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          // Never take the index lock for read-only commands.
          GIT_OPTIONAL_LOCKS: '0',
          LC_ALL: 'C',
        },
      });

      const chunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      let size = 0;
      let settled = false;

      const finish = (error: GitError | undefined, output?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        if (error) reject(error);
        else resolve(output ?? '');
      };

      const kill = () => {
        try {
          child.kill();
        } catch {
          // Process already gone.
        }
      };

      const onAbort = () => {
        kill();
        finish(new GitError('Aborted', 'aborted'));
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });

      const timer = setTimeout(() => {
        kill();
        finish(new GitError(`git ${args[0] ?? ''} timed out`, 'timeout'));
      }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

      const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxOutput) {
          kill();
          finish(new GitError(`git ${args[0] ?? ''} output too large`, 'tooLarge'));
          return;
        }
        chunks.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (errChunks.length < 64) errChunks.push(chunk);
      });

      child.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
          finish(new GitError(`Git was not found at "${this.gitPath}"`, 'notFound'));
        } else {
          finish(new GitError(error.message, 'failed'));
        }
      });

      child.on('close', (code) => {
        const stderr = Buffer.concat(errChunks).toString('utf8').trim();
        if (code === 0) {
          finish(undefined, Buffer.concat(chunks).toString('utf8'));
        } else {
          finish(new GitError(stderr || `git ${args[0] ?? ''} exited with ${code}`, 'failed', code ?? undefined, stderr));
        }
      });

      child.stdin.on('error', () => {
        // Git may exit before reading all input (e.g. on a bad path); the close handler reports it.
      });
      if (options.input !== undefined) {
        child.stdin.end(options.input, 'utf8');
      } else {
        child.stdin.end();
      }
    });
  }
}
