// Runs after the preview build, with the right to write comments. It reads what the build left behind
// as plain text, and never runs or checks out code from the pull request.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MARKER, render } from '../lib/comment.js';
import { errorLines } from '../lib/log.js';
import { readReport } from '../lib/report.js';

/** A detail that GitHub does not give us is left out. The comment is written anyway. */
async function optional(read) {
  try {
    return await read();
  } catch (error) {
    console.log(error.message);
    return null;
  }
}

const newest = (artifacts, test) => artifacts.filter(({ name, expired }) => !expired && test(name)).sort((a, b) => b.id - a.id)[0];

async function artifactsOf(api, runId) {
  return (await api('GET', `/actions/runs/${runId}/artifacts?per_page=100`)).artifacts;
}

async function reportFrom(api, artifacts) {
  const artifact = newest(artifacts, (name) => name === 'tapbuild-report.json');
  if (!artifact || artifact.size_in_bytes > 65536) return null;
  return readReport(await api('GET', `/actions/artifacts/${artifact.id}/zip`));
}

/** Size of the app on the default branch, or null if it was never built there. */
async function sizeOnMain(api, { repository, workflow_run: { workflow_id: workflow } }) {
  const branch = encodeURIComponent(repository.default_branch);
  const { workflow_runs: [last] } = await api('GET', `/actions/workflows/${workflow}/runs?branch=${branch}&event=push&status=success&per_page=1`);
  return last ? (await reportFrom(api, await artifactsOf(api, last.id)))?.sizeBytes ?? null : null;
}

async function ownComment(api, pull) {
  for (let page = 1; ; page++) {
    const comments = await api('GET', `/issues/${pull}/comments?per_page=100&page=${page}`);
    const own = comments.find(({ user, body }) => user?.login === 'github-actions[bot]' && body.startsWith(MARKER));
    if (own || comments.length < 100) return own;
  }
}

/** Writes or updates the comment for the build in `event`. `api` is the only way to GitHub. */
export async function run({ event, api, qr }) {
  const build = event.workflow_run;
  const source = build.head_repository;
  if (!['success', 'failure', 'timed_out'].includes(build.conclusion) || !source) return 'skipped';

  // For a fork, GitHub leaves `pull_requests` empty, so the pull request is found by its branch. If the
  // commits differ, a newer build is on its way.
  const pulls = await api('GET', `/pulls?state=open&head=${encodeURIComponent(`${source.owner.login}:${build.head_branch}`)}`);
  // One branch can have several pull requests. Within a repository, GitHub says which one was built.
  const built = build.pull_requests ?? [];
  const pull = pulls.find(({ number, head }) => head.sha === build.head_sha && (!built.length || built.some((one) => one.number === number)));
  if (!pull) return 'skipped';

  const state = {
    sha: build.head_sha,
    runUrl: build.html_url,
    seconds: (Date.parse(build.updated_at) - Date.parse(build.run_started_at)) / 1000,
    fork: source.full_name === event.repository.full_name ? null : source.owner.login,
  };
  const artifacts = build.conclusion === 'success' ? await artifactsOf(api, build.id) : [];
  const apk = newest(artifacts, (name) => name === `app-${build.head_sha.slice(0, 7)}.apk`);
  if (apk) {
    state.apkUrl = `${build.html_url}/artifacts/${apk.id}`;
    state.report = await optional(() => reportFrom(api, artifacts));
    state.baseSize = state.report && await optional(() => sizeOnMain(api, event));
    state.baseName = event.repository.default_branch;
    state.qr = qr(state.apkUrl);
  } else {
    state.errorLines = await optional(async () => {
      const { jobs } = await api('GET', `/actions/runs/${build.id}/jobs?per_page=100`);
      const failed = jobs.find(({ conclusion }) => ['failure', 'timed_out'].includes(conclusion));
      // GitHub's log and not a file from the build: GitHub has already replaced secrets in it.
      return failed ? errorLines(await api('GET', `/actions/jobs/${failed.id}/logs`)) : [];
    }) ?? [];
  }

  const own = await ownComment(api, pull.number);
  const body = { body: render(state) };
  if (own) await api('PATCH', `/issues/comments/${own.id}`, body);
  else await api('POST', `/issues/${pull.number}/comments`, body);
  return own ? 'updated' : 'created';
}

async function github(method, path, body) {
  const response = await fetch(`${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${path}`);
  return /\/(logs|zip)$/.test(path) ? response.text() : response.json();
}

function drawQr(url) {
  const { status, stdout } = spawnSync('qrencode', ['-t', 'UTF8', '-m', '2', url], { encoding: 'utf8' });
  return status === 0 ? stdout.trimEnd() : null;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  console.log(await run({ event, api: github, qr: drawQr }));
}
