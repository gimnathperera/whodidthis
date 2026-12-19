# WhoDidThis

[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/gimnathperera.whodidthis?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=gimnathperera.whodidthis) [![CI](https://github.com/gimnathperera/whodidthis/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/gimnathperera/whodidthis/actions/workflows/release.yml)

**Who changed it? When? Why?**

WhoDidThis shows who last changed the line you're on, right at the end of that line. Hover it for the full story, open the exact change in VS Code's diff editor, browse a file's history, or see who last touched a block of code. It runs entirely on your machine with zero configuration.

![WhoDidThis: the annotation follows the cursor, the hover card opens, and Line History steps back to an earlier change](media/readme/demo.gif)

- **Zero setup.** Install it and click a line in any Git repository.
- **Zero clutter.** No sidebar, no dashboards, no popups, no sign-in, no upsell.
- **Private.** Uses your local Git only. No telemetry, no network requests.
- **Fast.** Activation takes under 1 ms. After the first blame of a file, moving the cursor never runs Git again.

---

## Features

### Current-line blame
A subtle annotation follows your cursor and shows the author, how long ago, and the commit message. It shows only on the line you're on, never on every line. It uses your theme's colours, hides while you type, and comes back when you pause.

![The annotation at the end of the current line: author, time and commit message](media/readme/inline.png)

### Hover card
Hover the annotation to see:
- the author with the relative and exact date
- the full commit message and description
- the short hash
- one-click actions: **View Changes · Line History · File History · Copy Hash · Open on GitHub · More…**

![The hover card with the author, date, message, hash and actions](media/readme/hover.png)

Commit messages are always shown as plain text. Links, images and formatting inside them never run or load.

### View Changes
Opens VS Code's native diff editor with the previous version on the left and the commit's version on the right, positioned on your line. It handles first commits, renamed files, merge commits and shallow clones. It never checks out anything or touches your working files.

### Line History
The last change to a line is often a rename, a typo fix or a reformat. **Line History** steps back through every earlier change to that one line, so you can find who actually wrote the logic and why:

![Line History listing four earlier changes to one line, by three people, back to where it first appeared](media/readme/line-history.png)

Each entry shows the author, when it happened, the commit message and what the line looked like at that point. Press Enter to open that change in the diff editor; the list stays open, so you can arrow through the history and press Esc when you're done. It follows the line as other lines are added or removed around it, follows renames, and respects **Ignore Whitespace**. For a line you're still editing, it starts with your uncommitted change and continues from the last commit.

Open it with **Line History** in the hover or in Line Details, or run **WhoDidThis: Line History**.

### File History
A searchable Quick Pick of the file's commits, newest first. Search by message, author or hash, press Enter to open the change, and load more on demand. It follows the file across renames.

### You
Changes made with this repository's configured Git identity (`user.email`) show as **You**. If there's any doubt, the real name is shown.

### Uncommitted changes
Lines you've changed but not committed, including unsaved edits, staged changes and new untracked files, show as **You · Uncommitted changes**, never as somebody else's work. **Compare with HEAD** shows exactly what you changed.

### Who Else Touched This?
Select some code, right-click, and choose **Who Else Touched This?** to see who made the most recent change to the selected lines:

![Who Else Touched This? listing three people with their share of the selected lines](media/readme/who-else.png)

Moving through the list highlights each person's lines. Pick a person to see their changes in the selection, then pick a change to open it.

> Git blame shows the **most recent change to each surviving line**. It does not measure ownership, effort, or everyone who ever worked on the code.

### Open on GitHub, GitLab, Bitbucket or Azure DevOps
When the repository has a recognised remote, the hover card and Line Details offer to open the commit in your browser. That only happens when you click, and credentials in remote URLs are never used or shown.

---

## Usage

| What you want | How |
|---|---|
| See who changed a line | Click the line |
| More details | Hover the end of the line, or run **WhoDidThis: Show Current Line Details** (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd> <kbd>Shift</kbd>+<kbd>B</kbd>) |
| Turn the inline text on/off | **WhoDidThis: Toggle Inline Blame** (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd> <kbd>B</kbd>) |
| See the change | **View Changes** in the hover, or **WhoDidThis: View Changes** |
| Earlier changes to this line | **Line History** in the hover, or **WhoDidThis: Line History** |
| File history | **File History** in the hover, or **WhoDidThis: View File History** |
| Who touched a block | Select lines → right-click → **Who Else Touched This?** |

### Commands
All commands are in the Command Palette under **WhoDidThis**:

- Toggle Inline Blame
- Change Inline Display Mode
- Show Current Line Details
- View Changes
- Line History
- View File History
- Who Else Touched This?
- Copy Commit Hash
- Copy Commit Message
- Copy Author Name
- Copy Author Email
- Copy Commit Information
- Open Commit on Remote

### Keyboard shortcuts

| Command | Windows / Linux | macOS |
|---|---|---|
| Toggle Inline Blame | <kbd>Ctrl+K</kbd> <kbd>B</kbd> | <kbd>Cmd+K</kbd> <kbd>B</kbd> |
| Show Current Line Details | <kbd>Ctrl+K</kbd> <kbd>Shift+B</kbd> | <kbd>Cmd+K</kbd> <kbd>Shift+B</kbd> |

These were checked against VS Code's default keymap. Every command can be given your own shortcut in **Preferences: Open Keyboard Shortcuts**: search for `whodidthis`. For example:

```jsonc
// keybindings.json
{ "key": "ctrl+alt+h", "command": "whodidthis.viewFileHistory" },
{ "key": "ctrl+alt+d", "command": "whodidthis.viewChanges" },
{ "key": "ctrl+alt+u", "command": "whodidthis.whoElseTouchedThis", "when": "editorHasSelection" }
```

## Settings

| Setting | Default | Description |
|---|---|---|
| `whodidthis.inlineBlame.enabled` | `true` | Show the annotation on the current line. Hover and commands keep working when off. |
| `whodidthis.inlineBlame.displayMode` | `standard` | `minimal` (`John · 3 days ago`), `standard` (adds the message), or `detailed` (adds the short hash). |
| `whodidthis.showYouForMyChanges` | `true` | Show **You** for your own changes. |
| `whodidthis.maxMessageLength` | `50` | Longest inline message before it's shortened at a word boundary. |
| `whodidthis.dateFormat` | `relative` | `relative` ("3 days ago") or `absolute` (your locale's date). The hover always shows both. |
| `whodidthis.ignoreWhitespace` | `false` | Skip whitespace-only changes when finding who last changed a line. |

The annotation colour follows your theme. To change it, set `whodidthis.annotationForeground` in `workbench.colorCustomizations`.

## Works alongside other tools
WhoDidThis hides its own inline text so you never see two annotations on one line when any of these is already on:
- VS Code's built-in inline blame (`git.blame.editorDecoration.enabled`)
- GitLens current-line blame
- Git Blame's inline message

Hover details, commands, history and **Who Else Touched This?** keep working. WhoDidThis never changes your settings or other extensions' settings. **Show Current Line Details** tells you when the inline text is hidden for this reason.

**How does this differ from VS Code's built-in blame?** VS Code shows blame in the status bar, and has an inline option that is off by default. WhoDidThis adds:
- inline blame on by default
- attribution that is correct for unsaved edits
- **You** for your own changes
- a diff that opens on your line
- searchable file history
- **Who Else Touched This?**

## Privacy
WhoDidThis runs `git` locally and reads only what Git already has. It:
- collects **no telemetry**
- makes **no network requests**
- sends nothing anywhere
- opens a browser only when you click an **Open on …** action

See [PRIVACY.md](PRIVACY.md).

## Performance
- `activate()` takes about 1 ms and runs no Git commands.
- Each file is blamed once per version. After that, moving the cursor is a lookup in memory, with no Git process.
- Requests are debounced, duplicate requests are merged, and work for files you've left is cancelled.
- Caches are bounded (30 files), so memory stays small. Files over 5 MB are skipped.

| Measurement | Result |
|---|---|
| Activation | about 1 ms |
| Line lookup after the first blame of a file | about 0.3 µs |
| First blame of a typical file (200 lines) | 11–15 ms |
| First blame of a 20,000-line file changed by 2,000 commits (worst case) | about 1.6 s, once per file version |
| One Line History step in that file | about 0.27 s |
| Git processes during 200 cursor moves on blamed lines | 0 |

Measured on an Apple M2 (16 GB, Git 2.47) in December 2026, with synthetic repositories. Real repositories vary. Run `npm run bench` to measure on your machine.

## Troubleshooting

**Nothing appears.**
- Check that the file is in a Git repository and saved to disk.
- Check that **WhoDidThis: Toggle Inline Blame** is on.
- Check that another inline blame isn't already on (see above).
- WhoDidThis is disabled in Restricted Mode, because Git can run programs that a repository configures. Trust the workspace to enable it.

**"Git was not found."** Install Git, or set `git.path` in your settings to your Git executable.

**A line shows the wrong person after a rebase or reset done outside VS Code.** Switch away and back to the file. WhoDidThis refreshes when HEAD changes and when the window regains focus.

**Logs.** See **Output → WhoDidThis**. Expected conditions are never shown as notifications.

## Known limitations
- **Remotes:** only github.com, gitlab.com, bitbucket.org and Azure DevOps are recognised. Self-hosted GitHub Enterprise and GitLab instances are not yet supported. Opening a commit that was never pushed shows the provider's "not found" page.
- **Large files:** very large files with long histories can take a second or two to blame the first time; after that every line is instant. Files over 5 MB are skipped.
- **Encodings:** View Changes shows file contents as UTF-8.
- **Line History** follows a line by its position in each change. A line that was moved to a different place in the file (cut and paste) shows as first appearing where it was pasted. For a file with unsaved edits, earlier positions are based on the saved file.
- **Untracked files** count as uncommitted changes. Files ignored by `.gitignore` show nothing.
- **Workspaces:** Restricted Mode and virtual workspaces (for example github.dev) are not supported.

## Feedback
Found a problem or have an idea? Please [open an issue](https://github.com/gimnathperera/whodidthis/issues). See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup.

## License
[MIT](LICENSE)
