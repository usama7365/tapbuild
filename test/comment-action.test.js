import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MARKER } from '../lib/comment.js';
import { makeReport } from '../lib/report.js';
import { run } from '../scripts/comment.js';

const SHA = '4f2a91c0000000000000000000000000000000ff';
const BOT = { login: 'github-actions[bot]' };
const report = (sizeBytes) => JSON.stringify(makeReport({ appId: 'com.acme', versionName: '1', sizeBytes, findings: [] }));

function setup({ run: fields, pulls, comments = [], answers = {} } = {}) {
  const event = {
    repository: { full_name: 'acme/app', default_branch: 'main' },
    workflow_run: {
      id: 7, workflow_id: 3, head_sha: SHA, head_branch: 'fix/a b', conclusion: 'success', html_url: 'https://github.com/acme/app/actions/runs/7',
      run_started_at: '2027-01-02T10:00:00Z', updated_at: '2027-01-02T10:07:00Z',
      head_repository: { full_name: 'acme/app', owner: { login: 'acme' } }, ...fields,
    },
  };
  const written = [];
  const routes = {
    'GET /pulls?state=open&head=acme%3Afix%2Fa%20b': pulls ?? [{ number: 12, head: { sha: SHA } }],
    'GET /actions/runs/7/artifacts?per_page=100': { artifacts: [
      { id: 70, name: 'app-4f2a91c.apk', size_in_bytes: 35000000 }, { id: 71, name: 'tapbuild-report.json', size_in_bytes: 200 }] },
    'GET /actions/artifacts/71/zip': report(35000000),
    'GET /actions/workflows/3/runs?branch=main&event=push&status=success&per_page=1': { workflow_runs: [{ id: 5 }] },
    'GET /actions/runs/5/artifacts?per_page=100': { artifacts: [{ id: 51, name: 'tapbuild-report.json', size_in_bytes: 200 }] },
    'GET /actions/artifacts/51/zip': report(34000000),
    'GET /issues/12/comments?per_page=100&page=1': comments,
    'GET /actions/runs/7/jobs?per_page=100': { jobs: [{ id: 90, conclusion: 'success' }, { id: 91, conclusion: 'failure' }] },
    'GET /actions/jobs/91/logs': '2027-01-02T10:00:00.0000000Z npm error code EUSAGE\n',
    ...answers,
  };
  const api = async (method, path, body) => {
    if (method !== 'GET') return void written.push({ method, path, text: body.body });
    if (!(`GET ${path}` in routes)) throw new Error(`unexpected ${path}`);
    return routes[`GET ${path}`];
  };
  return { event, api, qr: () => 'QR-CODE', written };
}

test('comments on a build that worked', async () => {
  const world = setup();
  assert.equal(await run(world), 'created');
  assert.deepEqual(world.written.map(({ method, path }) => [method, path]), [['POST', '/issues/12/comments']]);
  const { text } = world.written[0];
  for (const part of ['runs/7/artifacts/70', 'ready in 7 min', '35.0 MB, 1.0 MB more than main', 'QR-CODE']) assert.ok(text.includes(part), part);
});

test('a fork is found by its owner, and named', async () => {
  const world = setup({ run: { head_repository: { full_name: 'someone/app', owner: { login: 'someone' } } },
    answers: { 'GET /pulls?state=open&head=someone%3Afix%2Fa%20b': [{ number: 12, head: { sha: SHA } }] } });
  assert.equal(await run(world), 'created');
  assert.match(world.written[0].text, /fork of someone/);
});

test('says nothing when there is nothing to say', async () => {
  for (const world of [
    setup({ pulls: [] }),
    setup({ pulls: [{ number: 12, head: { sha: 'newer' } }] }),
    setup({ run: { conclusion: 'cancelled' } }),
    setup({ run: { conclusion: 'skipped' } }),
    setup({ run: { head_repository: null } }),
  ]) {
    assert.equal(await run(world), 'skipped');
    assert.deepEqual(world.written, []);
  }
});

test('updates its own comment, and no other', async () => {
  const comments = [{ id: 1, user: { login: 'someone' }, body: `${MARKER} mine` }, { id: 2, user: BOT, body: 'from another tool' }];
  let world = setup({ comments });
  assert.equal(await run(world), 'created');
  world = setup({ comments: [...comments, { id: 3, user: BOT, body: `${MARKER}\nold` }] });
  assert.equal(await run(world), 'updated');
  assert.deepEqual([world.written[0].method, world.written[0].path], ['PATCH', '/issues/comments/3']);
});

test('finds its comment on the second page', async () => {
  const page = Array.from({ length: 100 }, (_, id) => ({ id, user: { login: 'x' }, body: '' }));
  const world = setup({ comments: page, answers: { 'GET /issues/12/comments?per_page=100&page=2': [{ id: 300, user: BOT, body: MARKER }] } });
  assert.equal(await run(world), 'updated');
});

test('shows why a build failed', async () => {
  const world = setup({ run: { conclusion: 'failure' } });
  assert.equal(await run(world), 'created');
  assert.match(world.written[0].text, /failed[\s\S]*npm error code EUSAGE/);
});

test('a missing or strange report only costs the details', async () => {
  for (const answers of [
    { 'GET /actions/artifacts/71/zip': '{"version":1}' },
    { 'GET /actions/runs/7/artifacts?per_page=100': { artifacts: [{ id: 70, name: 'app-4f2a91c.apk' }, { id: 71, name: 'tapbuild-report.json', size_in_bytes: 9e9 }] }, 'GET /actions/artifacts/71/zip': null },
  ]) {
    const world = setup({ answers });
    await run(world);
    assert.ok(world.written[0].text.includes('artifacts/70'));
    assert.doesNotMatch(world.written[0].text, /MB/);
  }
  const world = setup({ answers: { 'GET /actions/workflows/3/runs?branch=main&event=push&status=success&per_page=1': { workflow_runs: [] } } });
  await run(world);
  assert.match(world.written[0].text, /35\.0 MB$/m);
});

test('a build that worked but has no APK is a failure', async () => {
  const world = setup({ answers: { 'GET /actions/runs/7/artifacts?per_page=100': { artifacts: [{ id: 70, name: 'evil.apk' }] } } });
  await run(world);
  assert.match(world.written[0].text, /failed/);
});

test('the comment action runs no code from the pull request', () => {
  const text = readFileSync(new URL('../comment/action.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /checkout|npm |npx /);
});

test('GitHub refusing a detail does not cost the comment', async () => {
  const gone = () => { throw new Error('GitHub answered 410'); };
  const withErrors = (world, paths) => {
    const { api } = world;
    world.api = (method, path, body) => (paths.includes(path) ? gone() : api(method, path, body));
    return world;
  };
  for (const path of ['/actions/artifacts/51/zip', '/actions/artifacts/71/zip', '/actions/workflows/3/runs?branch=main&event=push&status=success&per_page=1']) {
    const world = withErrors(setup(), [path]);
    assert.equal(await run(world), 'created', path);
    assert.ok(world.written[0].text.includes('artifacts/70'), path);
  }
  const failed = withErrors(setup({ run: { conclusion: 'failure' } }), ['/actions/jobs/91/logs']);
  assert.equal(await run(failed), 'created');
  assert.match(failed.written[0].text, /failed[\s\S]*The whole log/);
});

test('an expired report is not downloaded', async () => {
  const world = setup({ answers: { 'GET /actions/runs/5/artifacts?per_page=100': { artifacts: [{ id: 999, name: 'tapbuild-report.json', size_in_bytes: 9, expired: true }] } } });
  await run(world);
  assert.match(world.written[0].text, /35\.0 MB$/m);
});

test('one branch with two pull requests', async () => {
  const pulls = [{ number: 11, head: { sha: SHA } }, { number: 12, head: { sha: SHA } }];
  const world = setup({ pulls, run: { pull_requests: [{ number: 12 }] } });
  await run(world);
  assert.equal(world.written[0].path, '/issues/12/comments');
});
