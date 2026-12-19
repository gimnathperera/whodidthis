# Changelog

All notable changes to WhoDidThis are documented here. This project follows [Semantic Versioning](https://semver.org/) and [Conventional Commits](https://www.conventionalcommits.org/). Releases are generated automatically from merged pull requests.

## [0.2.0](https://github.com/gimnathperera/whodidthis/compare/v0.1.0...v0.2.0) (2026-12-19)

* add CI and automated releases ([#1](https://github.com/gimnathperera/whodidthis/issues/1)) ([8630986](https://github.com/gimnathperera/whodidthis/commit/86309863b7b54ff979460caf756f0a8d2c3175d8))
* make integration tests independent of CI timing ([#2](https://github.com/gimnathperera/whodidthis/issues/2)) ([8e6de47](https://github.com/gimnathperera/whodidthis/commit/8e6de47b48c161ad6eb0faba3bcc94b648c5e2ea))
* mark Trusted Publishing as set up ([#3](https://github.com/gimnathperera/whodidthis/issues/3)) ([1d094de](https://github.com/gimnathperera/whodidthis/commit/1d094deb0a4cbabef1ce5e435f7ff56227a8cd81))

### Features

* add Line History to step back through a line's earlier changes ([#4](https://github.com/gimnathperera/whodidthis/issues/4)) ([55e4171](https://github.com/gimnathperera/whodidthis/commit/55e41718d9340006f91ee4ab095a0c7e87322678))

## [0.1.0](https://github.com/gimnathperera/whodidthis/releases/tag/v0.1.0) (2026-12-19)

First release.

### Added
- Current-line inline blame (author · time · message), with Minimal, Standard and Detailed modes.
- Hover card with author, exact and relative date, full commit message, short hash and actions.
- View Changes in the native diff editor, positioned on the line. Handles first commits, renames, merges and shallow clones.
- Searchable File History Quick Pick that follows renames and loads more on demand.
- "You" for your own changes, based on the repository's `user.email`.
- Accurate attribution of uncommitted, unsaved, staged and untracked changes, with Compare with HEAD.
- Who Else Touched This? summary of who last changed the selected lines.
- Copy hash, message, author name, author email and commit information.
- Open the commit on GitHub, GitLab, Bitbucket or Azure DevOps.
- Steps aside when VS Code's, GitLens's or Git Blame's inline blame is already on.
- Default shortcuts: Ctrl/Cmd+K B (toggle) and Ctrl/Cmd+K Shift+B (line details).
