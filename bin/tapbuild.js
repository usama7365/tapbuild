#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { doctor } from '../lib/doctor.js';
import { init } from '../lib/init.js';

const HELP = `An install link for your React Native or Expo app on every pull request.

  npx tapbuild init      Add the two GitHub workflow files
  npx tapbuild doctor    Check the setup

Options
  --path <folder>        The app's folder, if it is not this one
  --force                Replace workflow files that were changed
  --version, --help

https://github.com/usama7365/tapbuild`;

try {
  const { values, positionals: [command, ...rest] } = parseArgs({
    allowPositionals: true,
    options: { path: { type: 'string' }, force: { type: 'boolean' }, version: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  } else if (values.help || !command) {
    console.log(HELP);
  } else if (command === 'init' && !rest.length) {
    console.log(init(process.cwd(), values).join('\n'));
  } else if (command === 'doctor' && !rest.length) {
    const { ok, lines } = doctor(process.cwd(), values);
    console.log(lines.join('\n'));
    process.exitCode = ok ? 0 : 1;
  } else {
    throw new Error(`Unknown command: ${[command, ...rest].join(' ')}. See: npx tapbuild --help`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
