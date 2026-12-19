# WhoDidThis — Phase 1 Plan (Research & Planning)

> Who changed it? When? Why?
> Status: **Phases 1–5 complete (2026-12-19).** Approved plan below; progress, deviations and outstanding manual checks are at the end.

## Context

The project folder `/Users/gimnath/Developer/Dev_Space/Experiments/whodidthis` is empty. The goal is a small, polished, privacy-first VS Code extension that answers "who changed this line, when, and why" without the bloat of GitLens. This document covers the research, product requirements, UX, architecture, tasks, risks and effort. No code has been written yet.

Environment checked on 2026-12-19: macOS (Darwin 27, arm64), VS Code 1.151.0, Git 2.47.1, Node 24.3.0, npm 11.4.2.

Decisions you made:
- **Publisher:** placeholder ID `whodidthis-dev`, with "Gimnath Perera" as the MIT copyright holder.
- **Native inline blame:** if VS Code's native inline blame is on, WhoDidThis hides its own inline text.
- **Shortcuts:** two safe default shortcuts.
- **Minimum VS Code:** roughly one year back (`^1.106.0`, about late 2025).

---

## 1. Competitor analysis (verified 2026-12-19)

Sources: the Marketplace public API, Marketplace reviews, GitHub issues and READMEs, VS Code release notes, and the installed git extension's `package.json`.

| Product | Installs | Rating | Last update | Strengths | Complaints / gaps |
|---|---|---|---|---|---|
| **GitLens** (eamodio.gitlens) | 54.5M | 3.36 (950) | 2026-12-18 | Inline blame and rich hovers (free tier); file and line history | Recent 1★ reviews cite a sign-in wall, subscription upsell, clutter ("another VS Code inside VS Code"), auto-enabled MCP/AI, and slowness. Issues: #5504 memory and lag, #4074 slow `git log` on large repos, #3267 asks for AI to be opt-in, #1208 noisy notification, #3660 `.gk` folder in home |
| **VS Code native blame** (built-in since 1.96) | built-in | — | 1.151 | Status-bar blame **on by default**; inline decoration **off by default** (`git.blame.editorDecoration.enabled`); hover with commit links; Timeline view; Source Control Graph | Inline is hidden behind a setting. Changed lines show "Not Committed Yet" only after the cursor moves. Nothing shows while diff info is stale. No file-history picker, no "who touched this selection", no "You" |
| **Git Blame** (waderyan.gitblame) | 3.95M | 4.42 | 2026-10-19 | Simple; status-bar blame; open commit online | Inline is off by default; heavy URL token config; single line only. Issue #193 (Mar 2026): an update stopped VS Code loading extensions |
| **Git History** (donjayamanne) | 17.7M | 4.44 | **2023-03-05** | Small footprint, no metrics | Effectively unmaintained; UI called "a mess"; dates ignore locale |
| **Git Graph** (mhutchie) | 15.9M | 4.93 | **2021-04-05** | Graph, not blame | Abandoned (issue #715) |
| Small blame extensions (Better Git Line Blame 56k, Git Blame Hover 1k, Whodunit Blame 0, others) | small | — | various | Current-line blame | Little polish or discovery. Git Blame Hover's tagline is close to ours |

**What users value:** inline current-line blame, hovers, being left alone, small footprint, no accounts.

**What users dislike:** forced sign-in, upsells and notifications, sidebar and view clutter, AI features switched on without asking, CPU and memory cost on large repos, abandoned tools.

**Already native, so we must beat it rather than repeat it:**
- **Status-bar blame:** we will **not** add a status-bar item (it would duplicate the native one).
- **Inline decoration and hover:** native exists but is off by default. Ours is on by default and better: it says "You", its uncommitted-line attribution is correct and immediate (it blames the unsaved buffer), it opens a diff positioned at the line, and it includes the previous version.
- **Timeline:** shows file commits plus local saves. Our file history is a **searchable** Quick Pick (message, author, hash) that follows renames and opens a diff in one keystroke.

**Differentiation:**
1. Accurate on unsaved edits, via `git blame --contents -`.
2. "Who Else Touched This?" summary for a selection.
3. One "Line Details" palette that works entirely from the keyboard.
4. "You" detection.
5. Zero upsell, telemetry, sidebar or accounts.
6. Steps aside automatically to avoid duplicate inline annotations.

**Naming:** no "WhoDidThis" on the VS Code Marketplace, Open VSX or npm (`whodidthis` and `who-did-this` are both unregistered). The GitHub repos with that name are unrelated. Nearest risks: "WhoDidIt" (a **Visual Studio 2022** extension, 454 installs) and Git Blame Hover's similar tagline. Verdict: safe to use. We should avoid wording that copies that tagline beyond our own "Who changed it? When? Why?"

## 2. Native API assessment (verified against docs and `git.d.ts` on main)

- **Built-in `vscode.git` API.** It exposes `getRepository`, `toGitUri`, `log({path, maxEntries, skip})` (no `--follow`), `show`, `getCommit`, `getConfig`, `state.HEAD`, `state.onDidChange`, `onDidCommit` and `onDidCheckout`. Its `blame(path)` returns **plain text** of HEAD blame only: no porcelain, no unsaved content, no ref. The structured blame the native feature uses is internal or proposed API.
- **Decorations.** `after` supports `contentText`, `color: ThemeColor`, `margin` and `fontStyle`. `DecorationOptions.hoverMessage` officially needs a non-empty range, so native uses a `HoverProvider` at the end of the line, and we will do the same.
- **Trusted hover links.** `MarkdownString.isTrusted = { enabledCommands: [...] }` lets us allow-list exactly our own command links.
- **Diff.** `vscode.diff(left, right, title, { selection, preview, preserveFocus })`.
- **Theme colour.** `contributes.colors` with dark, light, highContrast and highContrastLight defaults.
- **Activation and environments.**
  - `onStartupFinished` does not slow startup, and `*` is discouraged.
  - `extensionKind: ["workspace"]` makes it run on the remote host in Remote, SSH, WSL and Codespaces.
  - `untrustedWorkspaces: false` matches native git, because repo config such as `core.fsmonitor` can execute programs.
  - `virtualWorkspaces: false`.
- **Shortcuts.** ⌥⌘B / Ctrl+Alt+B is taken (Secondary Side Bar), and Shift+Alt+H is taken (Call Hierarchy).

### Git access decision: hybrid, CLI-first

| Option | Pros | Cons |
|---|---|---|
| vscode.git API only | No process management | No porcelain blame, no `--contents`, no `--follow`; would force text-scraping |
| **Git CLI (`execFile`, argument arrays) + optional vscode.git for discovery and events** ✅ | Full porcelain, `--contents -` for unsaved buffers, `-L` ranges, `--follow`, `-w`; testable in plain Node | We manage processes, caching and cancellation |

How the hybrid works:
- WhoDidThis uses the `git.path` that vscode.git already resolved, or falls back to `git` on PATH.
- It subscribes to repository state events when vscode.git is available. That is a soft dependency, not `extensionDependencies`, so we still work if the built-in git is disabled.
- **Diff content** comes from our own read-only `TextDocumentContentProvider` (scheme `whodidthis`, backed by `git cat-file`). This is independent of git's internal URI format and handles rename, delete and missing-parent cases explicitly.

## 3. Product requirements (MVP)

| # | Feature | Acceptance criteria |
|---|---|---|
| F1 | Current-line inline blame | Primary cursor line only. On by default. `Author · 3 days ago · Message`. Updates after an 80 ms settle with no flicker. Cache hits render synchronously. Hidden on the line being typed until idle. Empty or whitespace-only lines skipped. Per-editor-group correct. Never modifies the document |
| F2 | Hover card | A `HoverProvider` answers at or after the end of the annotated line. It has four sections: author and time, message and body, metadata, actions. All commit text is escaped. Command links are allow-listed |
| F3 | View Changes | Native diff of `parent:prevPath ↔ commit:path`, positioned at the original line. Initial commit diffs against empty. Rename uses porcelain `previous`. A missing or shallow parent gives a labelled empty left side. Merge commits diff against the first parent. Uncommitted lines diff `HEAD ↔ live document` |
| F4 | File History | Searchable Quick Pick (message, author, hash), newest first, 50 per page plus "Load more…". Follows renames. Enter opens View Changes. The diff opens as a preview tab and keeps the cursor position |
| F5 | "You" | Compares repo-scoped `user.email` (case-insensitive) with the author email. Falls back to an exact `user.name` match only when no email is configured. Off when uncertain. Has a setting |
| F6 | Uncommitted | The zero-hash in blame of unsaved buffer content means "You · Uncommitted changes" (or "Uncommitted changes" when "You" is off). Untracked files and repos with no commits are treated as all uncommitted. View Changes compares against HEAD |
| F7 | Quick actions | Hover shows View Changes, File History, Copy Hash, More… "Line Details" Quick Pick holds all actions. Commands available in the Command Palette; one editor context-menu entry (Who Else Touched This?, shown when there is a selection) |
| F8 | Open on remote | GitHub, GitLab, Bitbucket and Azure DevOps in HTTPS and SSH forms. Remote chosen from upstream, then `origin`, then first. Credentials stripped. Shown only when a remote is recognised. No network calls. Self-hosted hosts are a documented limitation |
| S1 | Who Else Touched This? | From the cached blame of the selection: contributors with line counts and percentages, worded as **"last changed by"**, never ownership. Pick a contributor to see their commits in the range and open one. Copy contributor. Runs only on request |

## 4. UX flows and text mockups

**Inline** (colour from `whodidthis.annotationForeground`, defaulting to `editorCodeLens.foreground`; italic off; 3em left margin):
```
const total = calculateTotal(items);      Gimnath Perera · 3 days ago · Fix discount calculation
if (user.isPremium) {                     You · Uncommitted changes
```
Modes:
- Minimal: `John Smith · 3 days ago`
- Standard (default): `… · Fix login validation`
- Detailed: `… · a82fc12 · Fix login validation`

Messages are truncated at a word boundary using the configured length (default 50) and end with "…".

**Hover card** (Markdown with theme icons; sections only when non-empty):
```
$(account) **Gimnath Perera**  ·  3 days ago  (December 16, 2026, 14:32)
────────────────────────────────
**Fix discount calculation for premium users**
Corrected the calculation logic when multiple discounts are applied…
────────────────────────────────
$(git-commit) a82fc12
────────────────────────────────
$(diff) View Changes  ·  $(history) File History  ·  $(copy) Copy Hash  ·  $(github) Open on GitHub  ·  $(ellipsis) More…
```
The commit body is capped at about 12 lines with "…", so the card never gets a scrollbar.

**Line Details / More** (Quick Pick, fully keyboard accessible):
```
WhoDidThis — line 42 · a82fc12
  $(diff) View Changes                       Compare with previous version
  $(history) View File History
  $(link-external) Open Commit on GitHub
  ── Copy ──
  $(copy) Commit Hash    $(copy) Commit Message    $(person) Author Name
  $(mail) Author Email   $(clippy) Commit Information
```

**File history:**
```
Search commits by message, author or hash
  Fix authentication validation          John Smith · 2 hours ago · e719ad2
  Update login error handling            You · Yesterday · a82fc12
  $(ellipsis) Load more…
```

**Who Else Touched This:**
```
Last changes to 48 selected lines — most recent change per line, not ownership
  Gimnath Perera     24 lines · 50%   ·  3 commits
  John Smith         16 lines · 33%   ·  1 commit
  Jane Doe            8 lines · 17%   ·  2 commits
→ Enter: that person's commits in the range → Enter: View Changes   (button: Copy)
```

**Flow:** open a repo → click a line (annotation appears) → hover the end of the line (card) → View Changes (diff at the line) → Esc back to the file → select a block, then right-click → Who Else Touched This?

## 5. Settings (six) and commands

| Setting | Default |
|---|---|
| `whodidthis.inlineBlame.enabled` | `true` |
| `whodidthis.inlineBlame.displayMode` | `standard` (`minimal` / `standard` / `detailed`) |
| `whodidthis.showYouForMyChanges` | `true` |
| `whodidthis.maxMessageLength` | `50` |
| `whodidthis.dateFormat` | `relative` (`relative` / `absolute`; the hover always shows both) |
| `whodidthis.ignoreWhitespace` | `false` (adds `-w`) |

**Commands** (category "WhoDidThis"):
- Toggle Inline Blame
- Change Inline Display Mode
- Show Current Line Details
- View Changes
- View File History
- Who Else Touched This?
- Copy Commit Hash, Copy Commit Message, Copy Author Name, Copy Author Email, Copy Commit Information
- Open Commit on Remote

`when` clauses hide commands that don't apply.

**Shortcuts:** two defaults, for **Show Current Line Details** and **Toggle Inline Blame**. In Phase 2 I'll dump the default keymap (*Open Default Keyboard Shortcuts (JSON)*) plus built-in extension manifests and the docs' Windows/Linux list, then choose keys with no conflict on any OS. Ctrl+Alt+B and Shift+Alt+H are excluded. The other three commands are documented in the README for users to bind themselves.

**Coexistence:**
- The inline annotation is suppressed (and so is our end-of-line hover, to avoid two cards) when any of these is enabled:
  - `git.blame.editorDecoration.enabled`
  - GitLens `gitlens.currentLine.enabled`, if GitLens is installed
  - Git Blame `gitblame.inlineMessageEnabled`
- Commands, history and contributors keep working.
- No popups. The reason appears in the Line Details title and in the README.
- WhoDidThis never writes to other settings.

## 6. Architecture

**Runtime dependencies: zero.** The git core has no `vscode` imports, so it is unit-testable and benchmarkable in plain Node.

```
src/
  extension.ts            activate/deactivate, wiring, disposables
  config.ts               typed settings + onDidChange
  git/
    gitRunner.ts          execFile(arg array), AbortSignal cancel, timeout, maxBuffer,
                          concurrency cap (4), process counter (for tests/bench), stdin support
    repoLocator.ts        rev-parse --show-toplevel per dir (cached); vscode.git soft bridge
                          (git path, state/commit/checkout events); handles worktrees/submodules
    blameParser.ts        pure: --porcelain → {lines[], commits Map} incl. previous sha/path
    blameService.ts       LRU cache, request coalescing, --contents - for dirty docs, -L windows
    commitService.ts      full message/body via `git log -1 --format`, LRU by sha
    logParser.ts          pure: NUL/RS-delimited log + name-status (renames)
    historyService.ts     git log --follow, paging (skip/max-count)
    identity.ts           repo-scoped user.email/user.name (cached, invalidated on repo change)
    remotes.ts            pure: remote URL → provider + commit URL (credentials stripped)
  ui/
    format.ts             pure: relative/absolute dates, truncation, annotation text per mode
    markdownSafe.ts       pure: escape markdown, $( icon syntax, autolinks; command-link builder
    inlineAnnotation.ts   decoration type, selection/editor/document listeners, debounce, coexistence
    hoverProvider.ts
    lineDetails.ts        Quick Pick of all actions
    fileHistory.ts        Quick Pick + load more
    contributors.ts       pure aggregation + Quick Pick
    diff.ts               `whodidthis:` content provider + openChanges()
    commands.ts           registration + allow-list shared with hover
```

**Caching and invalidation:**
- Full-file blame is keyed by `(uri, document.version when dirty | "saved", HEAD sha from vscode.git)`, in an LRU of 30 files.
- Files over about 5,000 lines use 400-line `-L` windows around the cursor, cached per window. The exact threshold is tuned in Phase 4 benchmarks.
- Caches are invalidated on save, repo state change, commit or checkout, window refocus (for git commands run outside VS Code) and settings changes.
- Edits to a dirty document hide the current-line annotation. Re-blame with `--contents -` happens only after 600 ms idle, and only if the line is still active.
- In-flight requests for the same key are coalesced, and a new cursor position aborts obsolete requests.
- Bounded LRUs (blame 30 files, commits 500, history 10 files) mean memory can't grow without limit.

**Skips:** non-`file` schemes, documents over 5 MB, files outside a repo, and Git missing (one quiet log entry in an Output channel, and **no** repeated error toasts).

**Security:**
- No shell. Paths are passed after `--`.
- Commit text is escaped and `supportHtml` is off.
- Only allow-listed command IDs are trusted.
- Remote URLs are parsed with credentials removed, and opened only on click through `vscode.env.openExternal`.

**Tooling** (dev-only):
- `typescript` (strict), `esbuild` (bundle to `dist/extension.js`), `@types/vscode@1.106`, `@types/node`, `mocha`, `@types/mocha`, `@vscode/test-cli`, `@vscode/test-electron`, `@vscode/vsce`, `eslint` + `typescript-eslint`.
- **Node issue:** `@vscode/test-electron@4` needs Node ≥24.5 but local Node is 24.3. I'll pin the newest 3.x that works on 24.3.

**Remaining project files:** `test/unit`, `test/integration`, `test/helpers/tempRepo.ts`, `bench/`, `media/icon.svg|png`, `README.md`, `CHANGELOG.md`, `LICENSE`, `CONTRIBUTING.md`, `PRIVACY.md`, `RELEASE.md`, `.vscodeignore`, `.vscode-test.mjs`.

## 7. Branding

The icon is a magnifying glass whose lens frames a single **commit node**: a circle on a short horizontal line, the git "commit" glyph. It means "inspecting a commit".
- **Palette:** deep ink background (`#1F2433`), warm amber lens ring (`#F2B544`) and an off-white node (`#F5F1E8`).
- **Shape:** a rounded square, readable at 16 px and on light and dark galleries, and distinct from GitLens and GitHub.
- **Production:** hand-written SVG rendered to a 128/256 px PNG with local tools (`qlmanage`/`sips`, or the browser pane), then checked visually at 16, 32 and 128 px.

## 8. Testing and benchmarks

**Unit tests** (mocha in plain Node): parsers (porcelain including repeated commits, boundary and `previous`; log with renames), date formatting (frozen clock, locales), truncation, "You" matching, LRU and invalidation, remote URLs (HTTPS, SSH, scp-style, Azure `dev.azure.com`/`ssh.dev.azure.com`/`visualstudio.com`, embedded credentials), contributor aggregation, markdown escaping, and runner errors (git missing, non-zero exit, abort).

**Integration tests** (`@vscode/test-cli`, temporary repos created by the helper with fixed authors and dates):
- init with no commits; multiple commits and authors; dirty and unsaved edits; staged; untracked
- branch switch invalidation; rename with `--follow`; file history paging; diff URIs and content
- each command executed; coexistence suppression
- git unavailable (a bad `git.path`)

The tests run against the locally installed VS Code (`useInstallation`). If that's blocked because VS Code is already running, they fall back to a test build downloaded into `.vscode-test/`.

**Benchmarks** (`bench/`, plain Node):
- Synthetic repos: small (50 files × 200 lines) and large (one 20k-line file with 2,000 commits, plus 5k files).
- Measured: cold blame, cached lookup, window blame, history page, git processes per 100 rapid cursor moves (counter), and heap after 500 file switches.
- Activation time is read from *Developer: Show Running Extensions*.
- Results are recorded in `BENCHMARKS.md` with the environment.

**Manual, still outstanding** (to be listed honestly):
- the four theme types plus two third-party themes (screenshots taken by me where possible)
- Windows/Linux and Remote-SSH/WSL
- screen reader pass
- a real large monorepo

## 9. Phases and checklist (kept up to date in PLAN.md)

- [x] **P1** Research, requirements, UX, architecture, plan
- [x] **P2 Core:** scaffold, runner, repo locator, blame parser/service, cache, inline annotation, basic hover, config, `git init` of the project locally (no remote, no push), first unit tests
- [x] **P3 UX:** polished hover, Line Details, View Changes and diff provider, File History, Who Else Touched This, uncommitted handling, "You", remotes, coexistence, theme colour, keybindings
- [x] **P4 Quality:** benchmarks and tuning, edge cases (§14 list), full unit and integration suites run, accessibility check (keyboard-only, high-contrast), security and privacy review, dependency audit, cleanup
- [x] **P5 Release:** icon, README (with GIF storyboard), CHANGELOG, LICENSE, CONTRIBUTING, PRIVACY, RELEASE checklist and publishing steps, `vsce package` producing a local `.vsix`, install test with `code --install-extension`, final verification

**Estimated effort** (developer-days): P2 2–3 · P3 3–4 · P4 2–3 · P5 1–2, about 8–12 in total.

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Native blame narrows our value | Focus on the differentiators in §1; be honest about the overlap in the README |
| Blame is slow on huge files or long histories | `-L` windows, cache, coalescing, abort, concurrency cap, benchmarks |
| Hover over end-of-line text can conflict with other hovers | `HoverProvider` only at or after end of line on the annotated line; suppressed in coexistence mode |
| Line drift during edits | Hide while typing; re-blame unsaved content on idle |
| Markdown or command injection via commit text | Escaping, allow-listed commands, no HTML, unit-tested |
| Test harness blocked by a running VS Code or the Node version | `useInstallation` first, then a downloaded test build; pinned test-electron |
| Keybinding conflicts | Verify against the dumped default keymap; only two defaults |
| Untested OS and remote setups | Use path APIs (no string joins), handle CRLF, list as manual checks outstanding |

## 11. What approving this plan authorises

- Creating files in the project folder.
- `git init` locally (no remote, no push).
- `npm install` of the dev dependencies listed in §6.
- If needed, a VS Code test build downloaded into `.vscode-test/`.
- Running tests and benchmarks.
- Building a local `.vsix`.

**Not authorised:** publishing to the Marketplace, pushing to any remote, or changing your VS Code settings.

## Verification (end-to-end)

1. Run `npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`, all green with the output recorded.
2. Run `npm run bench` and record the numbers in `BENCHMARKS.md`.
3. Run `npx vsce package`, then `code --install-extension whodidthis-0.1.0.vsix` into a clean `--user-data-dir` profile. Open a temporary repo and walk through the six storyboard steps with screenshots.
4. Check the coexistence path with `git.blame.editorDecoration.enabled=true` in that test profile only.
5. Check that the packaged code makes no network calls (`grep` the bundle for `http`, `fetch` and `net` usage, apart from URL building).

---

## Progress log (2026-12-19)

### Done
- [x] Scaffold: strict TypeScript, esbuild bundle, ESLint, Mocha, `@vscode/test-cli`, `vsce`. Zero runtime dependencies.
- [x] Git core: `GitRunner` (argument arrays, no shell, abort, timeout, output cap, concurrency 4, process counter), porcelain and log parsers, coalescing LRU caches, `GitService`.
- [x] Inline annotation, hover card, Line Details, View Changes, File History, Who Else Touched This?, copy actions, open on remote, "You", uncommitted handling, coexistence, theme colour.
- [x] Shortcuts: `Ctrl/Cmd+K B` (toggle) and `Ctrl/Cmd+K Shift+B` (line details). Both have 0 conflicts in the dumped default keymap (macOS, VS Code 1.151).
- [x] 125 unit tests and 21 integration tests (plus 1 opt-in keymap dump), all passing. Integration tests also pass against the packaged VSIX.
- [x] Benchmarks recorded in `BENCHMARKS.md`.
- [x] Icon (`media/icon.svg` and `icon.png`), README, CHANGELOG, LICENSE, PRIVACY, CONTRIBUTING, RELEASE (checklist, publishing, GIF storyboard).
- [x] `whodidthis-0.1.0.vsix` (41.6 KB) installed successfully into a clean profile.

### Deviations from the plan (and why)
- **No `-L` windows for large files.** Benchmarks showed a 400-line range costs about the same as a whole-file blame (1,459 ms vs 1,568 ms) and a single line still takes 0.75–1.5 s. Whole-file blame is simpler and faster overall.
- **History paging re-reads earlier pages** (`--max-count=skip+count`), because `git log --follow --skip` returned wrong pages in tests.
- **Any HEAD change clears all blame caches**, instead of matching repository roots. Paths from the Git extension and `rev-parse` can differ (symlinks, drive-letter case), and HEAD changes are rare.
- **Who Else Touched This? uses the native Back button** in its second step.
- **Refs and hashes are validated** before reaching Git (hardening for crafted `whodidthis:` URIs).
- **README links to PRIVACY, BENCHMARKS, CONTRIBUTING and LICENSE are plain text** until a repository URL exists (`vsce` requirement).

### Outstanding (manual, not done)
- [ ] Visual check in the 4 built-in theme types and 2 third-party themes. No screenshots were taken: that would need macOS Screen Recording permission.
- [ ] Hovering the annotation with a real mouse. The hover provider is tested with `vscode.executeHoverProvider` at the end of the line.
- [ ] Screen-reader pass; Windows, Linux and non-US keyboard layouts; Remote-SSH, WSL and containers; a real large monorepo.
- [ ] Replace the placeholder publisher, add a repository URL, record the demo GIF, then publish (see `RELEASE.md`). Not authorised yet.
- [ ] Dev-only `npm audit` reports moderate advisories in `glob`/`minimatch` pulled in by `@vscode/test-cli` and `@vscode/vsce`. They are not shipped in the VSIX, and no fix is available upstream yet.
