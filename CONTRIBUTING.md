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
| `docs(readme): add screenshots` | patch, so the Marketplace page updates |
| `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `build:` | no release |

Use a lowercase subject in the imperative mood. The `PR title` check enforces this.

Don't edit the version or `CHANGELOG.md` by hand.

## How releases work
The `Release` workflow (`.github/workflows/release.yml`) runs on every push to `main`. It runs CI again, then [semantic-release](https://semantic-release.gitbook.io/) (configured in `.releaserc.json`) reads the commits since the last `v*` tag. If one of them triggers a release, it:
1. sets the version in `package.json` and `package-lock.json`, and adds the notes to `CHANGELOG.md`
2. commits `chore(release): X.Y.Z [skip ci]` and tags `vX.Y.Z`
3. creates a GitHub Release with the notes and the `.vsix`, and comments on the released PRs
4. publishes to the VS Code Marketplace with `vsce publish --oidc`

The Marketplace then verifies the upload, and the new version appears a few minutes later.

**Setup, for maintainers:**
- **Marketplace:** publishing uses the publisher's Trusted Publishing policy (GitHub Actions, `gimnathperera/whodidthis`, workflow `release.yml`, no environment), so no token is stored. If you add a GitHub environment to the release job, set the same environment on the policy, or every publish is rejected.
- **Pushing to `main`:** the release commit and tag are pushed with the "semantic-release" deploy key (secret `RELEASE_DEPLOY_KEY`). It is the only actor allowed to bypass the `main` ruleset, which otherwise requires a PR with the `CI passed` and `PR title` checks.

**When something goes wrong:**
- **The Marketplace publish failed, but the tag and GitHub Release exist.** Fix the cause, then re-publish that tag:
  ```bash
  gh workflow run release.yml -f tag=v0.2.0
  ```
  It uses the `.vsix` from the GitHub Release, or builds one from the tag.
- **A release has a bug.** Merge a `fix:` PR. Versions are never reused.
- **Rotating the deploy key.** Generate a new key, then replace the deploy key and the `RELEASE_DEPLOY_KEY` secret. Update the ruleset bypass if the key ID changed.

## Before a big release
Worth doing by hand for minor and major releases:
- Run `npm run bench` and update the Performance table in `README.md` if the numbers changed noticeably.
- Install the `.vsix` from the PR's CI run in a clean profile, and try it on a real repository:
  ```bash
  code --user-data-dir /tmp/wdt-profile --extensions-dir /tmp/wdt-ext --install-extension whodidthis.vsix
  ```
- Check things the tests can't:
  - the annotation and hover in light, dark and high-contrast themes
  - keyboard-only and screen-reader use of the Quick Picks
  - Windows paths and CRLF files
  - Remote-SSH, WSL and Dev Containers
  - a large real repository
  - coexistence with VS Code's own blame and with GitLens
- If the UI changed, refresh the README screenshots: `node scripts/demo-repo.mjs <dir>` builds the demo project, and its header lists the shots.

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
