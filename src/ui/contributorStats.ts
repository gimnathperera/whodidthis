import type { BlameCommit, BlameLine } from '../git/blameParser';

export interface ContributorCommit {
  commit: BlameCommit;
  /** 1-based final line numbers attributed to this commit within the selection. */
  lines: number[];
  /** First line of this commit in the selection, in the commit's own version of the file. */
  firstOrigLine: number;
  filename: string;
}

export interface Contributor {
  key: string;
  name: string;
  email: string;
  uncommitted: boolean;
  lineCount: number;
  /** 0–100, rounded so the list adds up to 100. */
  percent: number;
  latestTime: number;
  commits: ContributorCommit[];
}

export interface ContributorSummary {
  totalLines: number;
  contributors: Contributor[];
}

/**
 * Groups the most recent change to each selected line by author. This describes
 * who last changed the surviving lines, not ownership or full history.
 */
export function summarizeContributors(
  lines: ReadonlyArray<BlameLine | undefined>,
  commits: ReadonlyMap<string, BlameCommit>,
): ContributorSummary {
  const byKey = new Map<string, Contributor>();
  let total = 0;
  for (const line of lines) {
    if (!line) continue;
    const commit = commits.get(line.sha);
    if (!commit) continue;
    total++;
    const key = commit.uncommitted
      ? '\0uncommitted'
      : commit.authorEmail
        ? `e:${commit.authorEmail.toLowerCase()}`
        : `n:${commit.author}`;
    let contributor = byKey.get(key);
    if (!contributor) {
      contributor = {
        key,
        name: commit.author,
        email: commit.authorEmail,
        uncommitted: commit.uncommitted,
        lineCount: 0,
        percent: 0,
        latestTime: 0,
        commits: [],
      };
      byKey.set(key, contributor);
    }
    contributor.lineCount++;
    contributor.latestTime = Math.max(contributor.latestTime, commit.authorTime);
    let entry = contributor.commits.find((c) => c.commit.sha === commit.sha);
    if (!entry) {
      entry = { commit, lines: [], firstOrigLine: line.origLine, filename: line.filename };
      contributor.commits.push(entry);
    }
    entry.lines.push(line.finalLine);
  }

  const contributors = [...byKey.values()].sort(
    (a, b) => b.lineCount - a.lineCount || b.latestTime - a.latestTime || a.name.localeCompare(b.name),
  );
  applyPercentages(contributors, total);
  for (const c of contributors) {
    c.commits.sort((a, b) => b.lines.length - a.lines.length || b.commit.authorTime - a.commit.authorTime);
  }
  return { totalLines: total, contributors };
}

/** Largest-remainder rounding so the percentages sum to exactly 100. */
function applyPercentages(contributors: Contributor[], total: number): void {
  if (total === 0) return;
  const raw = contributors.map((c) => (c.lineCount * 100) / total);
  const floors = raw.map(Math.floor);
  let remaining = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((value, index) => ({ index, frac: value - Math.floor(value) })).sort((a, b) => b.frac - a.frac);
  for (const { index } of order) {
    if (remaining <= 0) break;
    floors[index] = (floors[index] as number) + 1;
    remaining--;
  }
  contributors.forEach((c, i) => (c.percent = floors[i] as number));
}

/** "12–18, 40, 52–53" */
export function formatLineRanges(lines: readonly number[]): string {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start: number | undefined;
  let prev: number | undefined;
  for (const n of sorted) {
    if (start === undefined || prev === undefined) {
      start = prev = n;
      continue;
    }
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = prev = n;
  }
  if (start !== undefined && prev !== undefined) parts.push(start === prev ? `${start}` : `${start}–${prev}`);
  return parts.join(', ');
}
