import * as vscode from 'vscode';
import type { LineContext, LineResolver, Unavailable } from './lineResolver';
import { GitError } from './git/gitRunner';
import { commitUrl } from './git/remotes';
import type { CommitDetails } from './git/logParser';
import { DisplayMode, capitalize, formatLongDateTime, formatRelative, noIcons, shortSha } from './ui/format';
import { viewLineChanges } from './ui/diff';
import { showFileHistory } from './ui/fileHistory';
import { showLineHistory } from './ui/lineHistory';
import { showContributors } from './ui/contributors';
import type { LineArg } from './ui/hoverProvider';
import type { InlineAnnotation } from './ui/inlineAnnotation';
import { Settings, describeCoexistence, updateSetting } from './config';
import type { Logger } from './logger';

const UNAVAILABLE_MESSAGES: Record<Unavailable, string> = {
  notFile: 'WhoDidThis works with files saved on disk.',
  noRepo: 'This file is not in a Git repository.',
  ignored: 'This file is ignored by Git.',
  tooLarge: 'This file is too large for WhoDidThis.',
  noBlame: 'No Git information is available for this line.',
};

function isLineArg(value: unknown): value is LineArg {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as LineArg).uri === 'string' &&
    typeof (value as LineArg).line === 'number'
  );
}

function notify(message: string): void {
  void vscode.window.showInformationMessage(`WhoDidThis: ${message}`);
}

function confirm(message: string): void {
  vscode.window.setStatusBarMessage(`$(check) ${message}`, 2500);
}

export interface CommandDeps {
  resolver: LineResolver;
  inline: InlineAnnotation;
  settings: () => Settings;
  log: Logger;
}

export function registerCommands(deps: CommandDeps): vscode.Disposable[] {
  const { resolver, inline, settings, log } = deps;
  const service = resolver.service;

  /** The line a command acts on: from a hover link, or the active editor's cursor. */
  async function target(arg: unknown): Promise<LineContext | undefined> {
    let document: vscode.TextDocument;
    let line: number;
    if (isLineArg(arg)) {
      document = await vscode.workspace.openTextDocument(vscode.Uri.parse(arg.uri, true));
      line = arg.line;
    } else {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        notify('Open a file to see who changed it.');
        return undefined;
      }
      document = editor.document;
      line = editor.selection.active.line;
    }
    try {
      const result = await resolver.resolve(document, line);
      if (typeof result === 'string') {
        notify(UNAVAILABLE_MESSAGES[result]);
        return undefined;
      }
      return result;
    } catch (error) {
      log.errorOnce(error);
      notify(
        error instanceof GitError && error.kind === 'notFound'
          ? 'Git was not found. Install Git or set "git.path" in your settings.'
          : `Git failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return undefined;
    }
  }

  async function details(context: LineContext): Promise<CommitDetails | undefined> {
    return service.commitDetails(context.repo.root, context.blame.commit.sha);
  }

  function committedOnly(context: LineContext): boolean {
    if (context.blame.commit.uncommitted) {
      notify('This line has uncommitted changes.');
      return false;
    }
    return true;
  }

  const copy = (fn: (c: LineContext, d: CommitDetails | undefined) => string, label: string) => async (arg?: unknown) => {
    const context = await target(arg);
    if (!context || !committedOnly(context)) return;
    const text = fn(context, await details(context));
    await vscode.env.clipboard.writeText(text);
    confirm(`Copied ${label}`);
  };

  const fullMessage = (c: LineContext, d: CommitDetails | undefined) =>
    d ? [d.subject, d.body].filter(Boolean).join('\n\n') : c.blame.commit.summary;

  const commitInfo = (c: LineContext, d: CommitDetails | undefined) => {
    const commit = c.blame.commit;
    const message = fullMessage(c, d)
      .split('\n')
      .map((l) => (l ? `    ${l}` : ''))
      .join('\n');
    return [
      `commit ${commit.sha}`,
      `Author: ${commit.author} <${commit.authorEmail}>`,
      `Date:   ${formatLongDateTime(commit.authorTime)}`,
      `File:   ${c.blame.line.filename}:${c.blame.line.origLine}`,
      '',
      message,
    ].join('\n');
  };

  async function openOnRemote(context: LineContext): Promise<void> {
    if (!committedOnly(context)) return;
    const remote = await service.remote(context.repo.root);
    const url = remote ? commitUrl(remote.remote, context.blame.commit.sha) : undefined;
    if (!remote || !url) {
      notify('No GitHub, GitLab, Bitbucket or Azure DevOps remote was found for this repository.');
      return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(url, true));
  }

  async function fileHistory(context: { repo: LineContext['repo'] }): Promise<void> {
    await showFileHistory(service, context.repo, resolver.identity(context.repo.root), settings());
  }

  async function lineHistory(context: LineContext): Promise<void> {
    await showLineHistory(service, context, resolver.identity(context.repo.root), settings());
  }

  async function lineDetails(arg?: unknown): Promise<void> {
    const context = await target(arg);
    if (!context) return;
    const { commit } = context.blame;
    const [d, remote] = await Promise.all([
      details(context),
      commit.uncommitted ? Promise.resolve(undefined) : service.remote(context.repo.root),
    ]);
    type Action = vscode.QuickPickItem & { run?: () => unknown };
    const items: Action[] = [];
    const cmd = (id: string) => () => vscode.commands.executeCommand(id, { uri: context.document.uri.toString(), line: context.line });

    if (commit.uncommitted) {
      items.push(
        { label: '$(diff) Compare with HEAD', detail: 'See how this line differs from the last commit', run: () => viewLineChanges(service, context) },
        { label: '$(versions) Line History', detail: 'Step back through earlier changes to this line', run: () => lineHistory(context) },
        { label: '$(history) View File History', run: () => fileHistory(context) },
      );
    } else {
      const who = context.authorLabel === 'You' ? `You (${commit.author})` : context.authorLabel;
      items.push(
        {
          label: `$(git-commit) ${noIcons(d?.subject || commit.summary || '(no message)')}`,
          description: shortSha(commit.sha),
          detail: noIcons(`${who} · ${capitalize(formatRelative(commit.authorTime))} · ${formatLongDateTime(commit.authorTime)}`),
          run: () => viewLineChanges(service, context),
        },
        { label: '', kind: vscode.QuickPickItemKind.Separator },
        { label: '$(diff) View Changes', description: 'Compare with the previous version', run: () => viewLineChanges(service, context) },
        { label: '$(versions) Line History', description: 'Step back through earlier changes to this line', run: () => lineHistory(context) },
        { label: '$(history) View File History', run: () => fileHistory(context) },
      );
      if (remote && commitUrl(remote.remote, commit.sha)) {
        items.push({
          label: `${remote.remote.provider === 'GitHub' ? '$(github)' : '$(link-external)'} Open Commit on ${remote.remote.provider}`,
          description: remote.name,
          run: () => openOnRemote(context),
        });
      }
      items.push(
        { label: 'Copy', kind: vscode.QuickPickItemKind.Separator },
        { label: '$(copy) Copy Commit Hash', description: shortSha(commit.sha), run: cmd('whodidthis.copyCommitHash') },
        { label: '$(copy) Copy Commit Message', run: cmd('whodidthis.copyCommitMessage') },
        { label: '$(person) Copy Author Name', description: noIcons(commit.author), run: cmd('whodidthis.copyAuthorName') },
        { label: '$(mail) Copy Author Email', description: noIcons(commit.authorEmail), run: cmd('whodidthis.copyAuthorEmail') },
        { label: '$(clippy) Copy Commit Information', run: cmd('whodidthis.copyCommitInfo') },
      );
    }

    const pick = vscode.window.createQuickPick<Action>();
    pick.title = commit.uncommitted
      ? `Line ${context.line + 1} · Uncommitted changes`
      : `Line ${context.line + 1} · ${noIcons(context.authorLabel)} · ${shortSha(commit.sha)}`;
    pick.placeholder = inline.suppression ? describeCoexistence(inline.suppression) : 'Choose an action';
    pick.items = items;
    pick.onDidAccept(async () => {
      const item = pick.selectedItems[0];
      pick.hide();
      await item?.run?.();
    });
    pick.onDidHide(() => pick.dispose());
    pick.show();
  }

  const register = (id: string, fn: (...args: unknown[]) => unknown) => vscode.commands.registerCommand(id, fn);

  return [
    register('whodidthis.toggleInlineBlame', async () => {
      const enabled = !settings().inlineEnabled;
      await updateSetting('inlineBlame.enabled', enabled);
      confirm(enabled ? 'Inline blame on' : 'Inline blame off');
      if (enabled && inline.suppression) notify(describeCoexistence(inline.suppression));
    }),
    register('whodidthis.changeDisplayMode', async () => {
      const current = settings().displayMode;
      const modes: Array<{ mode: DisplayMode; label: string; detail: string }> = [
        { mode: 'minimal', label: 'Minimal', detail: 'John Smith · 3 days ago' },
        { mode: 'standard', label: 'Standard', detail: 'John Smith · 3 days ago · Fix login validation' },
        { mode: 'detailed', label: 'Detailed', detail: 'John Smith · 3 days ago · a82fc12 · Fix login validation' },
      ];
      const picked = await vscode.window.showQuickPick(
        modes.map((m) => ({ ...m, description: m.mode === current ? 'Current' : '' })),
        { title: 'Inline Display Mode', placeHolder: 'How much should the inline annotation show?' },
      );
      if (picked) await updateSetting('inlineBlame.displayMode', picked.mode);
    }),
    register('whodidthis.showLineDetails', (arg) => lineDetails(arg)),
    register('whodidthis.viewChanges', async (arg) => {
      const context = await target(arg);
      if (context) await viewLineChanges(service, context);
    }),
    register('whodidthis.viewLineHistory', async (arg) => {
      const context = await target(arg);
      if (context) await lineHistory(context);
    }),
    register('whodidthis.viewFileHistory', async (arg) => {
      if (isLineArg(arg)) {
        const context = await target(arg);
        if (context) await fileHistory(context);
        return;
      }
      const editor = vscode.window.activeTextEditor;
      if (!editor) return notify('Open a file to see its history.');
      try {
        const repo = await resolver.repoFor(editor.document);
        if (!repo) return notify(UNAVAILABLE_MESSAGES.noRepo);
        await fileHistory({ repo });
      } catch (error) {
        log.errorOnce(error);
        notify(error instanceof Error ? error.message : String(error));
      }
    }),
    register('whodidthis.whoElseTouchedThis', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return notify('Select some lines first.');
      try {
        await showContributors(resolver, editor, settings());
      } catch (error) {
        log.errorOnce(error);
        notify(error instanceof Error ? error.message : String(error));
      }
    }),
    register('whodidthis.copyCommitHash', copy((c) => c.blame.commit.sha, 'commit hash')),
    register('whodidthis.copyCommitMessage', copy(fullMessage, 'commit message')),
    register('whodidthis.copyAuthorName', copy((c) => c.blame.commit.author, 'author name')),
    register('whodidthis.copyAuthorEmail', copy((c) => c.blame.commit.authorEmail, 'author email')),
    register('whodidthis.copyCommitInfo', copy(commitInfo, 'commit information')),
    register('whodidthis.openCommitOnRemote', async (arg) => {
      const context = await target(arg);
      if (context) await openOnRemote(context);
    }),
  ];
}
