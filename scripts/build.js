import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ASSETS = path.join(DIST, 'assets');
const PUBLIC_DIR = path.join(ROOT, 'public');

const isProd = process.env.NODE_ENV === 'production';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function buildHtml() {
  const htmlPath = path.join(ROOT, 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  html = html.replace(
    /<script\s+type="module"\s+src="\/src\/main\.(?:jsx|tsx)"\s*><\/script>/i,
    '<script type="module" src="/assets/app.js"></script>'
  );
  if (!html.includes('/assets/app.css')) {
    html = html.replace('</head>', '    <link rel="stylesheet" href="/assets/app.css" />\n  </head>');
  }
  fs.writeFileSync(path.join(DIST, 'index.html'), html, 'utf8');
}

function buildTailwindCss() {
  const cliBin = path.join(ROOT, 'node_modules', '.bin', 'tailwindcss');
  const inputCss = path.join(ROOT, 'src', 'index.css');
  const outputCss = path.join(ASSETS, 'app.css');
  const args = ['-i', inputCss, '-o', outputCss];
  if (isProd) args.push('--minify');
  execFileSync(cliBin, args, { cwd: ROOT, stdio: 'inherit' });

  // Append landing page stylesheet cleanly in cascade order
  const introCssPath = path.join(ROOT, 'src', 'components', 'IntroExperience.css');
  if (fs.existsSync(introCssPath)) {
    const introCss = fs.readFileSync(introCssPath, 'utf8');
    fs.appendFileSync(outputCss, `\n/* IntroExperience.css */\n${introCss}\n`, 'utf8');
  }
}

function copyPdfWorker() {
  const workerSrc = path.join(ROOT, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
  if (fs.existsSync(workerSrc)) {
    ensureDir(PUBLIC_DIR);
    fs.copyFileSync(workerSrc, path.join(PUBLIC_DIR, 'pdf.worker.min.mjs'));
    fs.copyFileSync(workerSrc, path.join(DIST, 'pdf.worker.min.mjs'));
  }
}

export async function runBuild() {
  const start = Date.now();
  fs.rmSync(DIST, { recursive: true, force: true });
  ensureDir(ASSETS);

  copyDir(PUBLIC_DIR, DIST);
  copyPdfWorker();
  buildTailwindCss();

  const entryPoint = fs.existsSync(path.join(ROOT, 'src', 'main.jsx'))
    ? path.join(ROOT, 'src', 'main.jsx')
    : path.join(ROOT, 'src', 'main.tsx');

  await esbuild.build({
    entryPoints: [entryPoint],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    outfile: path.join(ASSETS, 'app.js'),
    jsx: 'automatic',
    resolveExtensions: ['.jsx', '.js', '.mjs', '.json'],
    sourcemap: !isProd,
    minify: isProd,
    loader: {
      '.js': 'jsx',
      '.jsx': 'jsx',
      '.css': 'empty',
      '.png': 'dataurl',
      '.jpg': 'dataurl',
      '.jpeg': 'dataurl',
      '.svg': 'dataurl',
      '.webp': 'dataurl',
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(isProd ? 'production' : 'development'),
    },
  });

  buildHtml();
  console.log(`[MOTIVA build] Built React JS + CSS bundle with esbuild + Tailwind CLI in ${Date.now() - start}ms`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runBuild().catch((err) => {
    console.error('[MOTIVA build] Failed:', err);
    process.exit(1);
  });
}
