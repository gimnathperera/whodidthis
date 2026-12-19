# Privacy

WhoDidThis is designed to keep your code and history on your machine.

- **No telemetry.** WhoDidThis does not collect usage data, crash reports or any other analytics.
- **No network requests.** The extension contains no networking code. It runs your local `git` executable with read-only commands (`blame`, `log`, `show`, `cat-file`, `rev-parse`, `config`, `check-ignore`).
- **No accounts, keys or cloud services.**
- **Browser links only on request.** "Open Commit on GitHub/GitLab/Bitbucket/Azure DevOps" builds a URL from your remote's address (with any embedded credentials removed) and opens it in your browser only when you click it.
- **Clipboard only on request.** Copy actions write to the clipboard only when you choose them.
- **Nothing stored.** Results are cached in memory only, are bounded in size, and are discarded when VS Code closes. WhoDidThis writes no files and changes no settings except its own, and only when you use its toggle or display-mode commands.
- **Restricted Mode.** WhoDidThis does not run in untrusted workspaces, because Git can execute programs configured by a repository.

In remote development (SSH, WSL, Dev Containers, Codespaces), WhoDidThis runs where your files are, next to Git, and the same rules apply there.
