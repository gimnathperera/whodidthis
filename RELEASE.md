# Releasing WhoDidThis

Releases are automated with GitHub Actions and [semantic-release](https://semantic-release.gitbook.io/). Merging a pull request to `main` is the release. Nobody edits the version or `CHANGELOG.md` by hand.

## How a release happens
1. A PR is opened. `CI` runs typecheck, lint and unit tests on Linux, macOS and Windows, packages the `.vsix` (downloadable from the run), and runs the integration tests inside VS Code on all three plus the oldest supported VS Code (1.106.0). `PR title` checks the title is a Conventional Commit.
2. The PR is **squash-merged**; its title becomes the commit on `main`. The `main` ruleset requires a PR, the `CI passed` and `PR title` checks, and blocks force pushes.
3. `Release` (`.github/workflows/release.yml`) runs CI again on `main`, then semantic-release reads the commits since the last `v*` tag:
   - `fix:` / `perf:` / `revert:` → patch, `feat:` → minor, `feat!:` or a `BREAKING CHANGE:` footer → major
   - anything else (`docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `build:`) → no release
4. For a release it:
   1. sets the version in `package.json` and `package-lock.json`
   2. adds the release notes to the top of `CHANGELOG.md`
   3. packages `whodidthis-X.Y.Z.vsix`
   4. commits `chore(release): X.Y.Z [skip ci]` and tags `vX.Y.Z` (pushed with the `RELEASE_DEPLOY_KEY` deploy key, the only actor allowed to bypass the ruleset)
   5. creates the GitHub Release with the notes and the `.vsix`, and comments on the released PRs
   6. publishes the `.vsix` to the VS Code Marketplace with `vsce publish --oidc` (Trusted Publishing; no token is stored)
5. The Marketplace verifies the upload; the new version appears a few minutes later.

The config is in `.releaserc.json`.

## One-time setup (done)
- [x] Publisher `gimnathperera` (<https://marketplace.visualstudio.com/manage/publishers/gimnathperera>); extension ID `gimnathperera.whodidthis`.
- [x] 0.1.0 uploaded manually; tagged `v0.1.0` with a GitHub Release, which is where semantic-release starts counting.
- [x] Repository public; squash merge only, with the PR title as the commit title.
- [x] Deploy key "semantic-release" (write access) and the `RELEASE_DEPLOY_KEY` Actions secret.
- [x] Ruleset "main" on the default branch, with the deploy key as the only bypass actor.
- [x] Marketplace Trusted Publishing policy "Release workflow" on the publisher page: GitHub Actions, owner `gimnathperera`, repository `whodidthis`, workflow `release.yml`, no environment. It covers both the automatic release and the manual re-publish. If you add a GitHub environment to the release job later, set the same environment on the policy, or every publish will be rejected.

## When something goes wrong
- **The Marketplace publish failed** (for example a verification error or an expired policy), but the tag and GitHub Release exist: fix the cause, then run *Actions → Release → Run workflow* with `tag` set to the release tag (e.g. `v0.2.0`). It publishes the `.vsix` from that GitHub Release, or builds one from the tag if it is missing.
  ```bash
  gh workflow run release.yml -f tag=v0.2.0
  ```
- **A release went out with a bug:** merge a `fix:` PR. Versions are never reused or deleted. On the Marketplace you can also unpublish a specific version from the publisher page if it is harmful.
- **Rotating the deploy key:** generate a new key, replace the deploy key and the `RELEASE_DEPLOY_KEY` secret, and update the ruleset bypass if the key ID changed.

## Before a big release
Not automated, but worth doing for minor and major releases:
- [ ] `npm run bench`, and update `BENCHMARKS.md` if the numbers changed noticeably.
- [ ] Download the `.vsix` from the PR's CI run, install it in a clean profile and go through the manual checks below:
  ```bash
  code --user-data-dir /tmp/wdt-profile --extensions-dir /tmp/wdt-ext --install-extension whodidthis.vsix
  code --user-data-dir /tmp/wdt-profile --extensions-dir /tmp/wdt-ext <some-repo>
  ```
- [ ] Record the demo GIF (storyboard below) and add hover screenshots in a dark and a light theme to the README via https URLs.

## Manual checks (not covered by automated tests)
- [ ] **Themes:** Default Dark Modern, Default Light Modern, High Contrast, High Contrast Light, plus one popular third-party dark theme and one light theme. In each, the annotation should be readable but clearly secondary, and the hover card should have no scrollbar.
- [ ] **Hover:** moving the mouse over the annotation shows the card; hovering code does not.
- [ ] **Keyboard only:** the shortcuts, Line Details, File History and Who Else Touched This? (including the Back button and Esc) work without a mouse.
- [ ] **Screen reader** (VoiceOver or NVDA): Line Details and the Quick Picks are announced.
- [ ] **Windows and Linux:** paths with spaces, CRLF files, and the shortcuts on non-US keyboard layouts.
- [ ] **Remote:** Remote-SSH, WSL and Dev Containers. The extension should run on the remote side.
- [ ] **Large real repository** (for example a clone of microsoft/vscode): typing stays smooth, and the first blame of a big file completes.
- [ ] **Coexistence:** turn on `git.blame.editorDecoration.enabled` and confirm WhoDidThis hides its inline text; repeat with GitLens installed.

## Demo GIF storyboard (about 20 seconds, 1280×800, Default Dark Modern)
1. **Open a repository.** The Explorer shows a small TypeScript project, and `checkout.ts` is opened. (2 s)
2. **Click a line.** The cursor lands on `const total = calculateTotal(items);` and the annotation fades in: `Gimnath Perera · 3 days ago · Fix discount calculation`. (2 s)
3. **Move around.** Arrow down two lines, and the annotation follows: `You · Uncommitted changes` on a line edited earlier. (3 s)
4. **Hover.** The mouse rests on the annotation and the card opens, showing the author, date, message body, hash and actions. (4 s)
5. **View Changes.** Click it. The native diff opens with the old line on the left and the new one highlighted on the right. Press Ctrl+Tab to return. (4 s)
6. **Who Else Touched This?** Select a 40-line function, right-click, and choose Who Else Touched This?. The Quick Pick shows three people with lines and percentages. Arrow through them to highlight their lines. (5 s)

End card: the icon with "WhoDidThis — Who changed it? When? Why?"
