import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { doctor } from '../lib/doctor.js';
import { init } from '../lib/init.js';
import { workflows } from '../lib/workflows.js';

const BIN = fileURLToPath(new URL('../bin/tapbuild.js', import.meta.url));
const BUILD = '.github/workflows/tapbuild.yml';
const COMMENT = '.github/workflows/tapbuild-comment.yml';
const EXPO = { name: 'acme', dependencies: { expo: '1', 'react-native': '1' } };
const FILES = { 'package.json': EXPO, 'package-lock.json': '{}', 'app.json': { expo: { name: 'acme', android: { package: 'com.acme.app' } } } };

function folderWith(t, files, git = true) {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'tapbuild-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  if (git) execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: folder });
  return folder;
}
const git = (folder, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: folder, stdio: 'pipe' });
const read = (folder, file) => readFileSync(join(folder, file), 'utf8');
const tapbuild = (cwd, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });

test('init writes two files and says what it found', (t) => {
  const folder = folderWith(t, FILES);
  const { status, stdout } = tapbuild(folder, 'init');
  assert.equal(status, 0);
  assert.match(stdout, /Found +Expo app "acme", com\.acme\.app, npm/);
  assert.match(stdout, /Created +\.github\/workflows\/tapbuild\.yml\nCreated +\.github\/workflows\/tapbuild-comment\.yml/);
  assert.match(stdout, /Commit both files to your main branch/);
  assert.deepEqual({ [BUILD]: read(folder, BUILD), [COMMENT]: read(folder, COMMENT) }, workflows({ path: '.', branch: 'main' }));
});

test('init keeps a file that was changed, unless told otherwise', (t) => {
  const folder = folderWith(t, { ...FILES, [BUILD]: 'mine' });
  assert.throws(() => init(folder, {}), /tapbuild\.yml.*--force/s);
  assert.equal(read(folder, BUILD), 'mine');
  init(folder, { force: true });
  assert.notEqual(read(folder, BUILD), 'mine');
  assert.match(init(folder, {}).join('\n'), /Unchanged/);
});

test('an app in a subfolder, from the top or from inside', (t) => {
  const files = { 'pnpm-lock.yaml': '', 'package.json': { name: 'top' }, 'apps/my app/package.json': EXPO };
  for (const run of [(top) => init(top, { path: 'apps/my app' }), (top) => init(join(top, 'apps', 'my app'), {})]) {
    const folder = folderWith(t, files);
    run(folder);
    assert.match(read(folder, BUILD), /path: "apps\/my app"/);
  }
});

test('the default branch', (t) => {
  const folder = folderWith(t, FILES);
  git(folder, 'update-ref', 'refs/remotes/origin/develop', git(folder, 'commit-tree', '-m', 'x', git(folder, 'write-tree').toString().trim()).toString().trim());
  git(folder, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop');
  init(folder, {});
  assert.match(read(folder, BUILD), /branches: \["develop"\]/);
});

test('the workflows have only the rights they need', () => {
  const { [BUILD]: build, [COMMENT]: comment } = workflows({ path: '.', branch: 'main' });
  const rights = (text) => /^permissions:\n((?:  .*\n)+)/m.exec(text)[1].trim().split(/\n\s*/);
  assert.deepEqual(rights(build), ['contents: read']);
  assert.deepEqual(rights(comment), ['actions: read', 'pull-requests: write']);
  assert.equal((build + comment).match(/permissions:/g).length, 2);
  assert.doesNotMatch(build + comment, /pull_request_target|secrets\./);
  assert.match(build, /^  pull_request:$/m);
  assert.match(build, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  assert.match(build, /uses: usama7365\/tapbuild@v1/);
  assert.match(comment, /uses: usama7365\/tapbuild\/comment@v1/);
  assert.doesNotMatch(comment, /checkout/);
  assert.equal(/workflows: \["(.+)"\]/.exec(comment)[1], /^name: (.+)$/m.exec(build)[1]);
});

test('doctor', (t) => {
  const folder = folderWith(t, FILES);
  const problems = () => doctor(folder, {}).lines.join('\n');
  assert.equal(doctor(folder, {}).ok, false);
  assert.match(problems(), /tapbuild\.yml is missing/);
  init(folder, {});
  assert.match(problems(), /no GitHub remote/);
  git(folder, 'remote', 'add', 'origin', 'https://github.com/acme/app.git');
  assert.match(problems(), /not on .*main.* yet/);
  git(folder, 'add', '-A');
  git(folder, 'commit', '-qm', 'x');
  git(folder, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.deepEqual(doctor(folder, {}).ok, true, problems());
  writeFileSync(join(folder, COMMENT), read(folder, COMMENT).replace('["TapBuild"]', '["Other"]'));
  assert.match(problems(), /does not wait for/);
  writeFileSync(join(folder, COMMENT), read(folder, COMMENT).replace('["Other"]', '\n      - Lint\n      - TapBuild'));
  assert.equal(doctor(folder, {}).ok, true, problems());
  writeFileSync(join(folder, COMMENT), read(folder, COMMENT).replaceAll('\n', '\r\n'));
  assert.equal(doctor(folder, {}).ok, true, 'Windows line endings');
  rmSync(join(folder, 'package-lock.json'));
  assert.match(problems(), /lockfile/);
});

test('doctor finds the subfolder that init wrote down', (t) => {
  const folder = folderWith(t, { 'pnpm-lock.yaml': '', 'package.json': { name: 'top' }, 'apps/my app/package.json': EXPO });
  init(folder, { path: 'apps/my app' });
  assert.doesNotMatch(doctor(folder, {}).lines.join('\n'), /subfolder/);
});

test('the comment job is short, and one at a time for each branch', () => {
  const comment = workflows({ path: '.', branch: 'main' })[COMMENT];
  assert.match(comment, /timeout-minutes: 5/);
  assert.match(comment, /concurrency:\n  group: .*head_repository\.full_name.*head_branch/);
});

test('errors are one sentence', (t) => {
  for (const [folder, args, expected] of [
    [folderWith(t, FILES, false), ['init'], /not a git repository/],
    [folderWith(t, { 'package.json': {} }), ['init'], /not a React Native app/],
    [folderWith(t, FILES), ['init', '--nope'], /--nope/],
    [folderWith(t, FILES), ['build'], /build/],
  ]) {
    const { status, stdout, stderr } = tapbuild(folder, ...args);
    assert.equal(status, 2, args.join(' '));
    assert.equal(stdout, '');
    assert.match(stderr, expected);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
  assert.match(tapbuild('.', '--help').stdout, /tapbuild init/);
  assert.match(tapbuild('.', '--version').stdout, /^\d+\.\d+\.\d+\n$/);
});
