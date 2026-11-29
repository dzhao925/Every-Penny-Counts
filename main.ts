import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-frontend.ts';

const source = fileURLToPath(new URL('.', import.meta.url));
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  app_max_files: 993,
  app_max_bytes: 16777216
};

const screenshotCount = readdirSync(join(source, 'screenshots'), { withFileTypes: true })
  .filter(file => file.isFile() && !file.name.startsWith('.')).length;
if (screenshotCount < 3 || screenshotCount > 4) {
  throw new Error('The entry must include three or four browser screenshots.');
}

// Rebuilds may replace earlier copies, but must never package leftover files.
function checkDestination(from: string, to: string) {
  if (!existsSync(to)) return;
  if (!lstatSync(to).isDirectory()) throw new Error('Choose a regular output directory.');
  for (const item of readdirSync(to, { withFileTypes: true })) {
    const original = join(from, item.name);
    if (!existsSync(original) || item.isSymbolicLink() || (!item.isFile() && !item.isDirectory()) ||
      lstatSync(original).isDirectory() !== item.isDirectory()) {
      throw new Error(`Unexpected output entry ${join(to, item.name)}. Choose a fresh MAKEFUN_OUTPUT_DIR.`);
    }
    if (item.isDirectory()) checkDestination(original, join(to, item.name));
  }
}

const destination = resolve(output);
if (destination === resolve(source) || ['app', 'screenshots'].some(folder => {
  const input = resolve(source, folder);
  return destination === input || destination.startsWith(input + sep);
})) throw new Error('Choose an output directory separate from the input files.');
if (existsSync(output)) {
  if (!lstatSync(output).isDirectory()) throw new Error('Choose a regular output directory.');
  for (const file of readdirSync(output, { withFileTypes: true })) {
    if ((file.name === 'app' || file.name === 'screenshots') && file.isDirectory()) continue;
    if (file.name === 'dossier.json' && file.isFile()) continue;
    throw new Error(`Unexpected output entry ${file.name}. Choose a fresh MAKEFUN_OUTPUT_DIR.`);
  }
}
for (const folder of ['app', 'screenshots']) checkDestination(join(source, folder), join(output, folder));
mkdirSync(output, { recursive: true });
for (const folder of ['app', 'screenshots']) {
  cpSync(join(source, folder), join(output, folder), { recursive: true });
}
writeFileSync(join(output, 'dossier.json'), buildDossier(output, caps));
