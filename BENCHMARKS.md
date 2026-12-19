# Benchmarks

Measured with `npm run bench` on 2026-12-19. The repositories are synthetic, created with `git fast-import` (see `bench/run.ts`). Treat these as indications, not guarantees: real repositories vary.

Environment: Darwin 27.0.0 arm64, Apple M2, 8 cores, 16 GB RAM, Node v24.3.0, git version 2.47.1

| Measurement | Result | Notes |
|---|---|---|
| Locate repository (rev-parse) | 4.7 ms | once per folder, then cached |
| Cold blame, 200-line file, 200-commit repo | 11.2 ms | median of 7 |
| Cached line lookup | 0.26 µs | 10000 lookups, no Git process |
| Cold blame of unsaved buffer (--contents) | 11.2 ms | 200-line file |
| Cold blame, 20,000-line file edited by 2,000 commits | 1568 ms | median of 3; synthetic worst case, once per file version |
| Cold blame, 400-line range (-L) of the same file | 1459 ms | ranges save little, so WhoDidThis blames whole files |
| Cold blame, small file in a 5,000-file repo | 14.9 ms |  |
| File history, first page (50) of a 2,000-commit file | 6 ms | git log --follow |
| Git processes: 50 files opened, then 500 switches × 100 cursor moves | 550 | 50 for first visits; re-blames only after LRU (30 files) eviction |
| Heap used after the run above | 5.0 MB | blame cache entries: 30 (bounded at 30) |

**Measured inside VS Code 1.151.0** by the integration tests, on the same machine:

| Measurement | Result |
|---|---|
| `activate()` duration | 0.9 ms (no Git commands run during activation) |
| 200 rapid cursor moves over cached lines | 7.3 ms in total, 0 Git processes |

## Against the targets

| Target | Result |
|---|---|
| Activation overhead below 50 ms | ✅ about 1 ms |
| Cached attribution below 20 ms | ✅ about 0.3 µs per lookup |
| Typical uncached attribution below 200 ms | ✅ 11–15 ms for typical files. ⚠️ A 20,000-line file edited by 2,000 commits takes about 1.6 s the first time. |
| No repeated Git runs for cached information | ✅ 0 processes during cursor movement |
| Bounded memory | ✅ 30-file blame cache; about 5 MB heap after 50 000 lookups |

## Design decisions from these numbers
- **Whole-file blame instead of line ranges.** A 400-line `-L` range of the large file took 1,459 ms against 1,568 ms for the whole file, and a single line took 0.75–1.5 s. Git has to walk the history either way. One blame per file version makes every later line instant.
- **LRU of 30 files.** The file-switching row cycles through 50 files in strict rotation, which is the worst case for an LRU and re-blames on every switch. Normal editing revisits a few files and stays cached.

## Not yet measured
- Real large monorepos, such as the VS Code or Linux repositories.
- Windows and Linux machines.
- Remote development (SSH, WSL, containers).
