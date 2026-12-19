export type RemoteProvider = 'GitHub' | 'GitLab' | 'Bitbucket' | 'Azure DevOps';

export interface ParsedRemote {
  provider: RemoteProvider;
  /** Web host, e.g. github.com or dev.azure.com. */
  host: string;
  /** Path segments that identify the repository on the web host. */
  segments: string[];
}

interface Endpoint {
  host: string;
  path: string;
}

/** Splits HTTPS, SSH and scp-style remote URLs into host and path. Credentials are discarded. */
function splitRemote(raw: string): Endpoint | undefined {
  const url = raw.trim();
  if (!url) return undefined;

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:', 'ssh:', 'git:', 'git+ssh:', 'ssh+git:'].includes(parsed.protocol)) return undefined;
      // URL keeps username/password separately; they are deliberately ignored.
      return { host: parsed.hostname.toLowerCase(), path: decodeURIComponent(parsed.pathname) };
    } catch {
      // Possibly ssh://git@host:path; fall through to scp-style handling.
      const m = /^[a-z+]+:\/\/(?:[^@/]+@)?([^:/]+):(?!\d+\/)(.+)$/i.exec(url);
      if (m) return { host: (m[1] as string).toLowerCase(), path: '/' + (m[2] as string) };
      return undefined;
    }
  }

  // scp-like syntax: [user@]host:path
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/.exec(url);
  if (scp) {
    return { host: (scp[1] as string).toLowerCase(), path: '/' + (scp[2] as string).replace(/^\/+/, '') };
  }
  return undefined;
}

function cleanSegments(path: string): string[] {
  return path
    .replace(/\.git\/?$/i, '')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// Rejects segments that could change the meaning of the generated URL.
const UNSAFE_SEGMENT = /[?#\\\u0000-\u001f\u007f]|^\.\.?$/u;

export function parseRemoteUrl(raw: string): ParsedRemote | undefined {
  const endpoint = splitRemote(raw);
  if (!endpoint) return undefined;
  const { host } = endpoint;
  const segments = cleanSegments(endpoint.path);
  if (segments.length === 0 || segments.some((s) => UNSAFE_SEGMENT.test(s))) return undefined;

  if (host === 'github.com' || host === 'www.github.com' || host === 'ssh.github.com') {
    if (segments.length !== 2) return undefined;
    return { provider: 'GitHub', host: 'github.com', segments };
  }
  if (host === 'gitlab.com' || host === 'www.gitlab.com' || host === 'altssh.gitlab.com') {
    if (segments.length < 2) return undefined;
    return { provider: 'GitLab', host: 'gitlab.com', segments };
  }
  if (host === 'bitbucket.org' || host === 'www.bitbucket.org') {
    if (segments.length !== 2) return undefined;
    return { provider: 'Bitbucket', host: 'bitbucket.org', segments };
  }
  if (host === 'ssh.dev.azure.com' || host === 'vs-ssh.visualstudio.com') {
    // v3/{org}/{project}/{repo}
    if (segments.length !== 4 || segments[0] !== 'v3') return undefined;
    const [, org, project, repo] = segments as [string, string, string, string];
    return { provider: 'Azure DevOps', host: 'dev.azure.com', segments: [org, project, '_git', repo] };
  }
  if (host === 'dev.azure.com') {
    // {org}/{project}/_git/{repo}
    const gitIndex = segments.indexOf('_git');
    if (gitIndex !== 2 || segments.length !== 4) return undefined;
    return { provider: 'Azure DevOps', host: 'dev.azure.com', segments };
  }
  const vsMatch = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/.exec(host);
  if (vsMatch) {
    // [DefaultCollection/]{project}/_git/{repo}
    const parts = segments[0]?.toLowerCase() === 'defaultcollection' ? segments.slice(1) : segments;
    if (parts.length !== 3 || parts[1] !== '_git') return undefined;
    const org = vsMatch[1] as string;
    return { provider: 'Azure DevOps', host: 'dev.azure.com', segments: [org, ...parts] };
  }
  return undefined;
}

/** Builds the https URL of a commit page. The result never contains credentials. */
export function commitUrl(remote: ParsedRemote, sha: string): string | undefined {
  if (!/^[0-9a-f]{7,64}$/i.test(sha)) return undefined;
  const base = `https://${remote.host}/${remote.segments.map(encodeURIComponent).join('/')}`;
  switch (remote.provider) {
    case 'GitHub':
      return `${base}/commit/${sha}`;
    case 'GitLab':
      return `${base}/-/commit/${sha}`;
    case 'Bitbucket':
      return `${base}/commits/${sha}`;
    case 'Azure DevOps':
      return `${base}/commit/${sha}`;
  }
}

/**
 * Picks the remote to use: the current branch's upstream remote, then `origin`,
 * then the first remote that is recognised.
 */
export function chooseRemote(
  remotes: ReadonlyMap<string, string>,
  upstreamRemote: string | undefined,
): { name: string; remote: ParsedRemote } | undefined {
  const order = [upstreamRemote, 'origin', ...remotes.keys()].filter((n): n is string => !!n);
  for (const name of order) {
    const url = remotes.get(name);
    if (!url) continue;
    const parsed = parseRemoteUrl(url);
    if (parsed) return { name, remote: parsed };
  }
  return undefined;
}

/** Parses `git config --get-regexp ^remote\..*\.url$` output. */
export function parseRemoteConfig(output: string): Map<string, string> {
  const remotes = new Map<string, string>();
  for (const line of output.split('\n')) {
    const m = /^remote\.(.+)\.url (.+)$/.exec(line.trim());
    if (m && !remotes.has(m[1] as string)) remotes.set(m[1] as string, m[2] as string);
  }
  return remotes;
}
