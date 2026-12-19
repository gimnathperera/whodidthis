import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as vscode from 'vscode';
import type { WhoDidThisApi } from '../../src/extension';
import { ALICE, Author, BOB, CAROL } from '../helpers/tempRepo';

const EXTENSION_ID = 'gimnathperera.whodidthis';
const workspaceRoot = process.env.WHODIDTHIS_TEST_WORKSPACE as string;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(fn: () => T | undefined | Promise<T | undefined>, what: string, timeout = 10000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value !== undefined && value !== false) return value as T;
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${what}`);
    await sleep(50);
  }
}

/** A repository inside the test workspace, so the built-in Git extension tracks it too. */
class Repo {
  private clock = Date.UTC(2026, 0, 1, 12) / 1000;
  constructor(readonly root: string) {
    fs.mkdirSync(root, { recursive: true });
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'user.name', ALICE.name);
    this.git('config', 'user.email', ALICE.email);
    this.git('config', 'commit.gpgsign', 'false');
  }
  git(...args: string[]): string {
    return execFileSync('git', args, { cwd: this.root, encoding: 'utf8' });
  }
  write(rel: string, content: string): string {
    const file = path.join(this.root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  }
  commit(message: string, author: Author): string {
    this.clock += 3600;
    const date = `${this.clock} +0000`;
    this.git('add', '-A');
    execFileSync('git', ['commit', '-q', '-m', message], {
      cwd: this.root,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: author.name,
        GIT_COMMITTER_EMAIL: author.email,
        GIT_COMMITTER_DATE: date,
      },
    });
    return this.git('rev-parse', 'HEAD').trim();
  }
}

async function open(file: string, line = 0): Promise<vscode.TextEditor> {
  const document = await vscode.workspace.openTextDocument(file);
  const editor = await vscode.window.showTextDocument(document, { preview: false });
  editor.selection = new vscode.Selection(line, 0, line, 0);
  return editor;
}

function moveTo(editor: vscode.TextEditor, line: number): void {
  editor.selection = new vscode.Selection(line, 0, line, 0);
}

/**
 * Presses Enter in the open Quick Pick every 400 ms until a diff editor opens, instead of
 * guessing how long each Quick Pick takes to appear. Enter with no Quick Pick open does nothing.
 */
async function acceptUntilDiff(what: string): Promise<vscode.TabInputTextDiff> {
  let lastAccept = 0;
  try {
    return await waitFor(async () => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      if (input instanceof vscode.TabInputTextDiff) return input;
      if (Date.now() - lastAccept > 400) {
        lastAccept = Date.now();
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      }
      return undefined;
    }, what, 20000);
  } catch (error) {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    const kind = (tab?.input as object | undefined)?.constructor?.name ?? 'none';
    throw new Error(`${(error as Error).message}; active tab: "${tab?.label ?? 'none'}" (${kind})`);
  }
}

async function closeAll(): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}

describe('WhoDidThis in VS Code', function () {
  this.timeout(60000);
  let api: WhoDidThisApi;
  let repo: Repo;
  let shas: { add: string; bob: string; carol: string };
  let file: string;

  before(async () => {
    assert.ok(workspaceRoot, 'WHODIDTHIS_TEST_WORKSPACE is set');
    repo = new Repo(path.join(workspaceRoot, 'project'));
    file = repo.write('src/app file.ts', 'const a = 1;\nconst b = 2;\n\nconst c = 3;\nconst d = 4;\n');
    const add = repo.commit('Add app', ALICE);
    repo.write('src/app file.ts', 'const a = 1;\nconst b = 20;\n\nconst c = 3;\nconst d = 4;\n');
    const bob = repo.commit('Fix discount calculation for premium users\n\nCorrected the logic when\nmultiple discounts apply.', BOB);
    repo.write('src/app file.ts', 'const a = 1;\nconst b = 20;\n\nconst c = 30;\nconst d = 4;\n');
    const carol = repo.commit('Tune c [see](command:workbench.action.quit) $(alert)', CAROL);
    shas = { add, bob, carol };

    const extension = vscode.extensions.getExtension<WhoDidThisApi>(EXTENSION_ID);
    assert.ok(extension, 'extension is installed');
    // Reopening a closed file would otherwise restore its old cursor position after
    // the test has moved the cursor, making cursor-dependent tests timing-sensitive.
    await vscode.workspace.getConfiguration('workbench.editor').update('restoreViewState', false, vscode.ConfigurationTarget.Global);
    api = await extension.activate();
    await api.ready;
  });

  afterEach(async () => {
    await vscode.workspace.getConfiguration('whodidthis').update('inlineBlame.displayMode', undefined, vscode.ConfigurationTarget.Global);
    await vscode.workspace.getConfiguration('whodidthis').update('showYouForMyChanges', undefined, vscode.ConfigurationTarget.Global);
    await closeAll();
  });

  it('activates quickly without running Git', () => {
    assert.ok(api.activationMs < 50, `activation took ${api.activationMs.toFixed(1)} ms`);
    console.log(`      activation: ${api.activationMs.toFixed(1)} ms`);
  });

  it('shows the current line author, time and message inline', async () => {
    const editor = await open(file, 1);
    // The editor opens on line 0, so wait for the annotation to reach line 1.
    const text = await waitFor(
      () => (api.inline.isAnnotated(editor.document, 1) ? api.inline.renderedText : undefined),
      'inline annotation on line 2',
    );
    assert.match(text, /^Bob Smith · .+ ago · Fix discount calculation for premium users$/);
    assert.ok(api.inline.isAnnotated(editor.document, 1));

    moveTo(editor, 3);
    await waitFor(() => (api.inline.isAnnotated(editor.document, 3) ? true : undefined), 'annotation to move');
    assert.match(api.inline.renderedText ?? '', /^Carol Jones · /);
    assert.equal(api.inline.isAnnotated(editor.document, 1), false);
  });

  it('shows nothing on empty lines', async () => {
    const editor = await open(file, 1);
    await waitFor(() => (api.inline.isAnnotated(editor.document, 1) ? true : undefined), 'annotation on line 2');
    moveTo(editor, 2);
    await waitFor(() => (api.inline.renderedText === undefined ? true : undefined), 'annotation hidden on the empty line');
    await sleep(300);
    assert.equal(editor.selection.active.line, 2, 'cursor stayed on the empty line');
    assert.equal(api.inline.renderedText, undefined);
  });

  it('shows "You" for the configured identity, and can turn that off', async () => {
    const editor = await open(file, 0);
    assert.equal(await waitFor(() => api.inline.renderedText, 'annotation').then((t) => t.startsWith('You · ')), true);
    await vscode.workspace.getConfiguration('whodidthis').update('showYouForMyChanges', false, vscode.ConfigurationTarget.Global);
    moveTo(editor, 1);
    moveTo(editor, 0);
    await waitFor(() => (api.inline.renderedText?.startsWith('Alice Doe · ') ? true : undefined), 'author name');
  });

  it('supports the three display modes', async () => {
    const editor = await open(file, 1);
    const cfg = () => vscode.workspace.getConfiguration('whodidthis');
    await cfg().update('inlineBlame.displayMode', 'minimal', vscode.ConfigurationTarget.Global);
    await waitFor(() => (/^Bob Smith · [^·]+$/.test(api.inline.renderedText ?? '') ? true : undefined), 'minimal');
    await cfg().update('inlineBlame.displayMode', 'detailed', vscode.ConfigurationTarget.Global);
    await waitFor(
      () => (api.inline.renderedText?.includes(` · ${shas.bob.slice(0, 7)} · Fix discount`) ? true : undefined),
      'detailed',
    );
    void editor;
  });

  it('attributes unsaved edits as uncommitted and hides the annotation while typing', async () => {
    const editor = await open(file, 4);
    await waitFor(() => (api.inline.isAnnotated(editor.document, 4) ? true : undefined), 'annotation on the opened line');
    await editor.edit((b) => b.insert(new vscode.Position(4, 0), '// edited '));
    assert.equal(api.inline.renderedText, undefined, 'hidden while typing');
    const text = await waitFor(() => api.inline.renderedText, 'annotation after typing', 5000);
    assert.equal(text, 'You · Uncommitted changes');
    const context = await api.resolver.resolve(editor.document, 0);
    assert.ok(typeof context !== 'string' && !context.blame.commit.uncommitted, 'unchanged lines keep their commit');
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  it('shows a hover card with escaped commit text and allow-listed actions', async () => {
    const editor = await open(file, 3);
    await waitFor(() => (api.inline.isAnnotated(editor.document, 3) ? true : undefined), 'annotation on the opened line');
    const end = editor.document.lineAt(3).range.end;
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', editor.document.uri, end);
    const ours = hovers
      .flatMap((h) => h.contents)
      .map((c) => (typeof c === 'string' ? c : 'value' in c ? c.value : ''))
      .find((v) => v.includes('whodidthis.'));
    assert.ok(ours, 'hover provided');
    assert.ok(ours.includes('Carol Jones'));
    assert.ok(ours.includes('whodidthis.viewLineHistory'), 'Line History link');
    assert.ok(!ours.includes('](command:workbench'), 'commit message link is escaped');
    assert.ok(ours.includes('\\$\\(alert\\)') || ours.includes('\\$(alert'), 'theme icon in message is escaped');
    assert.ok(ours.includes('command:whodidthis.viewChanges'));

    const mid = new vscode.Position(3, 2);
    const inCode = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', editor.document.uri, mid);
    assert.ok(!inCode.some((h) => h.contents.some((c) => typeof c !== 'string' && 'value' in c && c.value.includes('whodidthis.'))));
  });

  it('copies commit details to the clipboard', async () => {
    await open(file, 1);
    await vscode.commands.executeCommand('whodidthis.copyCommitHash');
    assert.equal(await vscode.env.clipboard.readText(), shas.bob);
    await vscode.commands.executeCommand('whodidthis.copyAuthorName');
    assert.equal(await vscode.env.clipboard.readText(), BOB.name);
    await vscode.commands.executeCommand('whodidthis.copyAuthorEmail');
    assert.equal(await vscode.env.clipboard.readText(), BOB.email);
    await vscode.commands.executeCommand('whodidthis.copyCommitMessage');
    assert.equal(
      await vscode.env.clipboard.readText(),
      'Fix discount calculation for premium users\n\nCorrected the logic when\nmultiple discounts apply.',
    );
    await vscode.commands.executeCommand('whodidthis.copyCommitInfo');
    assert.match(await vscode.env.clipboard.readText(), new RegExp(`^commit ${shas.bob}\\nAuthor: Bob Smith <bob@example.com>`));
  });

  it('accepts hover-link arguments for another line', async () => {
    const editor = await open(file, 0);
    await vscode.commands.executeCommand('whodidthis.copyCommitHash', { uri: editor.document.uri.toString(), line: 3 });
    assert.equal(await vscode.env.clipboard.readText(), shas.carol);
  });

  it('opens View Changes as a native diff at the changed line, without touching the working tree', async () => {
    const before = fs.readFileSync(file, 'utf8');
    await open(file, 1);
    await vscode.commands.executeCommand('whodidthis.viewChanges');
    const tab = await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputTextDiff ? input : undefined;
    }, 'diff tab');
    assert.equal(tab.original.scheme, 'whodidthis');
    assert.equal(tab.modified.scheme, 'whodidthis');
    const left = await vscode.workspace.openTextDocument(tab.original);
    const right = await vscode.workspace.openTextDocument(tab.modified);
    assert.equal(left.lineAt(1).text, 'const b = 2;');
    assert.equal(right.lineAt(1).text, 'const b = 20;');
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 1);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(repo.git('rev-parse', 'HEAD').trim(), shas.carol);
  });

  it('diffs the first commit against an empty document', async () => {
    await open(file, 0);
    await vscode.commands.executeCommand('whodidthis.viewChanges');
    const tab = await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputTextDiff ? input : undefined;
    }, 'diff tab');
    assert.equal((await vscode.workspace.openTextDocument(tab.original)).getText(), '');
  });

  it('compares uncommitted lines with HEAD', async () => {
    const editor = await open(file, 0);
    await editor.edit((b) => b.insert(new vscode.Position(0, 0), '// x '));
    await vscode.commands.executeCommand('whodidthis.viewChanges');
    const tab = await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputTextDiff ? input : undefined;
    }, 'diff tab');
    assert.equal(tab.modified.toString(), editor.document.uri.toString());
    assert.equal((await vscode.workspace.openTextDocument(tab.original)).lineAt(0).text, 'const a = 1;');
    await vscode.window.showTextDocument(editor.document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  it('opens Line History and shows the selected change', async () => {
    const editor = await open(file, 3);
    await waitFor(() => (api.inline.isAnnotated(editor.document, 3) ? true : undefined), 'annotation on the opened line');
    void vscode.commands.executeCommand('whodidthis.viewLineHistory');
    try {
      // The first entry is Carol's change to this line.
      const tab = await acceptUntilDiff('line history diff');
      assert.equal(tab.modified.scheme, 'whodidthis');
      assert.equal((JSON.parse(tab.modified.query) as { ref: string }).ref, shas.carol);
      const right = await vscode.workspace.openTextDocument(tab.modified);
      assert.equal(right.lineAt(3).text, 'const c = 30;');
    } finally {
      // Line History stays open while diffs are shown.
      await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    }
  });

  it('opens file history and the selected commit', async () => {
    await open(file, 0);
    void vscode.commands.executeCommand('whodidthis.viewFileHistory');
    const tab = await acceptUntilDiff('history diff');
    const right = await vscode.workspace.openTextDocument(tab.modified);
    assert.equal(right.lineAt(3).text, 'const c = 30;');
  });

  it('summarises who last changed a selection', async () => {
    const editor = await open(file, 0);
    editor.selection = new vscode.Selection(0, 0, 4, 5);
    void vscode.commands.executeCommand('whodidthis.whoElseTouchedThis');
    // Accepts the first contributor, then their first change.
    const tab = await acceptUntilDiff('contributor diff');
    assert.equal(tab.modified.scheme, 'whodidthis');
  });

  it('refreshes attribution after a new commit and a branch switch', async () => {
    const editor = await open(file, 0);
    await waitFor(() => (api.inline.renderedText?.startsWith('You') ? true : undefined), 'annotation');
    // Nudge the cursor at most once a second: moving it more often than the 80 ms
    // debounce would keep postponing the fresh blame this test is waiting for.
    const annotatedWith = (prefix: string) => {
      let lastNudge = Date.now();
      return () => {
        if (Date.now() - lastNudge > 1000) {
          lastNudge = Date.now();
          moveTo(editor, 1);
          moveTo(editor, 0);
        }
        return api.inline.isAnnotated(editor.document, 0) && api.inline.renderedText?.startsWith(prefix) ? true : undefined;
      };
    };
    repo.git('checkout', '-q', '-b', 'feature');
    repo.write('src/app file.ts', 'const a = 100;\nconst b = 20;\n\nconst c = 30;\nconst d = 4;\n');
    repo.commit('Feature change', CAROL);
    await waitFor(annotatedWith('Carol Jones · '), 'attribution after commit', 30000);
    repo.git('checkout', '-q', 'main');
    await waitFor(annotatedWith('You · '), 'attribution after checkout', 30000);
  });

  it('treats untracked files as uncommitted and ignores ignored files', async () => {
    const untracked = repo.write('untracked.ts', 'hello\n');
    await open(untracked, 0);
    assert.equal(await waitFor(() => api.inline.renderedText, 'untracked annotation'), 'You · Uncommitted changes');
    repo.write('.gitignore', 'build/\n');
    const ignored = repo.write('build/out.js', 'x\n');
    const editor = await open(ignored, 0);
    await sleep(500);
    assert.equal(api.inline.renderedText, undefined);
    assert.equal(await api.resolver.resolve(editor.document, 0), 'ignored');
  });

  it('does nothing outside a repository', async () => {
    const outside = path.join(workspaceRoot, 'not-a-repo.txt');
    fs.writeFileSync(outside, 'plain\n');
    const editor = await open(outside, 0);
    await sleep(400);
    assert.equal(api.inline.renderedText, undefined);
    assert.equal(await api.resolver.resolve(editor.document, 0), 'noRepo');
  });

  it("steps aside when VS Code's inline blame is on, and never changes that setting", async () => {
    const git = vscode.workspace.getConfiguration('git');
    try {
      await git.update('blame.editorDecoration.enabled', true, vscode.ConfigurationTarget.Global);
      await waitFor(() => (api.inline.suppression === 'native' ? true : undefined), 'suppression');
      await open(file, 1);
      await sleep(400);
      assert.equal(api.inline.renderedText, undefined);
      // Commands keep working.
      await vscode.commands.executeCommand('whodidthis.copyCommitHash');
      assert.equal(await vscode.env.clipboard.readText(), shas.bob);
    } finally {
      await git.update('blame.editorDecoration.enabled', undefined, vscode.ConfigurationTarget.Global);
    }
    await waitFor(() => (api.inline.suppression === undefined ? true : undefined), 'suppression cleared');
  });

  it('toggles inline blame', async () => {
    await open(file, 1);
    await waitFor(() => api.inline.renderedText, 'annotation');
    await vscode.commands.executeCommand('whodidthis.toggleInlineBlame');
    await waitFor(() => (api.inline.renderedText === undefined ? true : undefined), 'hidden');
    await vscode.commands.executeCommand('whodidthis.toggleInlineBlame');
    await waitFor(() => api.inline.renderedText, 'shown again');
    await vscode.workspace.getConfiguration('whodidthis').update('inlineBlame.enabled', undefined, vscode.ConfigurationTarget.Global);
  });

  it('fails gracefully when Git is unavailable', async () => {
    const runner = api.service.runner;
    const realPath = runner.getGitPath();
    try {
      runner.setGitPath(path.join(workspaceRoot, 'no-such-git'));
      api.service.invalidateAll();
      api.resolver.reset();
      const editor = await open(file, 1);
      await sleep(500);
      assert.equal(api.inline.renderedText, undefined);
      await assert.rejects(api.resolver.resolve(editor.document, 1));
    } finally {
      runner.setGitPath(realPath);
      api.service.invalidateAll();
      api.resolver.reset();
    }
  });

  it('does not run Git again for cached lines during rapid cursor movement', async () => {
    const editor = await open(file, 0);
    await waitFor(() => api.inline.renderedText, 'annotation');
    await api.resolver.resolve(editor.document, 0);
    const before = api.service.stats.processes;
    const started = performance.now();
    for (let i = 0; i < 200; i++) moveTo(editor, i % 5);
    await sleep(300);
    const elapsed = performance.now() - started - 300;
    assert.equal(api.service.stats.processes, before, 'no new Git processes');
    console.log(`      200 cursor moves: ${elapsed.toFixed(1)} ms, ${api.service.stats.processes - before} git processes`);
  });

  it('dumps default keybindings when asked', async function () {
    const out = process.env.WHODIDTHIS_DUMP_KEYBINDINGS;
    if (!out) this.skip();
    await vscode.commands.executeCommand('workbench.action.openDefaultKeybindingsFile');
    const text = await waitFor(() => vscode.window.activeTextEditor?.document.getText(), 'default keybindings');
    fs.writeFileSync(out as string, text);
  });
});
