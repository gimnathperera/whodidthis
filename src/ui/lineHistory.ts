import * as path from 'node:path';
import * as vscode from 'vscode';
import type { BlameCommit, BlameLine } from '../git/blameParser';
import type { GitService, LineStep } from '../git/gitService';
import { commitUrl } from '../git/remotes';
import type { LineContext } from '../lineResolver';
import type { Settings } from '../config';
import { COPY_BUTTON, REMOTE_BUTTON } from './buttons';
import { viewCommitFile, viewLineChanges } from './diff';
import { Identity, capitalize, formatRelative, isCurrentUser, noIcons, shortSha, truncate } from './format';

/** Steps loaded at a time. Each step runs two short Git commands. */
export const STEPS_PER_LOAD = 5;
const MAX_TEXT = 120;

type Change = { line: BlameLine; commit: BlameCommit };

interface ChangeItem extends vscode.QuickPickItem {
  change: Change;
}
interface UncommittedItem extends vscode.QuickPickItem {
  uncommitted: true;
}
interface MoreItem extends vscode.QuickPickItem {
  loadMore: true;
}
type Item = ChangeItem | UncommittedItem | MoreItem | vscode.QuickPickItem;

type EndReason = Extract<LineStep, { kind: 'end' }>['reason'];

function lineDetail(lineNumber: number, text: string | undefined): string {
  const shown = text === undefined ? '' : text.trim() ? truncate(text, MAX_TEXT) : '(empty line)';
  return noIcons(shown ? `Line ${lineNumber}: ${shown}` : `Line ${lineNumber}`);
}

/** Text for the item that ends the list. */
export function endLabel(reason: EndReason, lastSha: string | undefined): { label: string; detail?: string } {
  const sha = lastSha ? shortSha(lastSha) : '';
  switch (reason) {
    case 'first':
      return { label: `$(circle-small-filled) This line first appeared in ${sha}`, detail: 'It was part of the file when the file was added.' };
    case 'added':
      return { label: `$(circle-small-filled) This line first appeared in ${sha}`, detail: 'That change added it to an existing file.' };
    case 'shallow':
      return { label: '$(warning) Earlier changes are not available', detail: 'This repository is a shallow clone without older history.' };
    case 'newUncommitted':
      return { label: '$(circle-small-filled) This is a new line', detail: 'It is not part of any commit yet.' };
  }
}

/**
 * A Quick Pick listing the changes to one line, newest first. Enter opens the selected
 * change's diff while the list stays open, so the history can be stepped through.
 */
export async function showLineHistory(
  service: GitService,
  context: LineContext,
  identity: Identity | undefined,
  settings: Settings,
): Promise<void> {
  const { repo, blame, document, line } = context;
  const remote = blame.commit.uncommitted ? undefined : await service.remote(repo.root);
  const now = Date.now();
  const controller = new AbortController();

  const pick = vscode.window.createQuickPick<Item>();
  pick.title = `History of Line ${line + 1} · ${path.posix.basename(repo.relPath)}`;
  pick.placeholder = 'Enter shows that change · Esc closes';
  pick.matchOnDescription = true;
  pick.matchOnDetail = true;
  pick.ignoreFocusOut = true;

  const who = (commit: BlameCommit) =>
    settings.showYou && isCurrentUser(commit.author, commit.authorEmail, identity) ? 'You' : commit.author;

  const changeItem = (change: Change): ChangeItem => {
    const { commit } = change;
    const hasRemote = remote && commitUrl(remote.remote, commit.sha);
    return {
      change,
      label: noIcons(commit.summary || '(no message)'),
      description: noIcons(`${who(commit)} · ${capitalize(formatRelative(commit.authorTime, now))} · ${shortSha(commit.sha)}`),
      detail: lineDetail(change.line.origLine, change.line.text),
      buttons: hasRemote ? [COPY_BUTTON, REMOTE_BUTTON] : [COPY_BUTTON],
    };
  };

  const entries: Array<ChangeItem | UncommittedItem> = [];
  let next: Change | 'workingTree' | undefined;
  let ending: vscode.QuickPickItem | undefined;
  let loading = false;

  if (blame.commit.uncommitted) {
    const note = document.isDirty ? ' · Earlier positions are based on the saved file' : '';
    entries.push({
      uncommitted: true,
      label: '$(edit) Uncommitted changes',
      description: settings.showYou ? 'You' : undefined,
      detail: lineDetail(line + 1, document.lineAt(line).text) + note,
    });
    next = 'workingTree';
  } else {
    const change: Change = { line: { ...blame.line, text: document.lineAt(line).text }, commit: blame.commit };
    entries.push(changeItem(change));
    next = change;
  }

  const refresh = () => {
    const active = pick.activeItems[0];
    const items: Item[] = [...entries];
    if (ending) items.push(ending);
    else if (next && !loading) items.push({ label: '$(ellipsis) Show earlier changes…', alwaysShow: true, loadMore: true } as MoreItem);
    pick.items = items;
    if (active && items.includes(active)) pick.activeItems = [active];
  };

  const lastSha = () => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry && 'change' in entry) return entry.change.commit.sha;
    }
    return undefined;
  };

  const load = async (count: number) => {
    if (loading || !next) return;
    loading = true;
    pick.busy = true;
    refresh();
    try {
      for (let i = 0; i < count && next; i++) {
        const from: Change | 'workingTree' = next;
        const step: LineStep =
          from === 'workingTree'
            ? await service.lineStepFromWorkingTree(repo.root, repo.relPath, line + 1, settings.ignoreWhitespace, controller.signal)
            : await service.lineStepBefore(repo.root, from, settings.ignoreWhitespace, controller.signal);
        if (controller.signal.aborted) return;
        if (step.kind === 'end') {
          next = undefined;
          ending = endLabel(step.reason, lastSha());
        } else {
          next = { line: step.line, commit: step.commit };
          entries.push(changeItem(next));
        }
        refresh();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      next = undefined;
      ending = {
        label: '$(warning) Could not read earlier changes',
        detail: noIcons(error instanceof Error ? truncate(error.message, MAX_TEXT) : String(error)),
      };
    } finally {
      loading = false;
      pick.busy = false;
      if (!controller.signal.aborted) refresh();
    }
  };

  refresh();
  pick.show();

  await new Promise<void>((resolve) => {
    pick.onDidAccept(async () => {
      const item = pick.selectedItems[0] ?? pick.activeItems[0];
      if (!item) return;
      if ('loadMore' in item) {
        await load(STEPS_PER_LOAD);
      } else if ('uncommitted' in item) {
        await viewLineChanges(service, context, { preserveFocus: true });
      } else if ('change' in item) {
        const { line: changed, commit } = (item as ChangeItem).change;
        await viewCommitFile(repo.root, commit.sha, changed.filename || repo.relPath, commit.previous, changed.origLine, {
          preserveFocus: true,
        });
      }
    });
    pick.onDidTriggerItemButton(async (e) => {
      if (!('change' in e.item)) return;
      const { commit } = (e.item as ChangeItem).change;
      if (e.button === COPY_BUTTON) {
        await vscode.env.clipboard.writeText(commit.sha);
        vscode.window.setStatusBarMessage(`$(check) Copied ${shortSha(commit.sha)}`, 2500);
      } else if (e.button === REMOTE_BUTTON && remote) {
        const url = commitUrl(remote.remote, commit.sha);
        if (url) await vscode.env.openExternal(vscode.Uri.parse(url, true));
      }
    });
    pick.onDidHide(() => {
      controller.abort();
      pick.dispose();
      resolve();
    });
    void load(STEPS_PER_LOAD);
  });
}
