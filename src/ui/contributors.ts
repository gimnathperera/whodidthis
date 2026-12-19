import * as vscode from 'vscode';
import type { LineResolver } from '../lineResolver';
import { lineBlame } from '../git/gitService';
import type { BlameCommit, BlameLine } from '../git/blameParser';
import { Contributor, ContributorCommit, formatLineRanges, summarizeContributors } from './contributorStats';
import { capitalize, formatRelative, isCurrentUser, noIcons, shortSha } from './format';
import { viewCommitFile, viewLineChanges } from './diff';
import type { Settings } from '../config';

interface ContributorItem extends vscode.QuickPickItem {
  contributor: Contributor;
}

interface CommitItem extends vscode.QuickPickItem {
  entry: ContributorCommit;
}

const COPY_BUTTON: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('copy'), tooltip: 'Copy Contributor' };

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Lines covered by the selections (0-based, inclusive), ignoring a trailing line selected only at column 0. */
export function selectedLineRange(editor: vscode.TextEditor): [number, number] | undefined {
  const nonEmpty = editor.selections.filter((s) => !s.isEmpty);
  if (nonEmpty.length === 0) return undefined;
  let start = Number.MAX_SAFE_INTEGER;
  let end = -1;
  for (const s of nonEmpty) {
    start = Math.min(start, s.start.line);
    const last = s.end.character === 0 && s.end.line > s.start.line ? s.end.line - 1 : s.end.line;
    end = Math.max(end, last);
  }
  return [start, end];
}

/**
 * "Who Else Touched This?": who made the most recent change to each selected line.
 * Runs only on request, from the cached blame where possible.
 */
export async function showContributors(resolver: LineResolver, editor: vscode.TextEditor, settings: Settings): Promise<void> {
  const document = editor.document;
  const selected = selectedLineRange(editor);
  const [startLine, endLine] = selected ?? [0, document.lineCount - 1];
  const result = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: 'WhoDidThis' },
    () => resolver.resolveRange(document, startLine, endLine),
  );
  if (typeof result === 'string') {
    void vscode.window.showInformationMessage(
      result === 'noRepo' ? 'WhoDidThis: This file is not in a Git repository.' : 'WhoDidThis: No Git attribution is available for this file.',
    );
    return;
  }
  const { repo, outcome, start, end } = result;

  // Only lines inside the selection, including multiple selections.
  const inSelection = (line: number) =>
    selected === undefined ||
    editor.selections.some((s) => !s.isEmpty && line >= s.start.line && line <= (s.end.character === 0 && s.end.line > s.start.line ? s.end.line - 1 : s.end.line));
  const lines: BlameLine[] = [];
  const commits = new Map<string, BlameCommit>();
  for (let line = start; line <= end; line++) {
    if (!inSelection(line)) continue;
    const info = lineBlame(outcome, line, repo.relPath);
    if (!info) continue;
    lines.push(info.line);
    commits.set(info.commit.sha, info.commit);
  }
  const summary = summarizeContributors(lines, commits);
  const identity = resolver.identity(repo.root);
  const now = Date.now();
  const nameOf = (c: Contributor) => {
    if (c.uncommitted) return 'Uncommitted changes';
    if (settings.showYou && isCurrentUser(c.name, c.email, identity)) return `You (${c.name})`;
    return c.name || c.email || 'Unknown author';
  };

  const highlight = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
    isWholeLine: true,
  });
  const showLines = (finalLines: number[]) => {
    const ranges = finalLines.map((n) => new vscode.Range(n - 1, 0, n - 1, 0));
    editor.setDecorations(highlight, ranges);
    const first = ranges[0];
    if (first) editor.revealRange(first, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  };

  const scope = selected ? `${plural(summary.totalLines, 'selected line')}` : `all ${plural(summary.totalLines, 'line')}`;
  const pick = vscode.window.createQuickPick<ContributorItem | CommitItem>();
  const showPeople = () => {
    pick.title = `Who Else Touched This? — ${scope}`;
    pick.placeholder = 'Who last changed these lines (the most recent change per line, not ownership or full history)';
    pick.items = summary.contributors.map((c) => ({
      contributor: c,
      label: `${c.uncommitted ? '$(edit)' : '$(account)'} ${noIcons(nameOf(c))}`,
      description: `${plural(c.lineCount, 'line')} · ${c.percent}%`,
      detail: c.uncommitted
        ? `Lines ${formatLineRanges(c.commits.flatMap((x) => x.lines))}`
        : `${plural(c.commits.length, 'commit')} · latest ${formatRelative(c.latestTime, now)} · lines ${formatLineRanges(c.commits.flatMap((x) => x.lines))}`,
      buttons: c.uncommitted ? [] : [COPY_BUTTON],
    }));
    pick.buttons = [];
    pick.matchOnDetail = false;
  };
  const showCommits = (c: Contributor) => {
    pick.title = `${nameOf(c)} — last changed ${plural(c.lineCount, 'line')} here`;
    pick.placeholder = 'Select a change to view it';
    pick.buttons = [vscode.QuickInputButtons.Back];
    pick.items = c.commits.map((entry) => ({
      entry,
      label: entry.commit.uncommitted ? '$(edit) Uncommitted changes' : noIcons(entry.commit.summary || '(no message)'),
      description: entry.commit.uncommitted
        ? plural(entry.lines.length, 'line')
        : `${plural(entry.lines.length, 'line')} · ${capitalize(formatRelative(entry.commit.authorTime, now))} · ${shortSha(entry.commit.sha)}`,
      detail: `Lines ${formatLineRanges(entry.lines)}`,
    }));
    pick.matchOnDetail = true;
  };

  showPeople();
  pick.show();

  await new Promise<void>((resolve) => {
    pick.onDidChangeActive((items) => {
      const item = items[0];
      if (!item) return;
      showLines('entry' in item ? item.entry.lines : item.contributor.commits.flatMap((x) => x.lines));
    });
    pick.onDidTriggerButton((button) => {
      if (button === vscode.QuickInputButtons.Back) showPeople();
    });
    pick.onDidTriggerItemButton(async (e) => {
      if (!('contributor' in e.item)) return;
      const c = e.item.contributor;
      const text = `${c.name}${c.email ? ` <${c.email}>` : ''} — last changed ${plural(c.lineCount, 'line')} (${c.percent}%) of ${scope} in ${repo.relPath}`;
      await vscode.env.clipboard.writeText(text);
      vscode.window.setStatusBarMessage(`$(check) Copied ${c.name}`, 2500);
    });
    pick.onDidAccept(async () => {
      const item = pick.selectedItems[0];
      if (!item) return;
      if ('contributor' in item) {
        showCommits(item.contributor);
        return;
      }
      pick.hide();
      const { entry } = item;
      if (entry.commit.uncommitted) {
        const line = (entry.lines[0] ?? 1) - 1;
        const context = await resolver.resolve(document, line);
        if (typeof context !== 'string') await viewLineChanges(resolver.service, context);
      } else {
        await viewCommitFile(repo.root, entry.commit.sha, entry.filename || repo.relPath, entry.commit.previous, entry.firstOrigLine);
      }
    });
    pick.onDidHide(() => {
      highlight.dispose();
      pick.dispose();
      resolve();
    });
  });
}
