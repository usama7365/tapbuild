const ERROR = /^\s*(e: |error\b[: ]|.*\berror:|npm error|\* What went wrong:|.*Unable to resolve|SyntaxError|TypeError|ReferenceError|\[!\]|.*(ERR_|YN\d{4}: .*(error|failed)))/i;
const NOISE = /^npm error\s*$|^npm error (Clean install|Usage|Options|Run "npm help|A complete log|npm ci$|aliases:|-|\[|  )|^\s*$|^\* (Try|Get more help)|^> Run with |^\[Incubating\]|^FAILURE: Build failed with an exception/;

/** The lines of a build's log that say why it failed. Expects the log as GitHub's API returns it. */
export function errorLines(log) {
  const lines = log.split(/\r?\n/)
    .map((line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\u001b\[[\d;]*[A-Za-z]/g, '').trimEnd().slice(0, 300));
  const stop = lines.findIndex((line) => line.startsWith('##[error]'));
  const before = (stop === -1 ? lines : lines.slice(0, stop));
  // The commands of a step are printed in a group before they run. They are not its output.
  const start = before.lastIndexOf('##[endgroup]') + 1;
  const output = before.slice(start).filter((line) => line.trim() && !line.startsWith('##['));

  const found = [];
  for (let index = 0; index < output.length; index++) {
    if (!ERROR.test(output[index])) continue;
    found.push(output[index]);
    // Gradle explains an error in all lines up to "* Try:", other tools in the indented lines below it.
    const more = output[index].startsWith('* What went wrong') ? /./ : /^\s{2,}/;
    while (index + 1 < output.length && more.test(output[index + 1]) && !NOISE.test(output[index + 1])) found.push(output[++index]);
  }
  const useful = [...new Set(found)].filter((line) => !NOISE.test(line));
  return useful.length ? useful.slice(0, 25) : output.slice(-15);
}
