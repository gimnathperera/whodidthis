import * as assert from 'node:assert/strict';
import { UNCOMMITTED_SHA, parseBlamePorcelain } from '../../src/git/blameParser';
import { unquoteGitPath } from '../../src/git/quote';

const A = 'c0da3d3b6b17ae2d964dbdfb39aa3661f089b1f8';
const B = '119a73670f4d062c6a37f4b1f75fc7e6f7d1fcd6';

const SAMPLE = [
  `${A} 1 1 2`,
  'author A B',
  'author-mail <a@b.c>',
  'author-time 1797650701',
  'author-tz +0530',
  'committer A B',
  'committer-mail <a@b.c>',
  'committer-time 1797650701',
  'committer-tz +0530',
  'summary first',
  'boundary',
  'filename "f \\303\\274.txt"',
  '\ta',
  `${A} 2 2`,
  'filename "f \\303\\274.txt"',
  '\tb',
  `${B} 3 3 1`,
  'author Bob',
  'author-mail <bob@example.com>',
  'author-time 1797650800',
  'author-tz +0000',
  'committer Carol',
  'committer-mail <carol@example.com>',
  'committer-time 1797650900',
  'committer-tz +0000',
  'summary second: with\ttab and "quotes"',
  `previous ${A} "f \\303\\274.txt"`,
  'filename g.txt',
  '\tc',
  `${UNCOMMITTED_SHA} 4 4 1`,
  'author External file (--contents)',
  'author-mail <external.file>',
  'author-time 1797650999',
  'author-tz +0530',
  'committer External file (--contents)',
  'committer-mail <external.file>',
  'committer-time 1797650999',
  'committer-tz +0530',
  'summary Version of g.txt from standard input',
  `previous ${B} g.txt`,
  'filename g.txt',
  '\tx',
  '',
].join('\n');

describe('parseBlamePorcelain', () => {
  const result = parseBlamePorcelain(SAMPLE);

  it('maps every final line to its commit', () => {
    assert.equal(result.lines.length, 4);
    assert.deepEqual(
      result.lines.map((l) => l?.sha),
      [A, A, B, UNCOMMITTED_SHA],
    );
  });

  it('reuses commit metadata for repeated commits', () => {
    const commit = result.commits.get(A);
    assert.ok(commit);
    assert.equal(commit.author, 'A B');
    assert.equal(commit.authorEmail, 'a@b.c');
    assert.equal(commit.authorTime, 1797650701000);
    assert.equal(commit.boundary, true);
    assert.equal(commit.previous, undefined);
    assert.equal(result.lines[1]?.origLine, 2);
  });

  it('keeps per-line filenames, unquoting non-ASCII paths', () => {
    assert.equal(result.lines[0]?.filename, 'f ü.txt');
    assert.equal(result.lines[2]?.filename, 'g.txt');
  });

  it('parses previous commit and path (renames)', () => {
    const commit = result.commits.get(B);
    assert.deepEqual(commit?.previous, { sha: A, filename: 'f ü.txt' });
    assert.equal(commit?.summary, 'second: with\ttab and "quotes"');
    assert.equal(commit?.committer, 'Carol');
  });

  it('marks uncommitted lines', () => {
    const commit = result.commits.get(UNCOMMITTED_SHA);
    assert.equal(commit?.uncommitted, true);
    assert.equal(result.commits.get(A)?.uncommitted, false);
  });

  it('handles empty output and CRLF content', () => {
    assert.equal(parseBlamePorcelain('').lines.length, 0);
    const crlf = parseBlamePorcelain([`${A} 1 1 1`, 'author X', 'summary s', 'filename a.txt', '\tline\r', ''].join('\n'));
    assert.equal(crlf.lines[0]?.sha, A);
  });

  it('supports range output with sparse lines', () => {
    const ranged = parseBlamePorcelain([`${A} 10 501 1`, 'author X', 'summary s', 'filename a.txt', '\tline', ''].join('\n'));
    assert.equal(ranged.lines[500]?.finalLine, 501);
    assert.equal(ranged.lines[0], undefined);
  });
});

describe('parseBlamePorcelain with text', () => {
  it('does not keep line text by default', () => {
    assert.equal(parseBlamePorcelain(SAMPLE).lines[0]?.text, undefined);
  });

  it('keeps each line\'s text, including tabs, Unicode and CRLF endings', () => {
    const output = [`${A} 7 3 1`, 'author A', 'summary s', 'filename f.txt', '\t\tconst ü = "x";\r', ''].join('\n');
    const result = parseBlamePorcelain(output, { withText: true });
    assert.equal(result.lines[2]?.text, '\tconst ü = "x";');
    assert.equal(result.lines[2]?.origLine, 7);
    assert.deepEqual(
      parseBlamePorcelain(SAMPLE, { withText: true }).lines.map((l) => l?.text),
      ['a', 'b', 'c', 'x'],
    );
  });
});

describe('unquoteGitPath', () => {
  it('returns unquoted values unchanged', () => {
    assert.equal(unquoteGitPath('src/a b.ts'), 'src/a b.ts');
  });
  it('decodes escapes and UTF-8 octal bytes', () => {
    assert.equal(unquoteGitPath('"tab\\there"'), 'tab\there');
    assert.equal(unquoteGitPath('"quote\\"d"'), 'quote"d');
    assert.equal(unquoteGitPath('"\\346\\227\\245\\346\\234\\254.md"'), '日本.md');
  });
});
