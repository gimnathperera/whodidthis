/** One hunk of a zero-context unified diff (`git diff -U0`). Line numbers are 1-based. */
export interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Reads the hunk headers of a `git diff -U0` output. Counts omitted by Git default to 1. */
export function parseZeroContextHunks(diff: string): Hunk[] {
  const hunks: Hunk[] = [];
  for (const row of diff.split('\n')) {
    const m = HUNK_HEADER.exec(row);
    if (!m) continue;
    hunks.push({
      oldStart: Number(m[1]),
      oldCount: m[2] === undefined ? 1 : Number(m[2]),
      newStart: Number(m[3]),
      newCount: m[4] === undefined ? 1 : Number(m[4]),
    });
  }
  return hunks.sort((a, b) => a.newStart - b.newStart);
}

/**
 * Maps a 1-based line of the new version to the line at the same place in the old
 * version. A line inside a changed block maps to the corresponding (or last) line of
 * the block it replaced. Returns 'added' when the line was inserted and has no
 * earlier version.
 */
export function mapLineToParent(hunks: readonly Hunk[], line: number): number | 'added' {
  let delta = 0;
  for (const h of hunks) {
    if (h.newCount === 0) {
      // Pure deletion after new line `newStart`: only later lines move.
      if (line <= h.newStart) break;
      delta += h.oldCount;
      continue;
    }
    if (line < h.newStart) break;
    if (line < h.newStart + h.newCount) {
      if (h.oldCount === 0) return 'added';
      return h.oldStart + Math.min(line - h.newStart, h.oldCount - 1);
    }
    delta += h.oldCount - h.newCount;
  }
  return line + delta;
}
