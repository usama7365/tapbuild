import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { errorLines } from '../lib/log.js';

const read = (name) => errorLines(readFileSync(new URL(`logs/${name}.txt`, import.meta.url), 'utf8'));
const stamp = (lines) => lines.map((line) => `2027-01-02T10:00:00.1234567Z ${line}`).join('\n');

test('npm: the reason, without the help text', () => {
  const lines = read('npm');
  assert.match(lines.join('\n'), /can only install packages when your package\.json[\s\S]*react-native-screens@4\.31\.0 does not satisfy/);
  assert.doesNotMatch(lines.join('\n'), /legacy-bundling|strict-peer-deps/);
});

test('Gradle: what went wrong', () => {
  const lines = read('gradle');
  assert.match(lines.join('\n'), /Could not find com\.acme:does-not-exist:1\.0/);
  assert.doesNotMatch(lines.join('\n'), /stacktrace|help\.gradle\.org/);
});

test('Kotlin: the line in the source comes first', () => {
  assert.match(read('kotlin')[0], /MainActivity\.kt:66:19 Initializer type mismatch/);
});

test('Metro: the file that is missing', () => {
  const text = read('metro').join('\n');
  assert.match(text, /Unable to resolve/);
  assert.match(text, /does-not-exist/);
});

test('an unknown error: the last lines before GitHub stops', () => {
  const log = stamp([...Array.from({ length: 40 }, (_, index) => `line ${index}`), '', '##[error]Process completed with exit code 1.', 'Post job cleanup.', 'more']);
  assert.deepEqual(errorLines(log), Array.from({ length: 15 }, (_, index) => `line ${index + 25}`));
});

test('clean, short, and still masked', () => {
  const lines = errorLines(stamp(['\u001b[31merror: token *** refused\u001b[0m', `error: ${'x'.repeat(900)}`, '##[error]Process completed with exit code 1.']));
  assert.equal(lines[0], 'error: token *** refused');
  assert.equal(lines[1].length, 300);
  for (const name of ['npm', 'gradle', 'kotlin', 'metro']) {
    assert.ok(read(name).length > 0 && read(name).length <= 25, name);
    assert.ok(read(name).every((line) => !/^\d{4}-\d\d-\d\dT|\u001b|^##\[/.test(line)), name);
  }
  assert.deepEqual(errorLines(''), []);
});

test('yarn groups its own output, its error is found anyway', () => {
  const log = stamp(['##[endgroup]', '##[group]TapBuild: Install packages', '➤ YN0000: · Yarn 4.19.0', '##[group]Resolution step', '##[endgroup]',
    '##[group]Post-resolution validation', '➤ YN0028: │ The lockfile would have been modified by this install, which is explicitly forbidden.', '##[endgroup]',
    '➤ YN0000: · Failed with errors in 0s 42ms', '##[error]Process completed with exit code 1.']);
  assert.match(errorLines(log)[0], /YN0028.*lockfile would have been modified/);
});

test('a hostile log takes no time', () => {
  const log = stamp(Array.from({ length: 60000 }, () => `${' '.repeat(150)}${'YN0000: '.repeat(18)}`));
  const start = performance.now();
  errorLines(log);
  assert.ok(performance.now() - start < 4000, `${performance.now() - start} ms`);
});
