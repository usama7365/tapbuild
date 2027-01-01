import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { commands, findApk, prepare } from '../scripts/build.js';

const EXPO = { kind: 'expo', manager: 'npm', root: '/w', app: '/w/apps/my app', hasAndroid: false, appId: null, name: 'x' };
const OPTIONS = { variant: 'release', architecture: 'arm64-v8a', keystore: '/w/apps/my app/debug.keystore', yarn1: false };
const shown = (project, options) => commands({ ...EXPO, ...project }, { ...OPTIONS, ...options });

test('installs with the lockfile, in the folder that has it', () => {
  for (const [manager, yarn1, expected] of [
    ['npm', false, ['npm', 'ci']],
    ['yarn', false, ['yarn', 'install', '--immutable']],
    ['yarn', true, ['yarn', 'install', '--frozen-lockfile']],
    ['pnpm', false, ['pnpm', 'install', '--frozen-lockfile']],
    ['bun', false, ['bun', 'install', '--frozen-lockfile']],
  ]) {
    const [install] = shown({ manager }, { yarn1 });
    assert.deepEqual([install.file, ...install.args.slice(0, expected.length - 1)], expected);
    assert.equal(install.cwd, '/w');
  }
});

test('prebuild only for an Expo app without an android folder', () => {
  const prebuild = shown({}).find(({ args }) => args.includes('prebuild'));
  assert.deepEqual([prebuild.file, ...prebuild.args], ['npx', 'expo', 'prebuild', '--platform', 'android', '--no-install']);
  assert.equal(prebuild.cwd, EXPO.app);
  for (const project of [{ hasAndroid: true }, { kind: 'react-native', hasAndroid: true }]) {
    assert.ok(!shown(project).some(({ args }) => args.includes('prebuild')));
  }
  assert.throws(() => shown({ kind: 'react-native' }), /no android folder/);
});

test('the Gradle build', () => {
  const gradle = shown({}).at(-1);
  assert.equal(gradle.cwd, join(EXPO.app, 'android'));
  for (const arg of [':app:assembleRelease', '-PreactNativeArchitectures=arm64-v8a', '--build-cache',
    `-Pandroid.injected.signing.store.file=${OPTIONS.keystore}`, '-Pandroid.injected.signing.store.password=android',
    '-Pandroid.injected.signing.key.alias=androiddebugkey', '-Pandroid.injected.signing.key.password=android']) {
    assert.ok(gradle.args.includes(arg), arg);
  }
  assert.ok(shown({}, { variant: 'stagingRelease' }).at(-1).args.includes(':app:assembleStagingRelease'));
  assert.throws(() => shown({}, { variant: 'release; rm -rf /' }), /variant/);
});

test('finds the APK', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'tapbuild-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const put = (name) => {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), '');
  };
  assert.throws(() => findApk(folder, 'arm64-v8a'), /no APK/);
  put('release/output-metadata.json');
  put('release/app-release.apk');
  assert.equal(findApk(folder, 'arm64-v8a'), join(folder, 'release', 'app-release.apk'));
  rmSync(join(folder, 'release'), { recursive: true });
  put('release/app-arm64-v8a-release.apk');
  put('release/app-x86-release.apk');
  assert.equal(findApk(folder, 'arm64-v8a'), join(folder, 'release', 'app-arm64-v8a-release.apk'));
  rmSync(join(folder, 'release'), { recursive: true });
  put('prod/release/app-prod-release.apk');
  put('staging/release/app-staging-release.apk');
  assert.throws(() => findApk(folder, 'arm64-v8a'), /app-prod-release\.apk.*app-staging-release\.apk.*variant/s);
});

test('gets the package manager in the right version', () => {
  const shownAs = (manager, pinned, lockfileVersion, hasCorepack = true) => prepare({ ...EXPO, manager }, { pinned, lockfileVersion, hasCorepack }).map(({ file, args }) => [file, ...args].join(' '));
  assert.deepEqual(shownAs('npm'), []);
  assert.deepEqual(shownAs('pnpm', 'pnpm@10.12.1+sha512.abc', '9.0'), ['corepack enable']);
  assert.deepEqual(shownAs('pnpm', undefined, '9.0'), ['npm install --global pnpm@10']);
  assert.deepEqual(shownAs('pnpm', undefined, '6.0'), ['npm install --global pnpm@8']);
  assert.deepEqual(shownAs('yarn', undefined, undefined), ['corepack enable']);
  // Node.js 25 and newer have no corepack.
  assert.deepEqual(shownAs('yarn', 'yarn@4.9.0', undefined, false), ['npm install --global corepack', 'corepack enable']);
  assert.deepEqual(shownAs('bun', 'bun@1.3.14'), ['npm install --global bun@1.3.14']);
  assert.deepEqual(shownAs('bun'), ['npm install --global bun']);
});
