const LEVELS = ['refused', 'soon'];
// True for every preview: it has the debug key, one processor type, and is an APK.
const ABOUT_PREVIEWS = ['signing', 'app-bundle', '64-bit', 'package-name'];

/** The facts that a build hands to the comment. */
export function makeReport({ appId, versionName, sizeBytes, findings }) {
  return {
    version: 1,
    appId,
    versionName,
    sizeBytes,
    // null if the app was not checked.
    findings: findings && findings.slice(0, 10).map(({ level, title }) => ({ level, title: title.slice(0, 200) })),
  };
}

/** Reads a report. A pull request can put anything in it, so what is not exactly as expected is null. */
export function readReport(text) {
  if (text.length > 65536) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const valid = data?.version === 1
    && typeof data.appId === 'string' && /^[A-Za-z][\w.]{0,254}$/.test(data.appId)
    && typeof data.versionName === 'string'
    && Number.isSafeInteger(data.sizeBytes) && data.sizeBytes >= 0
    && (data.findings === null || (Array.isArray(data.findings)
      && data.findings.every((finding) => LEVELS.includes(finding?.level) && typeof finding.title === 'string')));
  return valid ? makeReport({ ...data, versionName: data.versionName.slice(0, 100) }) : null;
}

/** What `willitship --json` found, without what is only true because this is a preview. */
export function previewFindings(json) {
  return json && json.flatMap(({ findings }) => findings)
    .filter(({ id, level }) => LEVELS.includes(level) && !ABOUT_PREVIEWS.includes(id))
    .map(({ level, title }) => ({ level, title }));
}
