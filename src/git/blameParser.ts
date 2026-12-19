import { unquoteGitPath } from './quote';

export const UNCOMMITTED_SHA = '0000000000000000000000000000000000000000';

export interface BlameCommit {
  sha: string;
  author: string;
  authorEmail: string;
  /** Milliseconds since epoch. */
  authorTime: number;
  authorTz: string;
  committer: string;
  committerEmail: string;
  committerTime: number;
  summary: string;
  /** The parent commit and path the line came from, when Git knows it. */
  previous?: { sha: string; filename: string };
  /** Root commit, or the edge of a shallow clone. */
  boundary: boolean;
  uncommitted: boolean;
}

export interface BlameLine {
  sha: string;
  /** 1-based line number in the commit's version of the file. */
  origLine: number;
  /** 1-based line number in the blamed (current) version. */
  finalLine: number;
  /** Path of the file in that commit (differs after renames). */
  filename: string;
  /** The line's text, only when parsed with `withText`. */
  text?: string;
}

export interface BlameResult {
  /** Indexed by 0-based final line. Sparse when only a range was blamed. */
  lines: Array<BlameLine | undefined>;
  commits: Map<string, BlameCommit>;
}

function stripAngles(value: string): string {
  return value.startsWith('<') && value.endsWith('>') ? value.slice(1, -1) : value;
}

function emptyCommit(sha: string): BlameCommit {
  return {
    sha,
    author: '',
    authorEmail: '',
    authorTime: 0,
    authorTz: '',
    committer: '',
    committerEmail: '',
    committerTime: 0,
    summary: '',
    boundary: false,
    uncommitted: sha === UNCOMMITTED_SHA,
  };
}

const HEADER = /^([0-9a-f]{40}|[0-9a-f]{64}) (\d+) (\d+)(?: (\d+))?$/;

export interface ParseOptions {
  /** Keep each line's text. Off by default to keep whole-file results small. */
  withText?: boolean;
}

/** Parses `git blame --porcelain` output. */
export function parseBlamePorcelain(output: string, options: ParseOptions = {}): BlameResult {
  const result: BlameResult = { lines: [], commits: new Map() };
  const rows = output.split('\n');
  let current: BlameCommit | undefined;
  let origLine = 0;
  let finalLine = 0;
  let filename = '';
  // Git prints "filename" only when it changes for a commit; carry it forward.
  const lastFilename = new Map<string, string>();

  for (const row of rows) {
    if (row.startsWith('\t')) {
      // Content line: ends one entry.
      if (current) {
        const name = filename || lastFilename.get(current.sha) || '';
        const line: BlameLine = { sha: current.sha, origLine, finalLine, filename: name };
        if (options.withText) line.text = row.slice(1).replace(/\r$/, '');
        result.lines[finalLine - 1] = line;
      }
      continue;
    }
    const header = HEADER.exec(row);
    if (header) {
      const sha = header[1] as string;
      origLine = Number(header[2]);
      finalLine = Number(header[3]);
      filename = '';
      current = result.commits.get(sha);
      if (!current) {
        current = emptyCommit(sha);
        result.commits.set(sha, current);
      }
      continue;
    }
    if (!current) continue;
    const space = row.indexOf(' ');
    const key = space === -1 ? row : row.slice(0, space);
    const value = space === -1 ? '' : row.slice(space + 1);
    switch (key) {
      case 'author':
        current.author = value;
        break;
      case 'author-mail':
        current.authorEmail = stripAngles(value);
        break;
      case 'author-time':
        current.authorTime = Number(value) * 1000;
        break;
      case 'author-tz':
        current.authorTz = value;
        break;
      case 'committer':
        current.committer = value;
        break;
      case 'committer-mail':
        current.committerEmail = stripAngles(value);
        break;
      case 'committer-time':
        current.committerTime = Number(value) * 1000;
        break;
      case 'summary':
        current.summary = value;
        break;
      case 'boundary':
        current.boundary = true;
        break;
      case 'previous': {
        const sp = value.indexOf(' ');
        if (sp > 0) {
          current.previous = { sha: value.slice(0, sp), filename: unquoteGitPath(value.slice(sp + 1)) };
        }
        break;
      }
      case 'filename':
        filename = unquoteGitPath(value);
        lastFilename.set(current.sha, filename);
        break;
      default:
        break;
    }
  }
  return result;
}
