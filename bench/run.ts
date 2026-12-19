/* Benchmarks for the Git layer. Run with `npm run bench`. Results go to stdout as Markdown. */
import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitRunner } from '../src/git/gitRunner';
import { BlameRequest, GitService, lineBlame } from '../src/git/gitService';

const ROOT = path.join(__dirname, '..', '..', 'bench', '.repos');

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 1 << 30 });
}

function init(name: string): string {
  const dir = path.join(ROOT, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Bench']);
  git(dir, ['config', 'user.email', 'bench@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  return dir;
}

const AUTHORS = ['Alice Doe', 'Bob Smith', 'Carol Jones', 'Dan Brown', 'Eve Adams'];

/** Streams commits into `git fast-import` so thousands of commits are created in seconds. */
async function buildRepo(dir: string, files: Map<string, string[]>, commits: number, editsPerCommit: number, filesToEdit: string[]): Promise<void> {
  const child = spawn('git', ['fast-import', '--quiet'], { cwd: dir, stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`fast-import exited with ${code}`))));
  });
  const write = async (chunk: string) => {
    if (!child.stdin.write(chunk)) await new Promise<void>((r) => child.stdin.once('drain', () => r()));
  };
  const blobs = async (only?: string[]) => {
    for (const [name, content] of files) {
      if (only && !only.includes(name)) continue;
      const data = content.join('\n') + '\n';
      await write(`M 644 inline ${name}\ndata ${Buffer.byteLength(data)}\n${data}\n`);
    }
  };
  const time = 1_700_000_000;
  for (let c = 0; c < commits; c++) {
    const author = AUTHORS[c % AUTHORS.length] as string;
    const email = author.toLowerCase().replace(' ', '.') + '@example.com';
    const msg = c === 0 ? 'Initial import' : `Change ${c}: adjust behaviour`;
    await write(`commit refs/heads/main\nmark :${c + 1}\nauthor ${author} <${email}> ${time + c * 600} +0000\ncommitter ${author} <${email}> ${time + c * 600} +0000\ndata ${Buffer.byteLength(msg)}\n${msg}\n`);
    if (c > 0) await write(`from :${c}\n`);
    if (c === 0) {
      await blobs();
    } else {
      for (const name of filesToEdit) {
        const content = files.get(name) as string[];
        for (let e = 0; e < editsPerCommit; e++) {
          const idx = (c * 7919 + e * 104729) % content.length;
          content[idx] = `x${idx}=${c}`;
        }
      }
      await blobs(filesToEdit);
    }
    await write('\n');
  }
  child.stdin.end();
  await done;
  git(dir, ['checkout', '-q', '-f', 'main']);
}

function lines(n: number, prefix: string): string[] {
  return Array.from({ length: n }, (_, i) => `${prefix}${i}=0`);
}

async function time<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now();
  const value = await fn();
  return [value, performance.now() - start];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

async function main(): Promise<void> {
  fs.mkdirSync(ROOT, { recursive: true });
  const rows: string[][] = [];
  const add = (name: string, value: string, note = '') => rows.push([name, value, note]);

  // Small repository: 50 files × 200 lines, 200 commits.
  const small = init('small');
  const smallFiles = new Map<string, string[]>();
  for (let f = 0; f < 50; f++) smallFiles.set(`src/file${f}.ts`, lines(200, `s${f}`));
  await buildRepo(small, smallFiles, 200, 3, ['src/file0.ts', 'src/file1.ts']);

  // Large: one 20,000-line file with 2,000 commits, plus 5,000 other files.
  const large = init('large');
  const largeFiles = new Map<string, string[]>();
  largeFiles.set('src/big.ts', lines(20000, 'big'));
  for (let f = 0; f < 5000; f++) largeFiles.set(`pkg/m${f % 50}/f${f}.ts`, lines(40, `f${f}`));
  await buildRepo(large, largeFiles, 2000, 5, ['src/big.ts']);

  const runs = 7;
  const fresh = () => new GitService(new GitRunner());
  const req = (root: string, relPath: string, range?: [number, number]): BlameRequest => ({
    root,
    relPath,
    version: Math.random(),
    ignoreWhitespace: false,
    ...(range ? { range } : {}),
  });

  // Repository discovery.
  {
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) samples.push((await time(() => fresh().locate(path.join(small, 'src/file0.ts'))))[1]);
    add('Locate repository (rev-parse)', `${median(samples).toFixed(1)} ms`, 'once per folder, then cached');
  }

  // Cold full-file blame, small file.
  {
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) samples.push((await time(() => fresh().blame(req(small, 'src/file0.ts'))))[1]);
    add('Cold blame, 200-line file, 200-commit repo', `${median(samples).toFixed(1)} ms`, 'median of 7');
  }

  // Cached lookup.
  {
    const service = fresh();
    const request = req(small, 'src/file0.ts');
    await service.blame(request);
    const iterations = 10000;
    const start = performance.now();
    for (let i = 0; i < iterations; i++) lineBlame(service.peekBlame(request), i % 200, 'src/file0.ts');
    const per = (performance.now() - start) / iterations;
    add('Cached line lookup', `${(per * 1000).toFixed(2)} µs`, `${iterations} lookups, no Git process`);
  }

  // Unsaved buffer (--contents).
  {
    const text = fs.readFileSync(path.join(small, 'src/file0.ts'), 'utf8').replace('s05=0', 's05=1');
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) samples.push((await time(() => fresh().blame({ ...req(small, 'src/file0.ts'), contents: text })))[1]);
    add('Cold blame of unsaved buffer (--contents)', `${median(samples).toFixed(1)} ms`, '200-line file');
  }

  // Large file: full vs windowed.
  {
    const samples: number[] = [];
    for (let i = 0; i < 3; i++) samples.push((await time(() => fresh().blame(req(large, 'src/big.ts'))))[1]);
    add('Cold blame, 20,000-line file edited by 2,000 commits', `${median(samples).toFixed(0)} ms`, 'median of 3; synthetic worst case, once per file version');
  }
  {
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) {
      const start = 400 * (i + 10) + 1;
      samples.push((await time(() => fresh().blame(req(large, 'src/big.ts', [start, start + 399]))))[1]);
    }
    add('Cold blame, 400-line range (-L) of the same file', `${median(samples).toFixed(0)} ms`, 'ranges save little, so WhoDidThis blames whole files');
  }
  {
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) samples.push((await time(() => fresh().blame(req(large, 'pkg/m3/f3.ts'))))[1]);
    add('Cold blame, small file in a 5,000-file repo', `${median(samples).toFixed(1)} ms`, '');
  }

  // History.
  {
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) samples.push((await time(() => fresh().fileHistory(large, 'src/big.ts', 0, 50)))[1]);
    add('File history, first page (50) of a 2,000-commit file', `${median(samples).toFixed(0)} ms`, 'git log --follow');
  }

  // Rapid cursor movement and file switching: processes and memory.
  {
    const service = fresh();
    const before = service.stats.processes;
    const requests = Array.from({ length: 50 }, (_, f) => ({ ...req(small, `src/file${f}.ts`), version: 1 }));
    // Visit 50 files, then 500 switches between them with 100 cursor moves each (cache hits).
    for (const r of requests) await service.blame(r);
    const afterFirstVisit = service.stats.processes - before;
    for (let s = 0; s < 500; s++) {
      const r = requests[s % 50] as BlameRequest;
      for (let m = 0; m < 100; m++) {
        if (!service.peekBlame(r)) await service.blame(r);
        lineBlame(service.peekBlame(r), m % 200, r.relPath);
      }
    }
    const total = service.stats.processes - before;
    add('Git processes: 50 files opened, then 500 switches × 100 cursor moves', `${total}`, `${afterFirstVisit} for first visits; re-blames only after LRU (30 files) eviction`);
    global.gc?.();
    add('Heap used after the run above', `${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)} MB`, `blame cache entries: ${service.stats.blameEntries} (bounded at 30)`);
  }

  const cpu = os.cpus()[0]?.model ?? 'unknown CPU';
  console.log(`Environment: ${os.type()} ${os.release()} ${os.arch()}, ${cpu}, ${os.cpus().length} cores, ${(os.totalmem() / 1024 ** 3).toFixed(0)} GB RAM, Node ${process.version}, ${git(small, ['--version']).trim()}\n`);
  console.log('| Measurement | Result | Notes |');
  console.log('|---|---|---|');
  for (const [a, b, c] of rows) console.log(`| ${a} | ${b} | ${c} |`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
