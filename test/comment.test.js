import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKER, escape, render } from '../lib/comment.js';
import { makeReport } from '../lib/report.js';

const report = (fields) => makeReport({ appId: 'com.acme', versionName: '1', sizeBytes: 35107775, findings: [], ...fields });
const BASE = { sha: '4f2a91c0000000000000000000000000000000ff', runUrl: 'https://github.com/a/b/actions/runs/1', seconds: 431, fork: null };
const OK = { ...BASE, apkUrl: 'https://github.com/a/b/actions/runs/1/artifacts/2', report: report(), baseSize: null, qr: null };

test('a build that worked', () => {
  const text = render({ ...OK, baseSize: 34807775 });
  assert.ok(text.startsWith(MARKER));
  for (const part of ['4f2a91c', 'ready in 7 min', `](${OK.apkUrl})`, '35.1 MB', '0.3 MB more than main', 'No problems found']) assert.ok(text.includes(part), part);
  assert.match(render({ ...OK, baseSize: 36000000 }), /0\.9 MB less than main/);
  assert.match(render({ ...OK, baseSize: 35100000 }), /same as main/);
  assert.doesNotMatch(render(OK), /main/);
});

test('store problems', () => {
  const findings = [{ level: 'refused', title: 'Targets Android API 35, needs 36' }, { level: 'soon', title: 'Something later' }];
  assert.match(render({ ...OK, report: report({ findings: findings.slice(0, 1) }) }), /1 problem\b[\s\S]*Targets Android API 35, needs 36/);
  assert.match(render({ ...OK, report: report({ findings }) }), /2 problems[\s\S]*Something later/);
});

test('without a report the link is still there', () => {
  const text = render({ ...OK, report: null });
  assert.ok(text.includes(OK.apkUrl));
  assert.doesNotMatch(text, /MB|Google Play/);
});

test('the QR code is folded up', () => {
  assert.match(render({ ...OK, qr: '██ ▄▄\n██ █ ' }), /<details>\s*<summary>QR code<\/summary>[\s\S]*██ ▄▄\n██ █ [\s\S]*<\/details>/);
  assert.doesNotMatch(render(OK), /QR/);
});

test('a build that failed', () => {
  const text = render({ ...BASE, errorLines: ['error: cannot find symbol', '  Foo'] });
  assert.match(text, /failed/);
  assert.ok(text.includes('```\nerror: cannot find symbol\n  Foo\n```'));
  assert.ok(text.includes(BASE.runUrl));
});

test('a fork is named', () => {
  assert.match(render({ ...OK, fork: 'someone' }), /This app contains code from the fork of someone\./);
  assert.match(render({ ...BASE, errorLines: [], fork: 'someone' }), /fork of someone/);
});

test('text from a build cannot do anything', () => {
  const bad = '@everyone [x](http://a) <img src=x> ``` **b** #1\n# title www.a.com';
  const safe = escape(bad);
  assert.match(safe, /^`[^`\n]+`$/, 'one code span');
  assert.equal(escape('Targets Android API 35, needs 36'), 'Targets Android API 35, needs 36');
  for (const text of ['see http://a.b', 'www.a.com', '@team', '#12', 'a@b.co', '*x*', '- x', '1. x']) assert.match(escape(text), /^`[^`]+`$/, text);
  const failed = render({ ...BASE, errorLines: ['```', bad, '   ````', '\u001b[31mred', '<!-- tapbuild -->'] });
  assert.equal(failed.match(/```/g).length, 2, 'the code block is not closed early');
  assert.ok(!failed.includes('\u001b'));
});

test('never longer than GitHub accepts', () => {
  const long = Array.from({ length: 5000 }, () => 'x'.repeat(300));
  const text = render({ ...BASE, errorLines: long });
  assert.ok(text.length <= 60000);
  assert.equal(text.match(/```/g).length, 2);
});

test('says nothing about Google Play if it was not checked', () => {
  assert.doesNotMatch(render({ ...OK, report: report({ findings: null }) }), /Google Play/);
});

test('uses the name of the default branch', () => {
  assert.match(render({ ...OK, baseSize: 36000000, baseName: 'develop' }), /less than develop/);
});

test('no references to issues', () => {
  assert.match(escape('see GH-12'), /^`/);
});
