export const LOG_FORMAT = '%x1e%H%x00%P%x00%an%x00%ae%x00%at%x00%s';

export interface LogEntry {
  sha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  /** Milliseconds since epoch. */
  authorTime: number;
  subject: string;
  /** Name-status letter (A, M, D, R, C, T…) or '' when not shown (e.g. merges). */
  status: string;
  /** Path of the file in this commit. */
  path: string;
  /** Path of the file in the parent commit, when known. */
  previousPath?: string;
}

/**
 * Parses `git log -z --format=LOG_FORMAT --name-status` for a single file.
 * `currentPath` is the path the file has in the newest commit of this page;
 * it is followed backwards through renames. Returns the entries and the path
 * to use for the next (older) page.
 */
export function parseFileLog(output: string, currentPath: string): { entries: LogEntry[]; nextPath: string } {
  const entries: LogEntry[] = [];
  let path = currentPath;
  for (const record of output.split('\x1e')) {
    if (!record.trim()) continue;
    const fields = record.split('\0');
    const [sha, parents, author, authorEmail, time, subject, ...rest] = fields;
    if (!sha || !/^[0-9a-f]{40,64}$/.test(sha)) continue;

    const tokens = rest.map((t) => t.replace(/^\n+/, '')).filter((t) => t.length > 0);
    let status = '';
    let entryPath = path;
    let previousPath: string | undefined;
    if (tokens.length > 0) {
      const code = tokens[0] as string;
      status = code.charAt(0);
      if ((status === 'R' || status === 'C') && tokens.length >= 3) {
        previousPath = tokens[1] as string;
        entryPath = tokens[2] as string;
      } else if (tokens.length >= 2) {
        entryPath = tokens[1] as string;
        previousPath = status === 'A' ? undefined : entryPath;
      }
    } else {
      previousPath = path;
    }

    entries.push({
      sha,
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      author: author ?? '',
      authorEmail: authorEmail ?? '',
      authorTime: Number(time ?? 0) * 1000,
      subject: subject ?? '',
      status,
      path: entryPath,
      ...(previousPath !== undefined ? { previousPath } : {}),
    });
    if (status === 'R' && previousPath) {
      path = previousPath;
    } else {
      path = entryPath;
    }
  }
  return { entries, nextPath: path };
}

export const COMMIT_FORMAT = '%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%ce%x00%ct%x00%B';

export interface CommitDetails {
  sha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  authorTime: number;
  committer: string;
  committerEmail: string;
  committerTime: number;
  subject: string;
  body: string;
}

/** Parses `git show -s --format=COMMIT_FORMAT <sha>`. */
export function parseCommitDetails(output: string): CommitDetails | undefined {
  const fields = output.split('\0');
  if (fields.length < 9) return undefined;
  const [sha, parents, author, authorEmail, at, committer, committerEmail, ct] = fields;
  const message = fields.slice(8).join('\0').replace(/\s+$/, '');
  if (!sha || !/^[0-9a-f]{40,64}$/.test(sha.trim())) return undefined;
  const lines = message.split(/\r?\n/);
  // The subject is the first paragraph, joined like `git log --format=%s` does.
  let i = 0;
  const subjectLines: string[] = [];
  while (i < lines.length && (lines[i] as string).trim() !== '') {
    subjectLines.push((lines[i] as string).trim());
    i++;
  }
  const body = lines.slice(i).join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
  return {
    sha: sha.trim(),
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    author: author ?? '',
    authorEmail: authorEmail ?? '',
    authorTime: Number(at ?? 0) * 1000,
    committer: committer ?? '',
    committerEmail: committerEmail ?? '',
    committerTime: Number(ct ?? 0) * 1000,
    subject: subjectLines.join(' '),
    body,
  };
}
