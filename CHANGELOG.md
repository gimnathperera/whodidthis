# Changelog

All notable changes to WhoDidThis are documented here. This project follows [Semantic Versioning](https://semver.org/) and [Conventional Commits](https://www.conventionalcommits.org/). Releases are generated automatically from merged pull requests.

## [0.2.1](https://github.com/gimnathperera/whodidthis/compare/v0.2.0...v0.2.1) (2026-12-19)

### Documentation

* **readme:** add screenshots and a demo GIF, trim internal docs ([#6](https://github.com/gimnathperera/whodidthis/issues/6)) ([7818792](https://github.com/gimnathperera/whodidthis/commit/7818792f705e3845e8e6ccc997849d691eef5d71))

## [0.2.0](https://github.com/gimnathperera/whodidthis/compare/v0.1.0...v0.2.0) (2026-12-19)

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
