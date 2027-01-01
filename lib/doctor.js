import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { detect } from './detect.js';
import { defaultBranch, git, topFolder } from './git.js';
import { workflows } from './workflows.js';

/** Checks the setup without changing anything. */
export function doctor(folder, { path }) {
  const top = realpathSync.native(topFolder(folder));
  const branch = defaultBranch(top);
  const problems = [];
  const names = Object.keys(workflows({ path: '.', branch }));
  const read = (name) => (existsSync(join(top, name)) ? readFileSync(join(top, name), 'utf8').replaceAll('\r\n', '\n') : null);
  const [build, comment] = names.map(read);
  try {
    const written = /^ +path: *["']?(.+?)["']? *(?:#.*)?$/m.exec(build ?? '')?.[1];
    detect(path || !written ? resolve(folder, path ?? '.') : join(top, written));
  } catch (error) {
    problems.push(error.message);
  }

  const missing = names.filter((name) => read(name) === null);
  for (const name of missing) problems.push(`${name} is missing. Run: npx tapbuild init`);
  if (!missing.length) {
    const name = /^name: *["']?(.+?)["']?\s*$/m.exec(build)?.[1];
    // The list may be on one line or on several, with or without quotes.
    const waitsFor = /\bworkflows:((?:.*|\n\s*-.*)*)/.exec(comment)?.[1].split(/[[\],\n]|^\s*-/m).map((text) => text.replace(/^[\s-]*["']?|["']?\s*$/g, '')) ?? [];
    if (!waitsFor.includes(name)) problems.push(`${names[1]} does not wait for the workflow "${name}", so no comment is written.`);
    if (!/tapbuild@/.test(build)) problems.push(`${names[0]} does not use usama7365/tapbuild.`);
  }

  if (!git(top, 'remote', '-v')?.includes('github.com')) {
    problems.push('There is no GitHub remote. TapBuild runs in GitHub Actions.');
  } else if (!missing.length && names.some((name) => git(top, 'cat-file', '-e', `origin/${branch}:${name}`) === null)) {
    problems.push(`The workflow files are not on origin/${branch} yet. GitHub writes comments only after they are. If you just merged them, run: git fetch`);
  }
  return { ok: !problems.length, lines: problems.length ? problems.map((text) => `Problem   ${text}`) : ['Everything is set up.'] };
}
