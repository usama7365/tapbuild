import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { detect } from './detect.js';
import { defaultBranch, topFolder } from './git.js';
import { workflows } from './workflows.js';

const KINDS = { expo: 'Expo app', 'react-native': 'React Native app' };
const same = (file, text) => existsSync(file) && readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === text;

/** Writes the workflow files and returns what to print. Writes nothing if one of them would be lost. */
export function init(folder, { path = '.', force = false }) {
  const top = realpathSync.native(topFolder(folder));
  const project = detect(resolve(folder, path));
  const branch = defaultBranch(top);
  const app = relative(top, realpathSync.native(project.app)).replaceAll('\\', '/') || '.';
  const files = Object.entries(workflows({ path: app, branch }));

  const changed = files.map(([name]) => name).filter((name, index) => existsSync(join(top, name)) && !same(join(top, name), files[index][1]));
  if (changed.length && !force) throw new Error(`${changed.join(' and ')} already exists with other content. Use --force to replace it.`);

  const lines = [`Found     ${[`${KINDS[project.kind]} "${project.name}"`, project.appId, project.manager].filter(Boolean).join(', ')}`];
  for (const [name, text] of files) {
    const file = join(top, name);
    if (same(file, text)) {
      lines.push(`Unchanged ${name}`);
      continue;
    }
    lines.push(`${existsSync(file) ? 'Replaced ' : 'Created  '} ${name}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return [...lines, '', `Commit both files to your ${branch} branch. The next pull request gets a build.`];
}
