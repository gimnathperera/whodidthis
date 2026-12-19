import * as vscode from 'vscode';
import type { LineContext, LineResolver } from '../lineResolver';
import type { CommitDetails } from '../git/logParser';
import type { RemoteInfo } from '../git/gitService';
import { commitUrl } from '../git/remotes';
import { capitalize, formatLongDateTime, formatRelative, shortSha } from './format';
import { commandLink, escapeMarkdown, escapeMultiline, limitLines } from './markdownSafe';
import type { InlineAnnotation } from './inlineAnnotation';
import type { Settings } from '../config';

/** Commands that hover links may run. Nothing else in hover Markdown is trusted. */
export const HOVER_COMMANDS = [
  'whodidthis.viewChanges',
  'whodidthis.viewFileHistory',
  'whodidthis.viewLineHistory',
  'whodidthis.copyCommitHash',
  'whodidthis.openCommitOnRemote',
  'whodidthis.showLineDetails',
] as const;

const MAX_BODY_LINES = 12;
const SEP = '&nbsp;&nbsp;·&nbsp;&nbsp;';

export interface LineArg {
  uri: string;
  line: number;
}

function providerIcon(remote: RemoteInfo): string {
  return remote.remote.provider === 'GitHub' ? '$(github)' : '$(link-external)';
}

/** Builds the hover card. All commit text is escaped. */
export function buildHoverMarkdown(
  context: LineContext,
  details: CommitDetails | undefined,
  remote: RemoteInfo | undefined,
  now: number = Date.now(),
): vscode.MarkdownString {
  const md = new vscode.MarkdownString('', true);
  md.isTrusted = { enabledCommands: [...HOVER_COMMANDS] };
  md.supportHtml = false;
  const { commit } = context.blame;
  const arg: LineArg = { uri: context.document.uri.toString(), line: context.line };

  if (commit.uncommitted) {
    const who = context.authorLabel || 'Uncommitted changes';
    md.appendMarkdown(`$(account) **${escapeMarkdown(who)}**`);
    if (context.authorLabel) md.appendMarkdown(`${SEP}Uncommitted changes`);
    md.appendMarkdown('\n\n---\n\n');
    md.appendMarkdown(
      context.document.isDirty
        ? 'This line has changes that are not saved or committed yet.'
        : 'This line has changes that are not committed yet.',
    );
    md.appendMarkdown('\n\n---\n\n');
    md.appendMarkdown(
      [
        commandLink('$(diff) Compare with HEAD', 'whodidthis.viewChanges', arg, 'Compare with the last committed version'),
        commandLink('$(versions) Line History', 'whodidthis.viewLineHistory', arg, 'Step back through earlier changes to this line'),
        commandLink('$(history) File History', 'whodidthis.viewFileHistory', arg, 'View the history of this file'),
      ].join(SEP),
    );
    return md;
  }

  // 1. Author and time
  const author = context.authorLabel === 'You' ? `You (${commit.author})` : context.authorLabel;
  md.appendMarkdown(`$(account) **${escapeMarkdown(author)}**`);
  md.appendMarkdown(
    `${SEP}${escapeMarkdown(capitalize(formatRelative(commit.authorTime, now)))}${SEP}${escapeMarkdown(formatLongDateTime(commit.authorTime))}`,
  );

  // 2. Message and description
  const subject = details?.subject || commit.summary;
  const body = details?.body ?? '';
  md.appendMarkdown('\n\n---\n\n');
  md.appendMarkdown(`**${escapeMarkdown(subject)}**`);
  if (body.trim()) {
    md.appendMarkdown('\n\n' + escapeMultiline(limitLines(body.trim(), MAX_BODY_LINES)));
  }

  // 3. Metadata
  md.appendMarkdown('\n\n---\n\n');
  const meta = [`$(git-commit) \`${shortSha(commit.sha)}\``];
  if (details && details.parents.length > 1) meta.push('Merge commit');
  if (details && details.committer && details.committerEmail.toLowerCase() !== commit.authorEmail.toLowerCase()) {
    meta.push(`Committed by ${escapeMarkdown(details.committer)}`);
  }
  if (commit.previous && commit.previous.filename !== context.blame.line.filename) {
    meta.push(`Renamed from ${escapeMarkdown(commit.previous.filename)}`);
  }
  md.appendMarkdown(meta.join(SEP));

  // 4. Actions
  md.appendMarkdown('\n\n---\n\n');
  const actions = [
    commandLink('$(diff) View Changes', 'whodidthis.viewChanges', arg, 'Compare with the previous version'),
    commandLink('$(versions) Line History', 'whodidthis.viewLineHistory', arg, 'Step back through earlier changes to this line'),
    commandLink('$(history) File History', 'whodidthis.viewFileHistory', arg, 'View the history of this file'),
    commandLink('$(copy) Copy Hash', 'whodidthis.copyCommitHash', arg, 'Copy the full commit hash'),
  ];
  if (remote && commitUrl(remote.remote, commit.sha)) {
    actions.push(
      commandLink(
        `${providerIcon(remote)} Open on ${remote.remote.provider}`,
        'whodidthis.openCommitOnRemote',
        arg,
        `Open this commit on ${remote.remote.provider} in your browser`,
      ),
    );
  }
  actions.push(commandLink('$(ellipsis) More…', 'whodidthis.showLineDetails', arg, 'More actions'));
  md.appendMarkdown(actions.join(SEP));
  return md;
}

/**
 * Shows the card when hovering the inline annotation (at or after the end of the
 * annotated line). Hovering code never triggers it.
 */
export class BlameHoverProvider implements vscode.HoverProvider {
  constructor(
    private readonly resolver: LineResolver,
    private readonly inline: InlineAnnotation,
    private readonly settings: () => Settings,
  ) {}

  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Hover | undefined> {
    if (this.inline.suppression) return undefined;
    const lineText = document.lineAt(position.line);
    if (position.character < lineText.range.end.character || lineText.isEmptyOrWhitespace) return undefined;

    const editor = vscode.window.activeTextEditor;
    const onCursorLine = editor?.document === document && editor.selection.active.line === position.line;
    const allowed = this.settings().inlineEnabled ? this.inline.isAnnotated(document, position.line) : onCursorLine;
    if (!allowed) return undefined;

    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    try {
      const context = await this.resolver.resolve(document, position.line, controller.signal);
      if (typeof context === 'string' || token.isCancellationRequested) return undefined;
      const service = this.resolver.service;
      const [details, remote] = await Promise.all([
        service.commitDetails(context.repo.root, context.blame.commit.sha, controller.signal),
        context.blame.commit.uncommitted ? Promise.resolve(undefined) : service.remote(context.repo.root),
      ]);
      if (token.isCancellationRequested) return undefined;
      const end = lineText.range.end;
      return new vscode.Hover(buildHoverMarkdown(context, details, remote), new vscode.Range(end, end));
    } catch {
      // Cancelled or Git failed: no hover. Errors are reported by explicit commands instead.
      return undefined;
    } finally {
      sub.dispose();
    }
  }
}
