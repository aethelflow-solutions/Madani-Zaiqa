import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const esmDir = resolve(root, 'dist/esm');
const cjsDir = resolve(root, 'dist/cjs');

mkdirSync(esmDir, { recursive: true });
mkdirSync(cjsDir, { recursive: true });

writeFileSync(resolve(esmDir, 'package.json'), JSON.stringify({ type: 'module' }, null, 2));
writeFileSync(resolve(cjsDir, 'package.json'), JSON.stringify({ type: 'commonjs' }, null, 2));
