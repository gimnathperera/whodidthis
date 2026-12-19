import * as vscode from 'vscode';
import type { DateFormat, DisplayMode } from './ui/format';

export const SECTION = 'whodidthis';

export interface Settings {
  inlineEnabled: boolean;
  displayMode: DisplayMode;
  showYou: boolean;
  maxMessageLength: number;
  dateFormat: DateFormat;
  ignoreWhitespace: boolean;
}

const DISPLAY_MODES: readonly DisplayMode[] = ['minimal', 'standard', 'detailed'];

export function readSettings(): Settings {
  const c = vscode.workspace.getConfiguration(SECTION);
  const mode = c.get<string>('inlineBlame.displayMode', 'standard');
  const max = c.get<number>('maxMessageLength', 50);
  return {
    inlineEnabled: c.get<boolean>('inlineBlame.enabled', true),
    displayMode: (DISPLAY_MODES as readonly string[]).includes(mode) ? (mode as DisplayMode) : 'standard',
    showYou: c.get<boolean>('showYouForMyChanges', true),
    maxMessageLength: Number.isFinite(max) ? Math.min(200, Math.max(10, Math.round(max))) : 50,
    dateFormat: c.get<string>('dateFormat', 'relative') === 'absolute' ? 'absolute' : 'relative',
    ignoreWhitespace: c.get<boolean>('ignoreWhitespace', false),
  };
}

/** Updates one of our own settings where the user has it set (workspace or user). */
export async function updateSetting(key: string, value: unknown): Promise<void> {
  const c = vscode.workspace.getConfiguration(SECTION);
  const inspect = c.inspect(key);
  const target =
    inspect?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget.WorkspaceFolder
      : inspect?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
  await c.update(key, value, target);
}

export type CoexistenceReason = 'native' | 'gitlens' | 'gitblame';

/**
 * Another inline blame that is already switched on. WhoDidThis then hides its own
 * inline text to avoid two annotations on one line. Other extensions' settings are
 * only read, never changed.
 */
export function detectOtherInlineBlame(): CoexistenceReason | undefined {
  if (vscode.workspace.getConfiguration('git').get<boolean>('blame.editorDecoration.enabled', false)) {
    return 'native';
  }
  if (
    vscode.extensions.getExtension('eamodio.gitlens') &&
    vscode.workspace.getConfiguration('gitlens').get<boolean>('currentLine.enabled', true)
  ) {
    return 'gitlens';
  }
  if (
    vscode.extensions.getExtension('waderyan.gitblame') &&
    vscode.workspace.getConfiguration('gitblame').get<boolean>('inlineMessageEnabled', false)
  ) {
    return 'gitblame';
  }
  return undefined;
}

export function describeCoexistence(reason: CoexistenceReason): string {
  switch (reason) {
    case 'native':
      return "Inline annotation hidden because VS Code's own inline blame (git.blame.editorDecoration.enabled) is on.";
    case 'gitlens':
      return "Inline annotation hidden because GitLens's current line blame is on.";
    case 'gitblame':
      return "Inline annotation hidden because Git Blame's inline message is on.";
  }
}

export function affectsCoexistence(e: vscode.ConfigurationChangeEvent): boolean {
  return (
    e.affectsConfiguration('git.blame.editorDecoration.enabled') ||
    e.affectsConfiguration('gitlens.currentLine.enabled') ||
    e.affectsConfiguration('gitblame.inlineMessageEnabled')
  );
}
