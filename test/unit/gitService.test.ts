import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { GitRunner } from '../../src/git/gitRunner';
import { GitService, lineBlame } from '../../src/git/gitService';
import { ALICE, BOB, CAROL, TempRepo } from '../helpers/tempRepo';

describe('GitService (real repositories)', function () {
  this.timeout(20000);
  let repo: TempRepo;
  let service: GitService;

  beforeEach(() => {
    repo = new TempRepo();
    service = new GitService(new GitRunner());
  });
  afterEach(() => repo.dispose());

  const blame = (relPath: string, version: number | string = 1, extra: Partial<Parameters<GitService['blame']>[0]> = {}) =>
    service.blame({ root: repo.root, relPath, version, ignoreWhitespace: false, ...extra });

  it('locates the repository root and relative path, including spaces and Unicode', async () => {
    repo.write('dir with space/ü file.ts', 'x\n');
    const info = await service.locate(repo.path('dir with space/ü file.ts'));
    assert.equal(info?.root, repo.root);
    assert.equal(info?.relPath, 'dir with space/ü file.ts');
  });

  it('returns undefined outside a repository', async () => {
    assert.equal(await service.locate('/'), undefined);
  });

  it('attributes lines to multiple authors', async () => {
    repo.write('a.ts', 'one\ntwo\nthree\n');
    const first = repo.commit('Add a', ALICE);
    repo.write('a.ts', 'one\nTWO\nthree\n');
    const second = repo.commit('Change two', BOB);
    const outcome = await blame('a.ts');
    assert.equal(outcome.kind, 'ok');
    assert.equal(lineBlame(outcome, 0, 'a.ts')?.commit.sha, first);
    const two = lineBlame(outcome, 1, 'a.ts');
    assert.equal(two?.commit.sha, second);
    assert.equal(two?.commit.author, BOB.name);
    assert.equal(two?.commit.authorEmail, BOB.email);
    assert.equal(two?.commit.summary, 'Change two');
    assert.equal(two?.commit.previous?.sha, first);
    assert.equal(two?.commit.authorTime, repo.lastCommitTime);
  });

  it('attributes unsaved edits as uncommitted with --contents', async () => {
    repo.write('a.ts', 'one\ntwo\n');
    repo.commit('Add a');
    const outcome = await blame('a.ts', 2, { contents: 'one\nchanged\nnew line\n' });
    assert.equal(lineBlame(outcome, 0, 'a.ts')?.commit.uncommitted, false);
    assert.equal(lineBlame(outcome, 1, 'a.ts')?.commit.uncommitted, true);
    assert.equal(lineBlame(outcome, 2, 'a.ts')?.commit.uncommitted, true);
  });

  it('attributes modified and staged lines on disk as uncommitted', async () => {
    repo.write('a.ts', 'one\ntwo\n');
    repo.commit('Add a');
    repo.write('a.ts', 'one\nstaged\n');
    repo.git('add', 'a.ts');
    const outcome = await blame('a.ts');
    assert.equal(lineBlame(outcome, 1, 'a.ts')?.commit.uncommitted, true);
  });

  it('treats untracked files and repositories without commits as uncommitted', async () => {
    repo.write('new.ts', 'hello\n');
    assert.equal((await blame('new.ts')).kind, 'untracked');
    const line = lineBlame(await blame('new.ts'), 0, 'new.ts');
    assert.equal(line?.commit.uncommitted, true);
  });

  it('treats a newly added (staged, never committed) file as uncommitted', async () => {
    repo.write('a.ts', 'a\n');
    repo.commit('first');
    repo.write('added.ts', 'x\n');
    repo.git('add', 'added.ts');
    const outcome = await blame('added.ts');
    assert.equal(lineBlame(outcome, 0, 'added.ts')?.commit.uncommitted, true);
  });

  it('reports ignored files', async () => {
    repo.write('.gitignore', 'dist/\n');
    repo.commit('ignore');
    repo.write('dist/out.js', 'x\n');
    assert.equal((await blame('dist/out.js')).kind, 'ignored');
  });

  it('blames only a line range', async () => {
    repo.write('a.ts', Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n') + '\n');
    repo.commit('Add a');
    const outcome = await blame('a.ts', 1, { range: [4, 6] });
    assert.equal(outcome.kind, 'ok');
    if (outcome.kind !== 'ok') return;
    assert.equal(outcome.result.lines.filter(Boolean).length, 3);
    assert.ok(lineBlame(outcome, 4, 'a.ts'));
    assert.equal(lineBlame(outcome, 0, 'a.ts'), undefined);
  });

  it('ignores whitespace-only changes when asked', async () => {
    repo.write('a.ts', 'if (x) {\nreturn 1;\n}\n');
    const first = repo.commit('Add', ALICE);
    repo.write('a.ts', 'if (x) {\n    return 1;\n}\n');
    const reindent = repo.commit('Reindent', BOB);
    assert.equal(lineBlame(await blame('a.ts'), 1, 'a.ts')?.commit.sha, reindent);
    assert.equal(lineBlame(await blame('a.ts', 1, { ignoreWhitespace: true }), 1, 'a.ts')?.commit.sha, first);
  });

  it('handles CRLF line endings', async () => {
    repo.write('crlf.txt', 'a\r\nb\r\n');
    const sha = repo.commit('CRLF');
    const outcome = await blame('crlf.txt');
    assert.equal(lineBlame(outcome, 1, 'crlf.txt')?.commit.sha, sha);
  });

  it('caches blame and does not run Git again for identical requests', async () => {
    repo.write('a.ts', 'x\n');
    repo.commit('Add');
    await blame('a.ts');
    const before = service.stats.processes;
    await Promise.all([blame('a.ts'), blame('a.ts'), blame('a.ts')]);
    assert.equal(service.stats.processes, before);
    assert.ok(service.peekBlame({ root: repo.root, relPath: 'a.ts', version: 1, ignoreWhitespace: false }));
  });

  it('drops cached blame when HEAD changes (commit, branch switch)', async () => {
    repo.write('a.ts', 'x\n');
    repo.commit('Add');
    service.updateHead(repo.root, await service.readHead(repo.root));
    await blame('a.ts');
    repo.git('checkout', '-q', '-b', 'feature');
    repo.write('a.ts', 'y\n');
    const featureSha = repo.commit('Feature change', CAROL);
    assert.equal(service.updateHead(repo.root, await service.readHead(repo.root)), true);
    assert.equal(service.peekBlame({ root: repo.root, relPath: 'a.ts', version: 1, ignoreWhitespace: false }), undefined);
    assert.equal(lineBlame(await blame('a.ts'), 0, 'a.ts')?.commit.sha, featureSha);
    repo.git('checkout', '-q', 'main');
    assert.equal(service.updateHead(repo.root, await service.readHead(repo.root)), true);
  });

  it('follows renames in blame and history, with paging', async () => {
    repo.write('old.ts', 'a\nb\nc\nd\n');
    const add = repo.commit('Add old', ALICE);
    repo.git('mv', 'old.ts', 'new.ts');
    const rename = repo.commit('Rename', BOB);
    repo.write('new.ts', 'a\nb\nc\nD\n');
    const edit = repo.commit('Edit', CAROL);

    const outcome = await blame('new.ts');
    const first = lineBlame(outcome, 0, 'new.ts');
    assert.equal(first?.commit.sha, add);
    assert.equal(first?.line.filename, 'old.ts');

    const page1 = await service.fileHistory(repo.root, 'new.ts', 0, 2);
    assert.deepEqual(page1.entries.map((e) => e.sha), [edit, rename]);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.entries[1]?.status, 'R');
    assert.equal(page1.entries[1]?.previousPath, 'old.ts');
    const page2 = await service.fileHistory(repo.root, 'new.ts', 2, 2);
    assert.deepEqual(page2.entries.map((e) => e.sha), [add]);
    assert.equal(page2.entries[0]?.path, 'old.ts');
    assert.equal(page2.hasMore, false);
  });

  it('returns empty history for untracked files', async () => {
    repo.write('a.ts', 'x\n');
    repo.commit('Add');
    repo.write('u.ts', 'x\n');
    const page = await service.fileHistory(repo.root, 'u.ts', 0, 50);
    assert.equal(page.entries.length, 0);
  });

  it('reads file contents at a revision, and undefined when missing', async () => {
    repo.write('a.ts', 'v1\n');
    const first = repo.commit('v1');
    repo.write('a.ts', 'v2\n');
    repo.commit('v2');
    assert.equal(await service.readFileAt(repo.root, first, 'a.ts'), 'v1\n');
    assert.equal(await service.readFileAt(repo.root, 'HEAD', 'a.ts'), 'v2\n');
    assert.equal(await service.readFileAt(repo.root, `${first}^`, 'a.ts'), undefined);
    assert.equal(await service.readFileAt(repo.root, first, 'missing.ts'), undefined);
  });

  it('refuses refs that Git could read as options', async () => {
    repo.write('a.ts', 'x\n');
    repo.commit('v1');
    assert.equal(await service.readFileAt(repo.root, '--output=/tmp/x', 'a.ts'), undefined);
    assert.equal(await service.readFileAt(repo.root, 'HEAD', 'a.ts'), 'x\n');
    assert.equal(await service.readFileAt('relative/root', 'HEAD', 'a.ts'), undefined);
    assert.equal(await service.commitDetails(repo.root, '--all'), undefined);
  });

  it('loads full commit details', async () => {
    repo.write('a.ts', 'x\n');
    const sha = repo.commit('Fix discount calculation\n\nCorrected the calculation logic.\n- item');
    const details = await service.commitDetails(repo.root, sha);
    assert.equal(details?.subject, 'Fix discount calculation');
    assert.equal(details?.body, 'Corrected the calculation logic.\n- item');
  });

  it('reads the repository identity', async () => {
    assert.deepEqual(await service.identity(repo.root), { name: ALICE.name, email: ALICE.email });
  });

  it('finds a supported remote without contacting it', async () => {
    assert.equal(await service.remote(repo.root), undefined);
    repo.git('remote', 'add', 'origin', 'https://token@github.com/team/repo.git');
    service.invalidateRepository(repo.root);
    const remote = await service.remote(repo.root);
    assert.equal(remote?.name, 'origin');
    assert.equal(remote?.remote.provider, 'GitHub');
  });

  it('handles merge commits', async () => {
    repo.write('a.ts', 'base\n');
    repo.commit('base');
    repo.git('checkout', '-q', '-b', 'side');
    repo.write('b.ts', 'side\n');
    repo.commit('side', BOB);
    repo.git('checkout', '-q', 'main');
    repo.write('c.ts', 'main\n');
    repo.commit('main', CAROL);
    repo.git('merge', '-q', '--no-ff', '-m', 'Merge side', 'side');
    const head = await service.readHead(repo.root);
    const details = await service.commitDetails(repo.root, head);
    assert.equal(details?.parents.length, 2);
    const outcome = await blame('b.ts');
    assert.equal(lineBlame(outcome, 0, 'b.ts')?.commit.author, BOB.name);
  });

  it('works in a git worktree', async () => {
    repo.write('a.ts', 'x\n');
    repo.commit('Add');
    const wt = repo.path('../' + path.basename(repo.root) + '-wt');
    repo.git('worktree', 'add', '-q', wt, '-b', 'wt-branch');
    try {
      const info = await service.locate(`${wt}/a.ts`);
      assert.ok(info);
      assert.equal(info.relPath, 'a.ts');
      const outcome = await service.blame({ root: info.root, relPath: 'a.ts', version: 1, ignoreWhitespace: false });
      assert.equal(lineBlame(outcome, 0, 'a.ts')?.commit.summary, 'Add');
    } finally {
      repo.git('worktree', 'remove', '--force', wt);
    }
  });

  it('works in a submodule', async () => {
    const sub = new TempRepo('whodidthis-sub-');
    try {
      sub.write('lib.ts', 'export const x = 1;\n');
      sub.commit('Sub commit', BOB);
      repo.write('a.ts', 'x\n');
      repo.commit('Parent');
      repo.git('-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub.root, 'vendor/sub');
      repo.commit('Add submodule');
      const info = await service.locate(repo.path('vendor/sub/lib.ts'));
      assert.ok(info);
      assert.notEqual(info.root, repo.root);
      assert.equal(info.relPath, 'lib.ts');
      const outcome = await service.blame({ root: info.root, relPath: 'lib.ts', version: 1, ignoreWhitespace: false });
      assert.equal(lineBlame(outcome, 0, 'lib.ts')?.commit.author, BOB.name);
    } finally {
      sub.dispose();
    }
  });

  it('works with a detached HEAD and no upstream', async () => {
    repo.write('a.ts', 'one\n');
    const first = repo.commit('one');
    repo.write('a.ts', 'two\n');
    repo.commit('two');
    repo.git('checkout', '-q', '--detach', first);
    const outcome = await blame('a.ts');
    assert.equal(lineBlame(outcome, 0, 'a.ts')?.commit.sha, first);
    repo.git('remote', 'add', 'origin', 'git@github.com:team/repo.git');
    assert.equal((await service.remote(repo.root))?.name, 'origin');
  });

  it('attributes conflict markers during a merge conflict as uncommitted', async () => {
    repo.write('a.ts', 'base\n');
    repo.commit('base');
    repo.git('checkout', '-q', '-b', 'other');
    repo.write('a.ts', 'theirs\n');
    repo.commit('theirs', BOB);
    repo.git('checkout', '-q', 'main');
    repo.write('a.ts', 'ours\n');
    repo.commit('ours', CAROL);
    try {
      repo.git('merge', '-q', 'other');
    } catch {
      // Expected conflict.
    }
    const outcome = await blame('a.ts');
    assert.equal(outcome.kind, 'ok');
    assert.equal(lineBlame(outcome, 0, 'a.ts')?.commit.uncommitted, true);
  });

  describe('line history', () => {
    const current = async (relPath: string, line: number) => {
      const found = lineBlame(await blame(relPath), line, relPath);
      assert.ok(found, `blame for line ${line + 1}`);
      return found;
    };

    it('steps back to the earlier version of a line, following moved lines', async () => {
      repo.write('a.ts', 'one\ntwo\nthree\nfour\nfive\nsix\n');
      const alice = repo.commit('Add a', ALICE);
      repo.write('a.ts', 'x1\nx2\nx3\none\ntwo\nthree\nfour\nFIVE\nsix\n');
      const bob = repo.commit('Shout five', BOB);

      const latest = await current('a.ts', 7);
      assert.equal(latest.commit.sha, bob);
      const step = await service.lineStepBefore(repo.root, latest, false);
      assert.equal(step.kind, 'step');
      if (step.kind !== 'step') return;
      assert.equal(step.commit.sha, alice);
      assert.equal(step.commit.author, ALICE.name);
      assert.equal(step.line.origLine, 5);
      assert.equal(step.line.text, 'five');

      assert.deepEqual(await service.lineStepBefore(repo.root, step, false), { kind: 'end', reason: 'first' });
    });

    it('ends with "added" for a line that a later commit added', async () => {
      repo.write('a.ts', 'one\n');
      repo.commit('Add a', ALICE);
      repo.write('a.ts', 'zero\none\n');
      repo.commit('Add zero', BOB);
      const latest = await current('a.ts', 0);
      assert.deepEqual(await service.lineStepBefore(repo.root, latest, false), { kind: 'end', reason: 'added' });
    });

    it('follows a rename', async () => {
      // Enough unchanged lines for Git to detect the rename.
      const body = Array.from({ length: 20 }, (_, i) => `const line${i} = ${i};`);
      repo.write('old name.ts', ['change me', ...body].join('\n') + '\n');
      const alice = repo.commit('Add file', ALICE);
      repo.git('mv', 'old name.ts', 'new name.ts');
      repo.write('new name.ts', ['changed', ...body].join('\n') + '\n');
      repo.commit('Rename and change', BOB);
      const latest = await current('new name.ts', 0);
      assert.equal(latest.commit.previous?.filename, 'old name.ts');
      const step = await service.lineStepBefore(repo.root, latest, false);
      assert.equal(step.kind, 'step');
      if (step.kind !== 'step') return;
      assert.equal(step.commit.sha, alice);
      assert.equal(step.line.filename, 'old name.ts');
      assert.equal(step.line.text, 'change me');
    });

    it('can skip whitespace-only changes', async () => {
      repo.write('a.ts', 'value\n');
      const alice = repo.commit('Add', ALICE);
      repo.write('a.ts', '  value\n');
      const bob = repo.commit('Indent', BOB);
      repo.write('a.ts', '  VALUE\n');
      repo.commit('Shout', CAROL);
      const latest = await current('a.ts', 0);
      const plain = await service.lineStepBefore(repo.root, latest, false);
      const ignoring = await service.lineStepBefore(repo.root, latest, true);
      assert.equal(plain.kind === 'step' && plain.commit.sha, bob);
      assert.equal(ignoring.kind === 'step' && ignoring.commit.sha, alice);
    });

    it('continues from HEAD for a line with uncommitted edits', async () => {
      repo.write('a.ts', 'one\ntwo\nthree\n');
      const alice = repo.commit('Add a', ALICE);
      repo.write('a.ts', 'new\none\nTWO\nthree\n');
      const step = await service.lineStepFromWorkingTree(repo.root, 'a.ts', 3, false);
      assert.equal(step.kind, 'step');
      if (step.kind !== 'step') return;
      assert.equal(step.commit.sha, alice);
      assert.equal(step.line.text, 'two');
      assert.deepEqual(await service.lineStepFromWorkingTree(repo.root, 'a.ts', 1, false), { kind: 'end', reason: 'newUncommitted' });
    });

    it('reports new lines in untracked files and repositories without commits', async () => {
      repo.write('a.ts', 'one\n');
      assert.deepEqual(await service.lineStepFromWorkingTree(repo.root, 'a.ts', 1, false), { kind: 'end', reason: 'newUncommitted' });
      repo.commit('Add a', ALICE);
      repo.write('b.ts', 'untracked\n');
      assert.deepEqual(await service.lineStepFromWorkingTree(repo.root, 'b.ts', 1, false), { kind: 'end', reason: 'newUncommitted' });
    });
  });
});
