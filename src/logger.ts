import * as vscode from 'vscode';
import { GitError } from './git/gitRunner';

/**
 * Writes to the "WhoDidThis" output channel only. Expected conditions are logged once
 * and never shown as notifications.
 */
export class Logger implements vscode.Disposable {
  private channel: vscode.LogOutputChannel | undefined;
  private readonly seen = new Set<string>();

  private get output(): vscode.LogOutputChannel {
    this.channel ??= vscode.window.createOutputChannel('WhoDidThis', { log: true });
    return this.channel;
  }

  info(message: string): void {
    this.output.info(message);
  }

  /** Logs an error the first time a given message is seen. */
  errorOnce(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    if (this.seen.has(message)) return;
    if (this.seen.size > 200) this.seen.clear();
    this.seen.add(message);
    if (error instanceof GitError && error.kind === 'notFound') {
      this.output.warn(`${message}. Install Git or set "git.path" to use WhoDidThis.`);
    } else {
      this.output.error(message);
    }
  }

  dispose(): void {
    this.channel?.dispose();
  }
}
