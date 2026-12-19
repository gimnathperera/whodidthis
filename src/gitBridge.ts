import * as vscode from 'vscode';

/** The subset of the built-in Git extension API (vscode.git, API version 1) we use. */
interface GitApiRepository {
  readonly rootUri: vscode.Uri;
  readonly state: { readonly HEAD: { readonly commit?: string } | undefined; readonly onDidChange: vscode.Event<void> };
}

interface GitApi {
  readonly state: 'uninitialized' | 'initialized';
  readonly git: { readonly path: string };
  readonly repositories: GitApiRepository[];
  readonly onDidOpenRepository: vscode.Event<GitApiRepository>;
  readonly onDidCloseRepository: vscode.Event<GitApiRepository>;
  readonly onDidChangeState?: vscode.Event<'uninitialized' | 'initialized'>;
}

interface GitExtensionExports {
  readonly enabled: boolean;
  getAPI(version: 1): GitApi;
}

export interface HeadChange {
  /** Repository root path as the built-in Git extension reports it. */
  root: string;
  head: string;
}

/**
 * Optional bridge to the built-in Git extension. Used only for the Git executable
 * path and for notifications about HEAD changes (commit, checkout, pull). WhoDidThis
 * works without it.
 */
export class GitBridge implements vscode.Disposable {
  private api: GitApi | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly repoListeners = new Map<GitApiRepository, vscode.Disposable>();
  private readonly onHeadChangeEmitter = new vscode.EventEmitter<HeadChange>();
  private readonly onRepositoriesChangeEmitter = new vscode.EventEmitter<void>();
  readonly onHeadChange = this.onHeadChangeEmitter.event;
  readonly onRepositoriesChange = this.onRepositoriesChangeEmitter.event;

  /** Resolves with the Git path configured in VS Code, if the built-in extension is available. */
  async initialize(): Promise<string | undefined> {
    try {
      const extension = vscode.extensions.getExtension<GitExtensionExports>('vscode.git');
      if (!extension) return undefined;
      const exports = extension.isActive ? extension.exports : await extension.activate();
      if (!exports?.enabled) return undefined;
      const api = exports.getAPI(1);
      this.api = api;
      for (const repo of api.repositories) this.watch(repo);
      this.disposables.push(
        api.onDidOpenRepository((repo) => {
          this.watch(repo);
          this.onRepositoriesChangeEmitter.fire();
        }),
        api.onDidCloseRepository((repo) => {
          this.repoListeners.get(repo)?.dispose();
          this.repoListeners.delete(repo);
          this.onRepositoriesChangeEmitter.fire();
        }),
      );
      return api.git.path || undefined;
    } catch {
      return undefined;
    }
  }

  private watch(repo: GitApiRepository): void {
    if (this.repoListeners.has(repo)) return;
    let last = repo.state.HEAD?.commit;
    const listener = repo.state.onDidChange(() => {
      const head = repo.state.HEAD?.commit ?? '';
      if (head !== last) {
        last = head;
        this.onHeadChangeEmitter.fire({ root: repo.rootUri.fsPath, head });
      }
    });
    this.repoListeners.set(repo, listener);
  }

  get available(): boolean {
    return !!this.api;
  }

  dispose(): void {
    for (const d of this.repoListeners.values()) d.dispose();
    this.repoListeners.clear();
    for (const d of this.disposables) d.dispose();
    this.onHeadChangeEmitter.dispose();
    this.onRepositoriesChangeEmitter.dispose();
  }
}
