import * as path from 'node:path';
import * as vscode from 'vscode';
import type { GitService, RepoInfo } from '../git/gitService';
import type { LogEntry } from '../git/logParser';
import { commitUrl } from '../git/remotes';
import { Identity, capitalize, formatRelative, isCurrentUser, noIcons, shortSha } from './format';
import { viewHistoryEntry } from './diff';
import type { Settings } from '../config';

const PAGE_SIZE = 50;

interface CommitItem extends vscode.QuickPickItem {
  entry: LogEntry;
}

interface MoreItem extends vscode.QuickPickItem {
  loadMore: true;
}

type Item = CommitItem | MoreItem | vscode.QuickPickItem;

const COPY_BUTTON: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('copy'), tooltip: 'Copy Commit Hash' };
const REMOTE_BUTTON: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('link-external'), tooltip: 'Open on Remote' };

/** A searchable, paged Quick Pick of a file's history. Follows renames. */
export async function showFileHistory(
  service: GitService,
  repo: RepoInfo,
  identity: Identity | undefined,
  settings: Settings,
): Promise<void> {
  const remote = await service.remote(repo.root);
  const pick = vscode.window.createQuickPick<Item>();
  pick.title = `History of ${path.posix.basename(repo.relPath)}`;
  pick.placeholder = 'Search commits by message, author or hash';
  pick.matchOnDescription = true;
  pick.matchOnDetail = true;
  pick.ignoreFocusOut = false;
  pick.busy = true;
  pick.show();

  const commits: CommitItem[] = [];
  let nextPath = repo.relPath;
  let hasMore = false;
  let loading = false;
  const controller = new AbortController();
  const now = Date.now();

  const toItem = (entry: LogEntry): CommitItem => {
    const who = settings.showYou && isCurrentUser(entry.author, entry.authorEmail, identity) ? 'You' : entry.author;
    const renamed = entry.status === 'R' && entry.previousPath ? ` · renamed from ${entry.previousPath}` : '';
    return {
      entry,
      label: noIcons(entry.subject || '(no message)'),
      detail: noIcons(`${who} · ${capitalize(formatRelative(entry.authorTime, now))} · ${shortSha(entry.sha)}${renamed}`),
      buttons: remote && commitUrl(remote.remote, entry.sha) ? [COPY_BUTTON, REMOTE_BUTTON] : [COPY_BUTTON],
    };
  };

  const refreshItems = (keepActive?: Item) => {
    const items: Item[] = [...commits];
    if (hasMore) {
      items.push({ label: '$(ellipsis) Load more…', alwaysShow: true, loadMore: true } as MoreItem);
    }
    if (commits.length === 0 && !hasMore) {
      items.push({ label: 'No committed history for this file', alwaysShow: true });
    }
    pick.items = items;
    if (keepActive && items.includes(keepActive)) pick.activeItems = [keepActive];
  };

  const loadPage = async () => {
    if (loading) return;
    loading = true;
    pick.busy = true;
    try {
      const page = await service.fileHistory(repo.root, repo.relPath, nextPath, commits.length, PAGE_SIZE, controller.signal);
      const firstNew = page.entries.length > 0 ? toItem(page.entries[0] as LogEntry) : undefined;
      if (firstNew) {
        commits.push(firstNew, ...page.entries.slice(1).map(toItem));
      }
      nextPath = page.nextPath;
      hasMore = page.hasMore;
      refreshItems(firstNew);
    } catch (error) {
      if (!controller.signal.aborted) {
        hasMore = false;
        refreshItems();
        void vscode.window.showWarningMessage(`WhoDidThis: Could not read the file history. ${error instanceof Error ? error.message : ''}`);
      }
    } finally {
      loading = false;
      pick.busy = false;
    }
  };

  await new Promise<void>((resolve) => {
    pick.onDidAccept(async () => {
      const item = pick.selectedItems[0];
      if (!item) return;
      if ('loadMore' in item) {
        await loadPage();
        return;
      }
      if ('entry' in item) {
        pick.hide();
        await viewHistoryEntry(repo.root, item.entry);
      }
    });
    pick.onDidTriggerItemButton(async (e) => {
      if (!('entry' in e.item)) return;
      const entry = e.item.entry;
      if (e.button === COPY_BUTTON) {
        await vscode.env.clipboard.writeText(entry.sha);
        vscode.window.setStatusBarMessage(`$(check) Copied ${shortSha(entry.sha)}`, 2500);
      } else if (e.button === REMOTE_BUTTON && remote) {
        const url = commitUrl(remote.remote, entry.sha);
        if (url) await vscode.env.openExternal(vscode.Uri.parse(url, true));
      }
    });
    pick.onDidHide(() => {
      controller.abort();
      pick.dispose();
      resolve();
    });
    void loadPage();
  });
}
