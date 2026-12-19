import * as assert from 'node:assert/strict';
import { formatAnnotation, formatRelative, isCurrentUser, noIcons, truncate } from '../../src/ui/format';

const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('formatRelative', () => {
  const cases: Array<[number, string]> = [
    [0, 'just now'],
    [30_000, 'just now'],
    [5 * MIN, '5 minutes ago'],
    [1 * MIN, '1 minute ago'],
    [2 * HOUR, '2 hours ago'],
    [1 * DAY, 'yesterday'],
    [3 * DAY, '3 days ago'],
    [14 * DAY, '2 weeks ago'],
    [65 * DAY, '2 months ago'],
    [800 * DAY, '2 years ago'],
  ];
  for (const [ago, expected] of cases) {
    it(`${expected}`, () => assert.equal(formatRelative(NOW - ago, NOW), expected));
  }
  it('handles future timestamps (clock skew)', () => {
    assert.equal(formatRelative(NOW + 3 * HOUR, NOW), 'in 3 hours');
  });
});

describe('truncate', () => {
  it('leaves short text alone', () => assert.equal(truncate('Fix login', 50), 'Fix login'));
  it('cuts at a word boundary and adds an ellipsis', () => {
    assert.equal(truncate('Fix the discount calculation for premium users', 30), 'Fix the discount calculation…');
  });
  it('cuts long words when no good boundary exists', () => {
    assert.equal(truncate('Supercalifragilisticexpialidocious', 10), 'Supercali…');
  });
  it('never splits surrogate pairs', () => {
    const result = truncate('🎉🎉🎉🎉🎉🎉', 4);
    assert.equal(Array.from(result).length, 4);
    assert.equal(result, '🎉🎉🎉…');
  });
  it('collapses whitespace and strips trailing punctuation', () => {
    assert.equal(truncate('Update   the\tAPI, handling errors everywhere', 18), 'Update the API…');
  });
});

describe('formatAnnotation', () => {
  const parts = {
    author: 'John Smith',
    time: NOW - 3 * DAY,
    sha: 'a82fc12aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    summary: 'Fix login validation',
    uncommitted: false,
  };
  const options = { dateFormat: 'relative' as const, maxMessageLength: 50, now: NOW };

  it('minimal', () => assert.equal(formatAnnotation(parts, { ...options, mode: 'minimal' }), 'John Smith · 3 days ago'));
  it('standard', () =>
    assert.equal(formatAnnotation(parts, { ...options, mode: 'standard' }), 'John Smith · 3 days ago · Fix login validation'));
  it('detailed', () =>
    assert.equal(
      formatAnnotation(parts, { ...options, mode: 'detailed' }),
      'John Smith · 3 days ago · a82fc12 · Fix login validation',
    ));
  it('uncommitted', () => {
    assert.equal(formatAnnotation({ ...parts, author: 'You', uncommitted: true }, { ...options, mode: 'standard' }), 'You · Uncommitted changes');
    assert.equal(formatAnnotation({ ...parts, author: '', uncommitted: true }, { ...options, mode: 'standard' }), 'Uncommitted changes');
  });
  it('absolute dates', () => {
    const text = formatAnnotation(parts, { ...options, mode: 'minimal', dateFormat: 'absolute' });
    assert.match(text, /^John Smith · .*2026/);
  });
  it('omits an empty message', () => {
    assert.equal(formatAnnotation({ ...parts, summary: '  ' }, { ...options, mode: 'standard' }), 'John Smith · 3 days ago');
  });
});

describe('isCurrentUser', () => {
  it('matches email case-insensitively', () => {
    assert.equal(isCurrentUser('Someone', 'Alice@Example.com', { name: 'Alice', email: 'alice@example.com' }), true);
  });
  it('does not match on name when an email is configured', () => {
    assert.equal(isCurrentUser('Alice', 'other@example.com', { name: 'Alice', email: 'alice@example.com' }), false);
  });
  it('falls back to exact name only when no email is configured', () => {
    assert.equal(isCurrentUser('Alice', 'x@y.z', { name: 'Alice' }), true);
    assert.equal(isCurrentUser('alice', 'x@y.z', { name: 'Alice' }), false);
  });
  it('is false when identity is unknown', () => {
    assert.equal(isCurrentUser('Alice', 'a@b.c', undefined), false);
    assert.equal(isCurrentUser('Alice', 'a@b.c', {}), false);
  });
});

describe('noIcons', () => {
  it('neutralises theme icon syntax', () => {
    assert.notEqual(noIcons('$(alert) hi'), '$(alert) hi');
    assert.equal(noIcons('$(alert) hi').includes('$('), false);
  });
});
