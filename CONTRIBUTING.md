# Contributing to WhoDidThis

Thanks for helping! WhoDidThis aims to stay small, so please open an issue to discuss new features before writing code. Bug fixes are always welcome.

## Principles
Every change should help developers understand who changed their code, with fewer clicks, native VS Code UI, no clutter, and no performance cost. If something can be removed to make the experience better, prefer removing it.

## Setup
Requirements: Node.js 24 or later, Git, and VS Code.

```bash
npm install
npm run build        # bundle to dist/ with esbuild
```

Press **F5** in VS Code ("Run Extension") to start a development host.

## Checks

```bash
npm run typecheck    # strict TypeScript
npm run lint         # ESLint
npm run test:unit    # parsers, formatting, caching, and Git against temporary repositories (plain Node)
npm run test:integration   # the extension inside VS Code, against temporary repositories
npm run bench        # synthetic benchmarks (creates repositories under bench/.repos)
```

`test:integration` downloads a VS Code test build into `.vscode-test/` unless you point it at an existing installation:

```bash
WHODIDTHIS_TEST_VSCODE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" npm run test:integration
```

## Pull requests and releases
Releases are fully automated. Every pull request runs CI (typecheck, lint, unit tests on Linux, macOS and Windows, and integration tests in VS Code on all three plus the oldest supported VS Code). PRs are **squash-merged**, so the **PR title becomes the commit message** on `main`, and it must follow [Conventional Commits](https://www.conventionalcommits.org/):

| PR title | Release |
|---|---|
| `fix: keep the annotation after switching editors` | patch (0.1.0 → 0.1.1) |
| `perf: skip blame for files over 5 MB` | patch |
| `feat(hover): show co-authors` | minor (0.1.0 → 0.2.0) |
| `feat!: drop VS Code 1.106 support` | major (0.1.0 → 1.0.0) |
| `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `build:` | no release |

Use a lowercase subject in the imperative mood. The `PR title` check enforces this.

When a PR that triggers a release is merged, the release workflow runs CI again, then semantic-release bumps the version, updates `CHANGELOG.md`, tags `vX.Y.Z`, creates a GitHub Release with the `.vsix`, and publishes to the VS Code Marketplace. Don't edit the version or `CHANGELOG.md` by hand. See `RELEASE.md` for details.

## Project layout
- `src/git/`: Git runner, parsers, caches, and `GitService`. These have no `vscode` imports, so they are testable in plain Node.
- `src/ui/`: inline annotation, hover, diff, Quick Picks, and pure formatting helpers.
- `src/lineResolver.ts`: connects VS Code documents to `GitService`.
- `src/commands.ts` and `src/extension.ts`: commands and wiring.

## Guidelines
- Keep zero runtime dependencies.
- Run Git only through `GitRunner`, with argument arrays and `--` before paths. Never use a shell.
- Treat commit text as untrusted: escape it in Markdown, and never trust new command links.
- Never show notifications for expected conditions; log to the output channel instead.
- Add tests for every bug fix.
