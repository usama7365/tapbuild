import { execFileSync } from 'node:child_process';

/** Output of a git command, or null if it failed. */
export function git(folder, ...args) {
  try {
    return execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

export function topFolder(folder) {
  const top = git(folder, 'rev-parse', '--show-toplevel');
  if (!top) throw new Error(`This is not a git repository: ${folder}`);
  return top;
}

export function defaultBranch(folder) {
  const remote = git(folder, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  if (remote) return remote.replace(/^origin\//, '');
  const exists = (name) => git(folder, 'rev-parse', '--verify', '-q', name) !== null;
  return !exists('main') && exists('master') ? 'master' : 'main';
}
