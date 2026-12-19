import * as assert from 'node:assert/strict';
import { chooseRemote, commitUrl, parseRemoteConfig, parseRemoteUrl } from '../../src/git/remotes';

const SHA = 'a82fc12a82fc12a82fc12a82fc12a82fc12a82fc';

function url(remote: string): string | undefined {
  const parsed = parseRemoteUrl(remote);
  return parsed ? commitUrl(parsed, SHA) : undefined;
}

describe('remote URL parsing', () => {
  const cases: Array<[string, string | undefined]> = [
    ['https://github.com/owner/repo.git', `https://github.com/owner/repo/commit/${SHA}`],
    ['https://github.com/owner/repo', `https://github.com/owner/repo/commit/${SHA}`],
    ['git@github.com:owner/repo.git', `https://github.com/owner/repo/commit/${SHA}`],
    ['ssh://git@github.com/owner/repo.git', `https://github.com/owner/repo/commit/${SHA}`],
    ['ssh://git@ssh.github.com:443/owner/repo.git', `https://github.com/owner/repo/commit/${SHA}`],
    ['https://user:ghp_secret@github.com/owner/repo.git', `https://github.com/owner/repo/commit/${SHA}`],
    ['https://gitlab.com/group/sub/repo.git', `https://gitlab.com/group/sub/repo/-/commit/${SHA}`],
    ['git@gitlab.com:group/repo.git', `https://gitlab.com/group/repo/-/commit/${SHA}`],
    ['https://user@bitbucket.org/team/repo.git', `https://bitbucket.org/team/repo/commits/${SHA}`],
    ['git@bitbucket.org:team/repo.git', `https://bitbucket.org/team/repo/commits/${SHA}`],
    ['https://org@dev.azure.com/org/My%20Project/_git/repo', `https://dev.azure.com/org/My%20Project/_git/repo/commit/${SHA}`],
    ['git@ssh.dev.azure.com:v3/org/project/repo', `https://dev.azure.com/org/project/_git/repo/commit/${SHA}`],
    ['https://org.visualstudio.com/project/_git/repo', `https://dev.azure.com/org/project/_git/repo/commit/${SHA}`],
    ['https://org.visualstudio.com/DefaultCollection/project/_git/repo', `https://dev.azure.com/org/project/_git/repo/commit/${SHA}`],
    ['org@vs-ssh.visualstudio.com:v3/org/project/repo', `https://dev.azure.com/org/project/_git/repo/commit/${SHA}`],
    ['https://example.com/owner/repo.git', undefined],
    ['/local/path/repo.git', undefined],
    ['file:///local/repo', undefined],
    ['https://github.com/owner', undefined],
    ['https://github.com/owner/repo/extra', undefined],
    ['', undefined],
  ];
  for (const [remote, expected] of cases) {
    it(remote || '(empty)', () => assert.equal(url(remote), expected));
  }

  it('never includes credentials in the result', () => {
    const result = url('https://user:token123@github.com/owner/repo.git') ?? '';
    assert.equal(result.includes('token123'), false);
    assert.equal(result.includes('user'), false);
  });

  it('rejects invalid hashes', () => {
    const parsed = parseRemoteUrl('https://github.com/o/r');
    assert.ok(parsed);
    assert.equal(commitUrl(parsed, 'not-a-sha"><script>'), undefined);
  });

  it('rejects path segments that could change the URL', () => {
    assert.equal(parseRemoteUrl('https://github.com/owner/..'), undefined);
    assert.equal(parseRemoteUrl('git@github.com:owner/re?po'), undefined);
  });
});

describe('chooseRemote', () => {
  const remotes = parseRemoteConfig(
    [
      'remote.fork.url git@github.com:me/repo.git',
      'remote.origin.url https://github.com/team/repo.git',
      'remote.local.url /srv/git/repo.git',
    ].join('\n'),
  );

  it('prefers the upstream remote', () => {
    assert.equal(chooseRemote(remotes, 'fork')?.name, 'fork');
  });
  it('falls back to origin', () => {
    assert.equal(chooseRemote(remotes, undefined)?.name, 'origin');
  });
  it('skips unsupported remotes', () => {
    const onlyLocal = parseRemoteConfig('remote.local.url /srv/git/repo.git');
    assert.equal(chooseRemote(onlyLocal, 'local'), undefined);
  });
});
