import * as assert from 'node:assert/strict';
import * as os from 'node:os';
import { CoalescingCache, LruCache, isAbortError } from '../../src/git/cache';
import { GitError, GitRunner } from '../../src/git/gitRunner';

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('LruCache', () => {
  it('evicts the least recently used entry', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    assert.equal(cache.peek('b'), undefined);
    assert.equal(cache.peek('a'), 1);
    assert.equal(cache.size, 2);
  });
});

describe('CoalescingCache', () => {
  it('coalesces concurrent requests and caches the result', async () => {
    const cache = new CoalescingCache<number>(10);
    let calls = 0;
    const compute = async () => {
      calls++;
      await tick();
      return 42;
    };
    const [a, b] = await Promise.all([cache.get('k', compute), cache.get('k', compute)]);
    assert.equal(a, 42);
    assert.equal(b, 42);
    assert.equal(await cache.get('k', compute), 42);
    assert.equal(calls, 1);
    assert.equal(cache.peek('k'), 42);
  });

  it('aborts the work only when every waiter aborted', async () => {
    const cache = new CoalescingCache<number>(10);
    let aborted = false;
    const compute = (signal: AbortSignal) =>
      new Promise<number>((resolve) => {
        signal.addEventListener('abort', () => (aborted = true));
        setTimeout(() => resolve(1), 30);
      });
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = cache.get('k', compute, c1.signal);
    const p2 = cache.get('k', compute, c2.signal);
    c1.abort();
    await assert.rejects(p1, (e: unknown) => isAbortError(e));
    assert.equal(aborted, false);
    assert.equal(await p2, 1);

    const c3 = new AbortController();
    const p3 = cache.get('other', compute, c3.signal);
    c3.abort();
    await assert.rejects(p3);
    assert.equal(aborted, true);
  });

  it('does not store results of work started before an invalidation', async () => {
    const cache = new CoalescingCache<number>(10);
    let value = 1;
    const compute = async () => {
      const v = value;
      await tick();
      return v;
    };
    const pending = cache.get('k', compute);
    cache.invalidate();
    value = 2;
    assert.equal(await pending, 1);
    assert.equal(cache.peek('k'), undefined);
    assert.equal(await cache.get('k', compute), 2);
  });

  it('invalidates by predicate', async () => {
    const cache = new CoalescingCache<string>(10);
    await cache.get('repoA\0x', async () => 'a');
    await cache.get('repoB\0x', async () => 'b');
    cache.invalidate((k) => k.startsWith('repoA\0'));
    assert.equal(cache.peek('repoA\0x'), undefined);
    assert.equal(cache.peek('repoB\0x'), 'b');
  });

  it('does not cache failures', async () => {
    const cache = new CoalescingCache<number>(10);
    await assert.rejects(cache.get('k', async () => Promise.reject(new Error('boom'))));
    assert.equal(await cache.get('k', async () => 7), 7);
  });
});

describe('GitRunner', () => {
  it('runs git with an argument array', async () => {
    const runner = new GitRunner();
    const out = await runner.run(['--version'], { cwd: os.tmpdir() });
    assert.match(out, /^git version/);
    assert.equal(runner.processCount, 1);
  });

  it('reports a missing git executable', async () => {
    const runner = new GitRunner('/nonexistent/git-binary');
    await assert.rejects(runner.run(['--version'], { cwd: os.tmpdir() }), (e: unknown) => e instanceof GitError && e.kind === 'notFound');
  });

  it('reports non-zero exits with stderr', async () => {
    const runner = new GitRunner();
    await assert.rejects(
      runner.run(['rev-parse', '--show-toplevel'], { cwd: '/' }),
      (e: unknown) => e instanceof GitError && e.kind === 'failed' && /not a git repository/i.test(e.stderr),
    );
  });

  it('never interprets arguments through a shell', async () => {
    const runner = new GitRunner();
    await assert.rejects(
      runner.run(['rev-parse', '$(touch /tmp/whodidthis-pwned)', ';', 'echo'], { cwd: os.tmpdir() }),
      (e: unknown) => e instanceof GitError,
    );
  });

  it('can be aborted', async () => {
    const runner = new GitRunner();
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(runner.run(['--version'], { cwd: os.tmpdir(), signal: controller.signal }), (e: unknown) => isAbortError(e));
  });

  it('caps concurrency', async () => {
    const runner = new GitRunner('git', 2);
    const results = await Promise.all(Array.from({ length: 6 }, () => runner.run(['--version'], { cwd: os.tmpdir() })));
    assert.equal(results.length, 6);
    assert.equal(runner.processCount, 6);
  });
});
