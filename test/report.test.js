import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeReport, previewFindings, readReport } from '../lib/report.js';

const GOOD = { appId: 'com.acme.app', versionName: '1.2.0', sizeBytes: 35107775, findings: [{ level: 'refused', title: 'Targets Android API 35' }] };

test('a report survives the trip', () => {
  assert.deepEqual(readReport(JSON.stringify(makeReport(GOOD))), makeReport(GOOD));
});

test('a report that is not valid is null', () => {
  const change = (fields) => JSON.stringify({ ...makeReport(GOOD), ...fields });
  for (const text of ['', '{', 'null', '[]', '"x"', change({ appId: 5 }), change({ appId: 'com.acme app' }), change({ appId: '1com' }),
    change({ sizeBytes: -1 }), change({ sizeBytes: '5' }), change({ sizeBytes: null }), change({ versionName: {} }),
    change({ findings: 'none' }), change({ findings: [null] }), change({ findings: [{ level: 'refused', title: 5 }] }),
    change({ findings: [{ level: '<b>', title: 'x' }] }), change({ extra: 'x'.repeat(70000) })]) {
    assert.equal(readReport(text), null, text.slice(0, 90));
  }
});

test('long and unknown things are cut', () => {
  const findings = Array.from({ length: 30 }, () => ({ level: 'soon', title: 'x'.repeat(500), detail: 'y' }));
  const report = readReport(JSON.stringify({ ...makeReport(GOOD), findings, extra: 1 }));
  assert.equal(report.findings.length, 10);
  assert.deepEqual(report.findings[0], { level: 'soon', title: 'x'.repeat(200) });
  assert.equal('extra' in report, false);
});

test('findings about the preview itself are left out', () => {
  const finding = (id, level) => ({ id, level, title: id, detail: '', fix: '' });
  const json = [{ findings: [finding('signing', 'refused'), finding('app-bundle', 'warn'), finding('64-bit', 'refused'),
    finding('package-name', 'refused'), finding('target-sdk', 'refused'), finding('target-sdk', 'soon'), finding('vpn', 'declare')] }];
  assert.deepEqual(previewFindings(json), [{ level: 'refused', title: 'target-sdk' }, { level: 'soon', title: 'target-sdk' }]);
});

test('not checked is not the same as no problems', () => {
  const report = readReport(JSON.stringify(makeReport({ ...GOOD, findings: null })));
  assert.equal(report.findings, null);
  assert.equal(previewFindings(null), null);
});
