export const MARKER = '<!-- tapbuild -->';

const clean = (text) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');

/** Makes text from a build harmless. Plain words stay as they are, anything else becomes a code span. */
export function escape(text) {
  const line = clean(text.replace(/\s+/g, ' ')).trim();
  const plain = /^[A-Za-z][\w ,.()'%+:/-]*$/.test(line) && !/:\/\/|www\.|__|\bGH-\d/i.test(line);
  return plain ? line : `\`${line.replaceAll('`', "'") || ' '}\``;
}

const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

function size({ sizeBytes }, baseSize, baseName) {
  if (baseSize === null) return megabytes(sizeBytes);
  const change = sizeBytes - baseSize;
  if (Math.abs(change) < 50000) return `${megabytes(sizeBytes)}, same as ${baseName}`;
  return `${megabytes(sizeBytes)}, ${megabytes(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than ${baseName}`;
}

function success({ sha, seconds, apkUrl, report, baseSize, baseName = 'main', qr }) {
  const lines = [
    `### Android build of ${sha.slice(0, 7)}, ready in ${Math.max(1, Math.round(seconds / 60))} min`,
    '',
    `**[Install on your phone](${apkUrl})** (sign in to GitHub on your phone first)`,
  ];
  if (report) {
    const { findings } = report;
    lines.push('', `- Size: ${size(report, baseSize, escape(baseName))}`);
    if (findings) lines.push(`- Google Play: ${findings.length ? `${findings.length} problem${findings.length === 1 ? '' : 's'}` : 'No problems found'}`);
    for (const { level, title } of findings ?? []) lines.push(`  - ${level === 'soon' ? 'Soon: ' : ''}${escape(title)}`);
  }
  if (qr) lines.push('', '<details>', '<summary>QR code</summary>', '', '```', qr, '```', '', '</details>');
  return lines;
}

function failure({ sha, runUrl, errorLines }) {
  const lines = [`### Android build of ${sha.slice(0, 7)} failed`, ''];
  const shown = errorLines.slice(0, 50).map((line) => clean(line).replaceAll('`', "'").slice(0, 300));
  if (shown.length) lines.push('```', ...shown, '```', '');
  return [...lines, `[The whole log](${runUrl})`];
}

/** The text of the comment on the pull request. */
export function render(state) {
  const lines = [MARKER, ...(state.errorLines ? failure(state) : success(state))];
  if (state.fork) lines.push('', `This app contains code from the fork of ${escape(state.fork)}.`);
  return lines.join('\n');
}
