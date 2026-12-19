import * as assert from 'node:assert/strict';
import { commandLink, escapeMarkdown, escapeMultiline, limitLines } from '../../src/ui/markdownSafe';
import { formatLineRanges, summarizeContributors } from '../../src/ui/contributorStats';
import { BlameCommit, BlameLine, UNCOMMITTED_SHA } from '../../src/git/blameParser';

describe('escapeMarkdown', () => {
  const hostile = [
    '[click](command:workbench.action.terminal.sendSequence?%5B%22rm%22%5D)',
    '![img](https://evil.example/track.png)',
    '<img src=x onerror=alert(1)>',
    '$(alert) fake icon',
    'https://evil.example/autolink',
    'www.evil.example',
    'someone@evil.example',
    '**bold** _em_ `code` # heading',
    '&lt; entity',
  ];
  for (const text of hostile) {
    it(`neutralises ${JSON.stringify(text).slice(0, 40)}`, () => {
      const escaped = escapeMarkdown(text);
      assert.equal(/(?<!\\)[[\]()<>`*_$!#:.&]/.test(escaped), false, escaped);
    });
  }

  it('keeps line breaks and indentation in bodies without code blocks', () => {
    const out = escapeMultiline('first\n    indented\n- bullet');
    assert.equal(out.split('  \n').length, 3);
    assert.ok(out.includes('\u00a0\u00a0\u00a0\u00a0indented'));
    assert.ok(out.includes('\\- bullet'));
  });

  it('limits long bodies', () => {
    const body = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n');
    const limited = limitLines(body, 12).split('\n');
    assert.equal(limited.length, 13);
    assert.equal(limited[12], '…');
  });

  it('builds command links with encoded arguments', () => {
    const link = commandLink('$(copy) Copy', 'whodidthis.copyCommitHash', { uri: 'file:///a b.ts', line: 3 }, 'Copy "it"');
    assert.match(link, /^\[\$\(copy\) Copy\]\(command:whodidthis\.copyCommitHash\?%5B%7B/);
    assert.ok(!link.includes(' b.ts'));
    assert.ok(link.endsWith(' "Copy it")'));
  });
});

function commit(sha: string, author: string, email: string, time: number): BlameCommit {
  return {
    sha,
    author,
    authorEmail: email,
    authorTime: time,
    authorTz: '+0000',
    committer: author,
    committerEmail: email,
    committerTime: time,
    summary: `change by ${author}`,
    boundary: false,
    uncommitted: sha === UNCOMMITTED_SHA,
  };
}

describe('summarizeContributors', () => {
  const c1 = commit('1'.repeat(40), 'Gimnath Perera', 'g@example.com', 3);
  const c2 = commit('2'.repeat(40), 'John Smith', 'john@example.com', 2);
  const c3 = commit('3'.repeat(40), 'Jane Doe', 'jane@example.com', 1);
  const c4 = commit('4'.repeat(40), 'G. Perera', 'G@Example.com', 5);
  const commits = new Map([c1, c2, c3, c4].map((c) => [c.sha, c]));
  const line = (sha: string, n: number): BlameLine => ({ sha, origLine: n, finalLine: n, filename: 'a.ts' });
  const lines: BlameLine[] = [];
  for (let i = 1; i <= 48; i++) {
    const sha = i <= 20 ? c1.sha : i <= 24 ? c4.sha : i <= 40 ? c2.sha : c3.sha;
    lines.push(line(sha, i));
  }

  const summary = summarizeContributors(lines, commits);

  it('counts lines per author (grouped by email, case-insensitive)', () => {
    assert.equal(summary.totalLines, 48);
    assert.deepEqual(
      summary.contributors.map((c) => [c.name, c.lineCount, c.percent, c.commits.length]),
      [
        ['Gimnath Perera', 24, 50, 2],
        ['John Smith', 16, 33, 1],
        ['Jane Doe', 8, 17, 1],
      ],
    );
  });

  it('percentages always add up to 100', () => {
    const three = summarizeContributors([line(c1.sha, 1), line(c2.sha, 2), line(c3.sha, 3)], commits);
    assert.equal(three.contributors.reduce((a, c) => a + c.percent, 0), 100);
  });

  it('groups uncommitted lines separately', () => {
    const uncommitted = commit(UNCOMMITTED_SHA, 'External file (--contents)', 'external.file', 9);
    const s = summarizeContributors(
      [line(c1.sha, 1), line(UNCOMMITTED_SHA, 2)],
      new Map([...commits, [UNCOMMITTED_SHA, uncommitted]]),
    );
    assert.equal(s.contributors.find((c) => c.uncommitted)?.lineCount, 1);
  });

  it('handles empty input', () => {
    assert.deepEqual(summarizeContributors([], commits), { totalLines: 0, contributors: [] });
  });

  it('formats line ranges', () => {
    assert.equal(formatLineRanges([12, 13, 14, 40, 52, 53, 13]), '12–14, 40, 52–53');
    assert.equal(formatLineRanges([]), '');
  });
});
