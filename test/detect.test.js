import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { detect } from '../lib/detect.js';

const EXPO = { name: 'acme', dependencies: { expo: '~58.0.0', 'react-native': '0.88.2' } };
const BARE = { name: 'acme', dependencies: { 'react-native': '0.88.2' } };

/** A git repository with these files. An object becomes JSON. */
function project(t, files) {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'tapbuild-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = join(folder, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  execFileSync('git', ['init', '-q'], { cwd: folder });
  execFileSync('git', ['add', '-A'], { cwd: folder, stdio: 'ignore' });
  return folder;
}

test('an Expo app with npm', (t) => {
  const folder = project(t, {
    'package.json': EXPO, 'package-lock.json': '{}',
    'app.json': { expo: { name: 'Acme', android: { package: 'com.acme.app' } } },
  });
  assert.deepEqual(detect(folder), {
    kind: 'expo', manager: 'npm', root: folder, app: folder, hasAndroid: false, appId: 'com.acme.app', name: 'Acme',
  });
});

test('app.config.js is not run', (t) => {
  const folder = project(t, { 'package.json': EXPO, 'yarn.lock': '', 'app.config.js': 'throw new Error("ran")' });
  const found = detect(folder);
  assert.deepEqual([found.appId, found.manager, found.name], [null, 'yarn', 'acme']);
});

test('a plain React Native app, with Groovy or Kotlin build files', (t) => {
  for (const [file, text] of [
    ['android/app/build.gradle', 'android {\n  defaultConfig {\n    applicationId "com.acme"\n'],
    ['android/app/build.gradle.kts', 'android { defaultConfig { applicationId = "com.acme" } }'],
  ]) {
    const found = detect(project(t, { 'package.json': BARE, 'package-lock.json': '{}', [file]: text }));
    assert.deepEqual([found.kind, found.appId, found.hasAndroid], ['react-native', 'com.acme', true]);
  }
});

test('an android folder that git ignores was made by expo prebuild', (t) => {
  const folder = project(t, {
    'package.json': EXPO, 'package-lock.json': '{}', '.gitignore': '/android\n',
    'android/app/build.gradle': 'applicationId "com.old"', 'app.json': { expo: { android: { package: 'com.acme' } } },
  });
  assert.deepEqual([detect(folder).hasAndroid, detect(folder).appId], [false, 'com.acme']);
});

test('an app in a pnpm workspace, in a folder with a space', (t) => {
  const folder = project(t, { 'package.json': { name: 'top' }, 'pnpm-lock.yaml': '', 'apps/my app/package.json': EXPO });
  const found = detect(join(folder, 'apps', 'my app'));
  assert.deepEqual([found.manager, found.root, found.app], ['pnpm', folder, join(folder, 'apps', 'my app')]);
  assert.throws(() => detect(folder), /--path "apps\/my app"/);
});

test('bun, with either lockfile', (t) => {
  for (const lock of ['bun.lock', 'bun.lockb']) {
    assert.equal(detect(project(t, { 'package.json': EXPO, [lock]: '' })).manager, 'bun');
  }
});

test('says what is missing', (t) => {
  assert.throws(() => detect(project(t, { 'package.json': EXPO })), /lockfile/);
  assert.throws(() => detect(project(t, { 'package.json': { name: 'x' }, 'yarn.lock': '' })), /not a React Native app/);
  assert.throws(() => detect(project(t, { 'readme.md': '' })), /package\.json/);
});

test('a broken app.json does not stop it', (t) => {
  assert.equal(detect(project(t, { 'package.json': EXPO, 'yarn.lock': '', 'app.json': '{' })).appId, null);
});
