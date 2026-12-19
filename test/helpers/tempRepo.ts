import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface Author {
  name: string;
  email: string;
}

export const ALICE: Author = { name: 'Alice Doe', email: 'alice@example.com' };
export const BOB: Author = { name: 'Bob Smith', email: 'bob@example.com' };
export const CAROL: Author = { name: 'Carol Jones', email: 'carol@example.com' };

/** A throwaway Git repository with deterministic authors and dates. */
export class TempRepo {
  readonly root: string;
  private clock = Date.UTC(2026, 0, 1, 12, 0, 0) / 1000;

  constructor(prefix = 'whodidthis-') {
    // Native realpath avoids /var vs /private/var on macOS and expands 8.3 short names
    // (C:\Users\RUNNER~1) on Windows, so paths compare equal to what Git reports.
    this.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'user.name', ALICE.name);
    this.git('config', 'user.email', ALICE.email);
    this.git('config', 'commit.gpgsign', 'false');
    this.git('config', 'core.autocrlf', 'false');
  }

  git(...args: string[]): string {
    return execFileSync('git', args, {
      cwd: this.root,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HOME: this.root, XDG_CONFIG_HOME: this.root },
    });
  }

  write(relPath: string, content: string): string {
    const file = path.join(this.root, relPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  }

  path(relPath: string): string {
    return path.join(this.root, relPath);
  }

  /** Commits everything staged or modified, as `author`, one hour after the previous commit. */
  commit(message: string, author: Author = ALICE, files: string[] = ['-A']): string {
    this.clock += 3600;
    const date = `${this.clock} +0000`;
    this.git('add', ...files);
    execFileSync('git', ['commit', '-q', '--allow-empty', '-m', message], {
      cwd: this.root,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: '1',
        HOME: this.root,
        XDG_CONFIG_HOME: this.root,
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: author.name,
        GIT_COMMITTER_EMAIL: author.email,
        GIT_COMMITTER_DATE: date,
      },
    });
    return this.git('rev-parse', 'HEAD').trim();
  }

  /** Time of the most recent commit, in milliseconds. */
  get lastCommitTime(): number {
    return this.clock * 1000;
  }

  dispose(): void {
    fs.rmSync(this.root, { recursive: true, force: true });
  }
}
