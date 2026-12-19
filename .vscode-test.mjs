import { defineConfig } from '@vscode/test-cli';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const userDataDir = mkdtempSync(join(tmpdir(), 'whodidthis-test-user-'));
const extensionsDir = mkdtempSync(join(tmpdir(), 'whodidthis-test-ext-'));

export default defineConfig({
  files: 'out/test/integration/**/*.test.js',
  // Prefer the locally installed VS Code to avoid downloading a test build.
  ...(process.env.WHODIDTHIS_TEST_VSCODE
    ? { useInstallation: { fromPath: process.env.WHODIDTHIS_TEST_VSCODE } }
    : {}),
  launchArgs: [
    '--user-data-dir', userDataDir,
    '--extensions-dir', extensionsDir,
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
  ],
  mocha: { ui: 'bdd', timeout: 30000 },
});
