import * as vscode from 'vscode';

/** Item buttons shared by the history Quick Picks. */
export const COPY_BUTTON: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('copy'), tooltip: 'Copy Commit Hash' };
export const REMOTE_BUTTON: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('link-external'), tooltip: 'Open on Remote' };
