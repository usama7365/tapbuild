// Each pattern takes linear time: a pull request decides what is in the log.
const STARTS = /^(e: |error\b[: ]|npm error|\* What went wrong:|SyntaxError|TypeError|ReferenceError|\[!\])/i;
const CONTAINS = /\berror:|Unable to resolve|\bERR_[A-Z]/;
const YARN = /error|failed|lockfile would have been/i;
const isError = (line) => STARTS.test(line.trimStart()) || CONTAINS.test(line) || (line.startsWith('➤ YN') && YARN.test(line));
const NOISE = /^npm error\s*$|^npm error (Clean install|Usage|Options|Run "npm help|A complete log|npm ci$|aliases:|-|\[|  )|^\s*$|^\* (Try|Get more help)|^> Run with |^\[Incubating\]|^FAILURE: Build failed with an exception/;

/** The lines of a build's log that say why it failed. Expects the log as GitHub's API returns it. */
export function errorLines(log) {
  // The reason is near the end, and more than this is not worth reading.
  const lines = log.slice(-5e6).split(/\r?\n/)
    .map((line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\u001b\[[\d;]*[A-Za-z]/g, '').trimEnd().slice(0, 300));
  const stop = lines.findIndex((line) => line.startsWith('##[error]'));
  const before = (stop === -1 ? lines : lines.slice(0, stop));
  // Everything since our last command. Before the first one, everything after the last closed group: GitHub
  // prints the commands of a step in a group of its own.
  const own = before.findLastIndex((line) => line.startsWith('##[group]TapBuild: '));
  const start = (own === -1 ? before.lastIndexOf('##[endgroup]') : own) + 1;
  const output = before.slice(start).filter((line) => line.trim() && !line.startsWith('##['));

  const found = [];
  for (let index = 0; index < output.length; index++) {
    if (!isError(output[index])) continue;
    found.push(output[index]);
    // Gradle explains an error in all lines up to "* Try:", other tools in the indented lines below it.
    const more = output[index].startsWith('* What went wrong') ? /./ : /^\s{2,}/;
    while (index + 1 < output.length && more.test(output[index + 1]) && !NOISE.test(output[index + 1])) found.push(output[++index]);
  }
  const useful = [...new Set(found)].filter((line) => !NOISE.test(line));
  return useful.length ? useful.slice(0, 25) : output.slice(-15);
}
