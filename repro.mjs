// Installs the app, then type-checks metro.config.ts, which imports withTamagui
// from @tamagui/cli/metro (a re-export of @tamagui/metro-plugin), twice: with
// the declarations the installed packages ship, and with the ones tamagui's
// main branch has now.
//
// Exit status: 1 while main's declarations still make the check fail where
// metro.config.ts assigns withTamagui's result, 0 once it passes, 2 when a step
// fails before the check or the check fails for another reason.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { release, platform, arch } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(root, 'package.json'));
const repository = 'tamagui/tamagui';
const typesPath = 'code/compiler/metro-plugin/types';
const cliMetroPath = 'code/core/cli/metro.d.ts';
const assignment = 'metro.config.ts(5,7): error TS';

/**
 * @param {string} message
 * @returns {never}
 */
function stop(message) {
  console.log(`RESULT: STEP FAILED: ${message}`);
  process.exit(2);
}

/** @param {string} name */
function versionOf(name) {
  return require(`${name}/package.json`).version;
}

/** @param {string} project */
function typeCheck(project) {
  const tsc = require.resolve('typescript/bin/tsc');
  const run = spawnSync(process.execPath, [tsc, '--noEmit', '--pretty', 'false', '-p', project], {
    cwd: root,
    encoding: 'utf8',
  });
  if (run.error) stop(`tsc did not start: ${run.error.message}`);
  const output = `${run.stdout}${run.stderr}`.trim();
  console.log(output === '' ? '(no diagnostics)' : output);
  const lines = output === '' ? [] : output.split(/\r?\n/);
  const errors = lines.filter((line) => /error TS\d+:/.test(line));
  const defect = errors.filter((line) => line.startsWith(assignment));
  return { status: run.status, errors, defect };
}

/**
 * @param {string} url
 * @param {Record<string, string>} headers
 */
async function fetchText(url, headers) {
  const response = await fetch(url, { headers: { 'User-Agent': 'tamagui-metro-config-type-repro', ...headers } }).catch(
    (error) => stop(`fetching ${url} failed: ${error.message}`),
  );
  if (!response.ok) stop(`fetching ${url} answered ${response.status}`);
  return response.text();
}

const npm = spawnSync('npm --version', { encoding: 'utf8', shell: true });
console.log(`System: ${platform()} ${release()} ${arch()}, Node ${process.version}, npm ${(npm.stdout ?? '').trim()}`);

console.log('[1/4] npm ci');
const install = spawnSync('npm ci --no-audit --no-fund', { cwd: root, stdio: 'inherit', shell: true });
if (install.status !== 0) stop(`npm ci exited with ${install.status}`);

const packages = ['@tamagui/cli', '@tamagui/metro-plugin', 'tamagui', 'expo', 'react-native', 'typescript', 'metro'];
console.log(`[2/4] installed: ${packages.map((name) => `${name}@${versionOf(name)}`).join(', ')}`);

const pluginVersion = versionOf('@tamagui/metro-plugin');
const cliVersion = versionOf('@tamagui/cli');
console.log(
  `[3/4] npx tsc --noEmit -p tsconfig.json (@tamagui/cli/metro typed by @tamagui/cli@${cliVersion}'s metro.d.ts and @tamagui/metro-plugin@${pluginVersion}'s types)`,
);
const published = typeCheck('tsconfig.json');

const sha = (
  await fetchText(`https://api.github.com/repos/${repository}/commits/main`, { Accept: 'application/vnd.github.sha' })
).trim();
const listing = JSON.parse(
  await fetchText(`https://api.github.com/repos/${repository}/contents/${typesPath}?ref=${sha}`, {
    Accept: 'application/vnd.github+json',
  }),
);
/** @type {string[]} */
const names = listing.filter((/** @type {{ type: string }} */ entry) => entry.type === 'file').map((/** @type {{ name: string }} */ entry) => entry.name);
if (!names.includes('index.d.ts')) stop(`${typesPath} at ${sha} has no index.d.ts`);
mkdirSync(join(root, '.tamagui-main', 'types'), { recursive: true });
mkdirSync(join(root, '.tamagui-main', 'cli'), { recursive: true });
const mainCliMetro = await fetchText(`https://raw.githubusercontent.com/${repository}/${sha}/${cliMetroPath}`, {});
writeFileSync(join(root, '.tamagui-main', 'cli', 'metro.d.ts'), mainCliMetro);
for (const name of names) {
  writeFileSync(
    join(root, '.tamagui-main', 'types', name),
    await fetchText(`https://raw.githubusercontent.com/${repository}/${sha}/${typesPath}/${name}`, {}),
  );
}
writeFileSync(
  join(root, 'tsconfig.main.json'),
  `${JSON.stringify(
    {
      extends: './tsconfig.json',
      compilerOptions: {
        paths: {
          '@tamagui/cli/metro': ['./.tamagui-main/cli/metro.d.ts'],
          '@tamagui/metro-plugin': ['./.tamagui-main/types/index.d.ts'],
        },
      },
    },
    null,
    2,
  )}\n`,
);
const mainIndex = readFileSync(join(root, '.tamagui-main', 'types', 'index.d.ts'), 'utf8');
const installedIndex = readFileSync(require.resolve('@tamagui/metro-plugin/package.json').replace(/package\.json$/, 'types/index.d.ts'), 'utf8');
const installedCliMetro = readFileSync(require.resolve('@tamagui/cli/package.json').replace(/package\.json$/, 'metro.d.ts'), 'utf8');
const signature = mainIndex.split(/\r?\n/).find((line) => line.includes('function withTamagui')) ?? '(none)';
console.log(
  `[4/4] npx tsc --noEmit -p tsconfig.main.json (@tamagui/cli/metro typed by ${cliMetroPath} and ${typesPath} at main ${sha}, ${
    mainCliMetro === installedCliMetro ? 'identical to' : 'different from'
  } the installed metro.d.ts, index.d.ts ${
    mainIndex === installedIndex ? 'identical to' : 'different from'
  } the installed one): ${signature.trim()}`,
);
const main = typeCheck('tsconfig.main.json');

for (const [name, check] of [['installed', published], ['main', main]]) {
  const others = check.errors.filter((line) => !check.defect.includes(line));
  if (others.length > 0) stop(`the ${name} check failed for another reason: ${others[0]}`);
  if (check.status !== 0 && check.defect.length === 0) stop(`the ${name} check exited with ${check.status}`);
}

if (main.defect.length > 0) {
  const code = main.defect[0].slice(assignment.length - 2).split(':')[0];
  console.log(
    `RESULT: DEFECT on main ${sha.slice(0, 10)} and @tamagui/metro-plugin@${pluginVersion}: the config withTamagui returns is typed as MetroConfigInput, so it is not assignable to Expo's MetroConfig (${code} at metro.config.ts(5,7))`,
  );
  process.exit(1);
}
console.log(
  `RESULT: FIXED on main ${sha.slice(0, 10)}: metro.config.ts type-checks${
    published.defect.length > 0 ? `, while @tamagui/metro-plugin@${pluginVersion} still fails` : ''
  }`,
);
process.exit(0);
