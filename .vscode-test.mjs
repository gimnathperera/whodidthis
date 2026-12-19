import { defineConfig } from '@vscode/test-cli';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const temp = (prefix) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));
const userDataDir = temp('whodidthis-test-user-');
const extensionsDir = temp('whodidthis-test-ext-');
const workspace = temp('whodidthis-test-ws-');

export default defineConfig({
  files: 'out/test/integration/**/*.test.js',
  workspaceFolder: workspace,
  // Set WHODIDTHIS_TEST_EXTENSION_PATH to an unpacked VSIX to test the packaged artifact.
  ...(process.env.WHODIDTHIS_TEST_EXTENSION_PATH ? { extensionDevelopmentPath: process.env.WHODIDTHIS_TEST_EXTENSION_PATH } : {}),
  // Set WHODIDTHIS_TEST_VSCODE to a VS Code executable to test against an existing
  // installation instead of downloading a test build into .vscode-test/.
  ...(process.env.WHODIDTHIS_TEST_VSCODE ? { useInstallation: { fromPath: process.env.WHODIDTHIS_TEST_VSCODE } } : {}),
  // Set WHODIDTHIS_TEST_VSCODE_VERSION (e.g. 1.106.0) to test a specific downloaded build; defaults to stable.
  ...(process.env.WHODIDTHIS_TEST_VSCODE_VERSION ? { version: process.env.WHODIDTHIS_TEST_VSCODE_VERSION } : {}),
  env: { WHODIDTHIS_TEST_WORKSPACE: workspace },
  launchArgs: [
    '--user-data-dir', userDataDir,
    '--extensions-dir', extensionsDir,
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
  ],
  mocha: { ui: 'bdd', timeout: 30000 },
});
