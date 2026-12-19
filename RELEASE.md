# Releasing WhoDidThis

Nothing in this repository publishes automatically. Each step below is run by a maintainer.

## 1. Before the first release
- [ ] Create a Marketplace publisher at <https://marketplace.visualstudio.com/manage> and replace the placeholder `"publisher": "whodidthis-dev"` in `package.json`. The extension ID becomes `<publisher>.whodidthis`. Also update `EXTENSION_ID` in `test/integration/extension.test.ts`.
- [ ] Add `"repository"`, `"bugs"` and `"homepage"` fields to `package.json` once the source is hosted. Then turn the plain-text file mentions in `README.md` (PRIVACY, BENCHMARKS, CONTRIBUTING, LICENSE) back into links.
- [ ] Record the demo GIF (storyboard below), add it to the README via an https URL, and add screenshots of the hover card in a dark and a light theme.
- [ ] Optional: also publish to Open VSX for VSCodium, Cursor and other editors (`npx ovsx publish`).

## 2. Release checklist
- [ ] `npm ci`
- [ ] `npm run typecheck && npm run lint`
- [ ] `npm run test:unit`
- [ ] `npm run test:integration`
- [ ] `npm run bench`, and update `BENCHMARKS.md` if the numbers changed noticeably
- [ ] Update the version in `package.json` and the date and notes in `CHANGELOG.md`
- [ ] `npx vsce package --allow-missing-repository` (drop the flag once `repository` is set)
- [ ] Check the package contents: `npx vsce ls`. It should contain only `dist/extension.js`, `media/icon.png`, `package.json`, `README.md`, `CHANGELOG.md`, `LICENSE` and `PRIVACY.md`.
- [ ] Install the VSIX into a clean profile and run the manual checks below:
  ```bash
  code --user-data-dir /tmp/wdt-profile --extensions-dir /tmp/wdt-ext --install-extension whodidthis-<version>.vsix
  code --user-data-dir /tmp/wdt-profile --extensions-dir /tmp/wdt-ext <some-repo>
  ```
- [ ] Tag the release: `git tag v<version>`

## 3. Publish
```bash
npx vsce login <publisher>          # needs an Azure DevOps Personal Access Token with Marketplace (Manage) scope
npx vsce publish                    # or: npx vsce publish --packagePath whodidthis-<version>.vsix
```
After publishing, the listing appears within a few minutes. Check the README rendering, icon, categories and keywords on the Marketplace page.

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
