import * as assert from 'node:assert/strict';
import { mapLineToParent, parseZeroContextHunks } from '../../src/git/lineMap';

describe('parseZeroContextHunks', () => {
  it('reads hunk headers, defaulting omitted counts to 1', () => {
    const diff = [
      'diff --git a/f b/f',
      'index 1111111..2222222 100644',
      '--- a/f',
      '+++ b/f',
      '@@ -5 +5 @@ function x() {',
      '-old',
      '+new',
      '@@ -10,0 +11,2 @@',
      '+a',
      '+b',
      '@@ -20,3 +22,0 @@',
      '-c',
      '-d',
      '-e',
      '',
    ].join('\n');
    assert.deepEqual(parseZeroContextHunks(diff), [
      { oldStart: 5, oldCount: 1, newStart: 5, newCount: 1 },
      { oldStart: 10, oldCount: 0, newStart: 11, newCount: 2 },
      { oldStart: 20, oldCount: 3, newStart: 22, newCount: 0 },
    ]);
  });

  it('reads a new-file hunk and ignores lines that only look like headers', () => {
    assert.deepEqual(parseZeroContextHunks('@@ -0,0 +1,3 @@\n+@@ -1 +1 @@ in content\n+x\n+y\n'), [
      { oldStart: 0, oldCount: 0, newStart: 1, newCount: 3 },
    ]);
  });

  it('returns no hunks for an empty diff', () => {
    assert.deepEqual(parseZeroContextHunks(''), []);
  });
});

describe('mapLineToParent', () => {
  // Old: 1..10. New: 3 lines inserted after old 2, old 5 replaced by 2 lines, old 8-9 deleted.
  const hunks = parseZeroContextHunks(['@@ -2,0 +3,3 @@', '@@ -5 +8,2 @@', '@@ -8,2 +11,0 @@'].join('\n'));

  it('keeps lines before the first hunk', () => {
    assert.equal(mapLineToParent(hunks, 1), 1);
    assert.equal(mapLineToParent(hunks, 2), 2);
  });

  it('reports inserted lines as added', () => {
    assert.equal(mapLineToParent(hunks, 3), 'added');
    assert.equal(mapLineToParent(hunks, 5), 'added');
  });

  it('shifts lines between hunks', () => {
    assert.equal(mapLineToParent(hunks, 6), 3);
    assert.equal(mapLineToParent(hunks, 7), 4);
  });

  it('maps lines of a replaced block onto the block they replaced', () => {
    assert.equal(mapLineToParent(hunks, 8), 5);
    assert.equal(mapLineToParent(hunks, 9), 5);
  });

  it('shifts lines after a deletion', () => {
    assert.equal(mapLineToParent(hunks, 10), 6);
    assert.equal(mapLineToParent(hunks, 11), 7);
    assert.equal(mapLineToParent(hunks, 12), 10);
  });

  it('maps every line of a new file as added', () => {
    const created = parseZeroContextHunks('@@ -0,0 +1,3 @@');
    assert.equal(mapLineToParent(created, 1), 'added');
    assert.equal(mapLineToParent(created, 3), 'added');
  });

  it('leaves lines unchanged without hunks', () => {
    assert.equal(mapLineToParent([], 42), 42);
  });
});
