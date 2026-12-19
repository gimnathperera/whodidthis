# Contributing to WhoDidThis

Thanks for helping! WhoDidThis aims to stay small, so please open an issue to discuss new features before writing code. Bug fixes are always welcome.

## Principles
Every change should help developers understand who changed their code, with fewer clicks, native VS Code UI, no clutter, and no performance cost. If something can be removed to make the experience better, prefer removing it.

## Setup
Requirements: Node.js 22 or later, Git, and VS Code.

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
