import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const LOCKFILES = {
  'pnpm-lock.yaml': 'pnpm', 'bun.lock': 'bun', 'bun.lockb': 'bun', 'yarn.lock': 'yarn',
  'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm',
};

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const uses = (pkg, name) => Boolean(pkg?.dependencies?.[name] ?? pkg?.devDependencies?.[name]);

/** Apps below a folder, for the message when somebody starts at the top of a workspace. */
function appsBelow(folder, depth = 3) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.'))
    .flatMap(({ name }) => {
      const below = join(folder, name);
      if (uses(readJson(join(below, 'package.json')), 'react-native')) return [below];
      return depth > 1 ? appsBelow(below, depth - 1) : [];
    });
}

/** True for a folder the project keeps in git. `expo prebuild` leaves one that git ignores. */
function inGit(folder) {
  try {
    return execFileSync('git', ['ls-files', '.'], { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'] }).length > 0;
  } catch {
    return false;
  }
}

function findLockfile(app) {
  for (let folder = app; ; folder = dirname(folder)) {
    const name = Object.keys(LOCKFILES).find((file) => existsSync(join(folder, file)));
    if (name) return { root: folder, manager: LOCKFILES[name] };
    if (existsSync(join(folder, '.git')) || folder === dirname(folder)) return null;
  }
}

function gradleAppId(app) {
  for (const name of ['build.gradle', 'build.gradle.kts']) {
    const file = join(app, 'android', 'app', name);
    const id = existsSync(file) && /^[^/\n]*\bapplicationId\s*=?\s*["']([\w.]+)["']/m.exec(readFileSync(file, 'utf8'));
    if (id) return id[1];
  }
  return null;
}

/** What kind of project is in this folder. Throws with a sentence for the user if it cannot be built. */
export function detect(folder) {
  const app = resolve(folder);
  const pkg = readJson(join(app, 'package.json'));
  if (!pkg) throw new Error(`There is no readable package.json in ${app}.`);
  if (!uses(pkg, 'react-native')) {
    const found = appsBelow(app).map((path) => relative(app, path).replaceAll('\\', '/'));
    if (found.length) {
      const path = found[0].includes(' ') ? `"${found[0]}"` : found[0];
      throw new Error(`The app is in a subfolder (${found.join(', ')}). Use --path ${path}`);
    }
    throw new Error(`This is not a React Native app: ${join(app, 'package.json')} does not depend on react-native.`);
  }
  const lock = findLockfile(app);
  if (!lock) throw new Error('There is no lockfile. Commit package-lock.json, yarn.lock, pnpm-lock.yaml or bun.lock.');
  const config = readJson(join(app, 'app.json'));
  const android = join(app, 'android', 'app');
  const hasAndroid = existsSync(android) && inGit(android);
  return {
    kind: uses(pkg, 'expo') ? 'expo' : 'react-native',
    manager: lock.manager,
    root: lock.root,
    app,
    hasAndroid,
    appId: (hasAndroid ? gradleAppId(app) : config?.expo?.android?.package) ?? null,
    name: config?.expo?.name ?? config?.displayName ?? pkg.name ?? 'app',
  };
}
