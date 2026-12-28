import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = [
  ...walk(path.join(ROOT, 'src')),
  ...walk(path.join(ROOT, 'api')),
  ...walk(path.join(ROOT, 'scripts')),
  ...(fs.existsSync(path.join(ROOT, 'server.js')) ? [path.join(ROOT, 'server.js')] : []),
];

let errors = 0;
for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  const loader = file.endsWith('.jsx') ? 'jsx' : 'js';
  try {
    await esbuild.transform(code, {
      loader,
      sourcefile: path.relative(ROOT, file),
      format: 'esm',
      target: 'es2022',
    });
  } catch (err) {
    errors++;
    console.error(`Syntax error in ${path.relative(ROOT, file)}:\n`, err.message);
  }
}

// Verify Python 3 helper syntax
const pyFile = path.join(ROOT, 'python', 'document_processor.py');
if (fs.existsSync(pyFile)) {
  try {
    execFileSync('python3', ['-m', 'py_compile', pyFile], { stdio: 'inherit' });
  } catch {
    errors++;
    console.error('Python syntax error in python/document_processor.py');
  }
}

if (errors > 0) {
  console.error(`Lint failed with ${errors} error(s).`);
  process.exit(1);
}
console.log(`Lint passed: ${files.length} JS/JSX files + Python 3 helper verified.`);
