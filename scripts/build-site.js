#!/usr/bin/env node
// Copies only what nicespaceship.ai serves into dist/, so the deploy never
// publishes the rest of the repository (CLAUDE.md, BUSINESS.md, the build
// loop's backlog, Supabase config). CI runs it after the version stamps and
// deploys dist/.
const { cpSync, rmSync, mkdirSync, existsSync } = require('fs');
const { resolve, relative, sep, basename } = require('path');

const ROOT = resolve(__dirname, '..');
const OUT = resolve(ROOT, 'dist');

const FILES = ['index.html', '_headers', '_redirects'];
const DIRS = ['app', 'public', 'assets'];
const SKIP = new Set([
  'app/js/__tests__', 'app/dev', 'public/ph',
  'app/icons/generate-icons.html', 'app/js/lib/db-types.d.ts', 'app/js/nice.bundle.js',
]);

function keep(src) {
  const rel = relative(ROOT, src).split(sep).join('/');
  if (SKIP.has(rel)) return false;
  return !basename(src).startsWith('.');
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);

for (const f of FILES) cpSync(resolve(ROOT, f), resolve(OUT, f));
for (const d of DIRS) cpSync(resolve(ROOT, d), resolve(OUT, d), { recursive: true, filter: keep });

for (const must of ['app/index.html', 'app/sw.js', 'app/js/nice.js']) {
  if (!existsSync(resolve(OUT, must))) {
    console.error(`build-site: dist/${must} is missing`);
    process.exit(1);
  }
}
console.log('build-site: wrote dist/');
