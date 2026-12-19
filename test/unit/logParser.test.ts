import * as assert from 'node:assert/strict';
import { parseCommitDetails, parseFileLog } from '../../src/git/logParser';

const H1 = '1'.repeat(40);
const H2 = '2'.repeat(40);
const H3 = '3'.repeat(40);

function record(sha: string, parents: string, subject: string, nameStatus: string[]): string {
  return `\x1e${sha}\0${parents}\0Alice\0alice@example.com\x001797650701\0${subject}\0\n${nameStatus.join('\0')}\0`;
}

describe('parseFileLog', () => {
  const output =
    record(H1, H2, 'Edit after rename', ['M', 'new.ts']) +
    record(H2, H3, 'Rename file', ['R095', 'old.ts', 'new.ts']) +
    record(H3, '', 'Add file', ['A', 'old.ts']);

  it('parses entries newest first with paths that follow renames', () => {
    const { entries, nextPath } = parseFileLog(output, 'new.ts');
    assert.equal(entries.length, 3);
    assert.deepEqual(
      entries.map((e) => [e.sha, e.status, e.path, e.previousPath]),
      [
        [H1, 'M', 'new.ts', 'new.ts'],
        [H2, 'R', 'new.ts', 'old.ts'],
        [H3, 'A', 'old.ts', undefined],
      ],
    );
    assert.equal(nextPath, 'old.ts');
  });

  it('parses parents, author and time', () => {
    const [first, , last] = parseFileLog(output, 'new.ts').entries;
    assert.deepEqual(first?.parents, [H2]);
    assert.deepEqual(last?.parents, []);
    assert.equal(first?.author, 'Alice');
    assert.equal(first?.authorTime, 1797650701000);
  });

  it('handles merge commits without name-status', () => {
    const merge = `\x1e${H1}\0${H2} ${H3}\0Alice\0a@b.c\x001\0Merge branch\0\n`;
    const { entries } = parseFileLog(merge, 'a.ts');
    assert.equal(entries[0]?.status, '');
    assert.equal(entries[0]?.path, 'a.ts');
    assert.deepEqual(entries[0]?.parents, [H2, H3]);
  });

  it('returns nothing for empty output', () => {
    assert.deepEqual(parseFileLog('', 'a.ts'), { entries: [], nextPath: 'a.ts' });
  });

  it('keeps paths with spaces and Unicode', () => {
    const { entries } = parseFileLog(record(H1, '', 'Add', ['A', 'dir with space/ü.ts']), 'dir with space/ü.ts');
    assert.equal(entries[0]?.path, 'dir with space/ü.ts');
  });
});

describe('parseCommitDetails', () => {
  it('splits subject and body', () => {
    const out = `${H1}\0${H2}\0Alice\0alice@example.com\x001797650701\0Bob\0bob@example.com\x001797650801\0Fix discount calculation\n\nCorrected the logic.\nSecond line.\n`;
    const d = parseCommitDetails(out);
    assert.equal(d?.subject, 'Fix discount calculation');
    assert.equal(d?.body, 'Corrected the logic.\nSecond line.');
    assert.equal(d?.committer, 'Bob');
    assert.deepEqual(d?.parents, [H2]);
  });

  it('joins a multi-line first paragraph like %s', () => {
    const d = parseCommitDetails(`${H1}\0\0A\0a@b\x001\0C\0c@d\x002\0line one\nline two\n\nbody`);
    assert.equal(d?.subject, 'line one line two');
    assert.equal(d?.body, 'body');
    assert.deepEqual(d?.parents, []);
  });

  it('rejects malformed output', () => {
    assert.equal(parseCommitDetails('garbage'), undefined);
  });
});
