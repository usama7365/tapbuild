// Builds the APK of a preview. It runs the project's own code, so it gets no secrets and only the
// right to read the repository.
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detect } from '../lib/detect.js';
import { makeReport, previewFindings } from '../lib/report.js';

const WILLITSHIP = 'willitship@0.1.0';
const PASSWORD = 'android';
const ALIAS = 'androiddebugkey';

const INSTALL = {
  npm: ['ci', '--no-audit', '--no-fund'],
  yarn: ['install', '--immutable'],
  yarn1: ['install', '--frozen-lockfile'],
  pnpm: ['install', '--frozen-lockfile'],
  bun: ['install', '--frozen-lockfile'],
};

// The newest pnpm that reads a lockfile without asking for changes in the project.
const PNPM = { 5: 7, 6: 8, 9: 10 };

/** How to get the package manager, in the version that the project asks for. */
export function prepare({ manager, root }, { pinned, lockfileVersion, hasCorepack }) {
  const global = (name) => ({ title: `Get ${name}`, cwd: root, file: 'npm', args: ['install', '--global', name] });
  if (manager === 'npm') return [];
  if (manager === 'bun') return [global(/^bun@[\w.-]+/.exec(pinned)?.[0] ?? 'bun')];
  if (manager === 'pnpm' && !pinned) {
    const version = PNPM[parseInt(lockfileVersion, 10)];
    return [global(version ? `pnpm@${version}` : 'pnpm')];
  }
  const enable = { title: `Get ${manager}`, cwd: root, file: 'corepack', args: ['enable'] };
  return hasCorepack ? [enable] : [global('corepack'), enable];
}

/** What to run, in order. Arguments never pass through a shell, so spaces need no care. */
export function commands(project, { variant, architecture, keystore, yarn1 }) {
  const { kind, manager, root, app, hasAndroid } = project;
  if (!/^[A-Za-z]\w*$/.test(variant)) throw new Error(`"${variant}" is not a build variant. Examples: release, stagingRelease`);
  if (kind === 'react-native' && !hasAndroid) throw new Error('This project has no android folder in git.');
  const list = [{ title: 'Install packages', cwd: root, file: manager, args: INSTALL[manager === 'yarn' && yarn1 ? 'yarn1' : manager] }];
  if (!hasAndroid) {
    list.push({ title: 'Make the android folder', cwd: app, file: 'npx', args: ['expo', 'prebuild', '--platform', 'android', '--no-install'] });
  }
  list.push({
    title: 'Build the APK',
    cwd: join(app, 'android'),
    file: 'bash',
    args: ['./gradlew', `:app:assemble${variant[0].toUpperCase()}${variant.slice(1)}`, '--build-cache', '--console=plain',
      `-PreactNativeArchitectures=${architecture}`,
      // Always our own signing, so a project whose release key is a secret can be built too.
      `-Pandroid.injected.signing.store.file=${keystore}`,
      `-Pandroid.injected.signing.store.password=${PASSWORD}`,
      `-Pandroid.injected.signing.key.alias=${ALIAS}`,
      `-Pandroid.injected.signing.key.password=${PASSWORD}`],
  });
  return list;
}

/** The one APK below `outputs`. */
export function findApk(outputs, architecture) {
  const apks = (existsSync(outputs) ? readdirSync(outputs, { recursive: true }) : []).filter((name) => name.endsWith('.apk')).sort();
  if (!apks.length) throw new Error(`Gradle finished, but there is no APK in ${outputs}.`);
  const fitting = apks.length === 1 ? apks : apks.filter((name) => name.includes(architecture));
  if (fitting.length !== 1) {
    throw new Error(`Gradle made more than one APK: ${apks.join(', ')}. Choose one with the "variant" input, for example stagingRelease.`);
  }
  return join(outputs, fitting[0]);
}

function run({ title, cwd, file, args }) {
  console.log(`::group::TapBuild: ${title}`);
  const { status, error } = spawnSync(file, args, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1', COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' } });
  if (error) throw new Error(`${file} could not be started: ${error.message}`);
  if (status !== 0) throw Object.assign(new Error(`"${title}" failed.`), { explained: true });
  console.log('::endgroup::');
}

/** The project's debug key, so a preview can replace the developer's own build. Otherwise our public test key. */
function previewKey(app) {
  const own = join(app, 'android', 'app', 'debug.keystore');
  const opens = existsSync(own)
    && spawnSync('keytool', ['-list', '-keystore', own, '-storepass', PASSWORD, '-alias', ALIAS], { stdio: 'ignore' }).status === 0;
  return opens ? own : fileURLToPath(new URL('../keys/preview.p12', import.meta.url));
}

/** What Google Play would say. A preview never fails because of it. */
function checkApk(apk) {
  const { stdout } = spawnSync('npx', ['-y', WILLITSHIP, '--json', apk], { cwd: process.env.RUNNER_TEMP, encoding: 'utf8' });
  try {
    const json = JSON.parse(stdout);
    return { app: json[0].app, findings: previewFindings(json) };
  } catch {
    console.log('willitship could not check this APK.');
    return { app: null, findings: null };
  }
}

function main() {
  const { INPUT_PATH, INPUT_VARIANT, INPUT_ARCHITECTURE, BUILD_SHA, RUNNER_TEMP, GITHUB_OUTPUT } = process.env;
  const project = detect(INPUT_PATH);
  console.log(`${project.name}: ${project.kind}, ${project.manager}, app in ${relative(project.root, project.app) || '.'}`);
  const read = (name) => (existsSync(join(project.root, name)) ? readFileSync(join(project.root, name), 'utf8') : '');
  const yarn1 = project.manager === 'yarn' && read('yarn.lock').includes('# yarn lockfile v1');
  prepare(project, {
    pinned: JSON.parse(read('package.json') || '{}').packageManager,
    lockfileVersion: project.manager === 'pnpm' ? /^lockfileVersion: '?([\d.]+)/m.exec(read('pnpm-lock.yaml'))?.[1] : undefined,
    hasCorepack: spawnSync('corepack', ['--version']).status === 0,
  }).forEach(run);

  const options = { variant: INPUT_VARIANT, architecture: INPUT_ARCHITECTURE, yarn1 };
  const steps = commands(project, { ...options, keystore: '' }).length;
  for (let index = 0; index < steps; index++) {
    // `expo prebuild` makes the debug key, so it is looked for again before each step.
    run(commands(project, { ...options, keystore: previewKey(project.app) })[index]);
  }

  console.log('::group::TapBuild: Check the APK');
  const built = findApk(join(project.app, 'android', 'app', 'build', 'outputs', 'apk'), INPUT_ARCHITECTURE);
  const out = join(RUNNER_TEMP, 'tapbuild');
  mkdirSync(out, { recursive: true });
  const apk = resolve(out, `app-${BUILD_SHA.slice(0, 7)}.apk`);
  copyFileSync(built, apk);
  const { app, findings } = checkApk(apk);
  const report = join(out, 'tapbuild-report.json');
  writeFileSync(report, JSON.stringify(makeReport({
    appId: app?.id ?? project.appId ?? 'unknown', versionName: String(app?.version ?? ''), sizeBytes: statSync(apk).size, findings,
  })));
  console.log(readFileSync(report, 'utf8'));
  console.log('::endgroup::');
  appendFileSync(GITHUB_OUTPUT, `apk=${apk}\nreport=${report}\n`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    // The comment picks lines with "error:". After a failed command, its own output is the better explanation.
    console.log(error.explained ? error.message : `error: ${error.message}`);
    process.exitCode = 1;
  }
}
