/** The two workflow files, by path. */
export function workflows({ path, branch }) {
  const settings = path === '.' ? '' : `        with:\n          path: ${JSON.stringify(path)}\n`;
  return {
    '.github/workflows/tapbuild.yml': `# Builds an installable Android app for every pull request. https://github.com/usama7365/tapbuild
name: TapBuild
on:
  pull_request:
  push:
    # Fills the cache, and records the size that pull requests are compared with.
    branches: [${JSON.stringify(branch)}]
# This runs code from pull requests, so it can only read. Do not add secrets or more rights here.
permissions:
  contents: read
concurrency:
  group: tapbuild-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
  android:
    runs-on: ubuntu-latest
    timeout-minutes: 60
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: usama7365/tapbuild@v1
${settings}`,
    '.github/workflows/tapbuild-comment.yml': `# Writes the install link on the pull request when the build has finished.
name: TapBuild comment
on:
  workflow_run:
    workflows: ["TapBuild"]
    types: [completed]
# This can write comments, so it must never check out or run code from a pull request.
permissions:
  actions: read
  pull-requests: write
concurrency:
  group: tapbuild-comment-\${{ github.event.workflow_run.head_repository.full_name }}-\${{ github.event.workflow_run.head_branch }}
jobs:
  comment:
    if: github.event.workflow_run.event == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: usama7365/tapbuild/comment@v1
`,
  };
}
