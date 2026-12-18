#!/usr/bin/env node
// CI budget gate (Phase 3, 3A.6): initial JS size + motion exclusion.
// Initial JS = entry <script> + every modulepreload JS in dist/index.html.
// Fails (exit 1) when: raw > maxRaw, gzip > maxGzip, or any initial chunk
// is a motion/animation chunk. Usage:
//   node scripts/bundle-budget.mjs [distDir] [--max-raw=N] [--max-gzip=N]
import { readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const dist = args.find((a) => !a.startsWith('--')) || 'dist';
const opt = (name, dflt) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : dflt;
};
const MAX_RAW = opt('max-raw', 260_000);
const MAX_GZIP = opt('max-gzip', 85_000);

const indexPath = join(dist, 'index.html');
if (!existsSync(indexPath)) {
  console.error(`BUNDLE BUDGET FAIL: ${indexPath} not found (build first)`);
  process.exit(1);
}
const html = readFileSync(indexPath, 'utf8');
const initial = new Set();
for (const m of html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)) initial.add(m[1]);
for (const m of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)) initial.add(m[1]);
for (const m of html.matchAll(/<link[^>]+href="([^"]+\.js)"[^>]+rel="modulepreload"/g)) initial.add(m[1]);

if (initial.size === 0) {
  console.error('BUNDLE BUDGET FAIL: no initial JS found in index.html');
  process.exit(1);
}

let totalRaw = 0;
let totalGzip = 0;
const failures = [];
for (const url of [...initial].sort()) {
  const file = join(dist, url.replace(/^\//, ''));
  if (!existsSync(file)) {
    failures.push(`initial chunk missing on disk: ${url}`);
    continue;
  }
  const buf = readFileSync(file);
  const gz = gzipSync(buf).length;
  totalRaw += buf.length;
  totalGzip += gz;
  console.log(`initial ${basename(url)} raw=${buf.length} gzip=${gz}`);
  if (/motion|features-animation/i.test(basename(url))) {
    failures.push(`motion chunk in initial load: ${url}`);
  }
}
console.log(`initial JS total raw=${totalRaw} (max ${MAX_RAW}) gzip=${totalGzip} (max ${MAX_GZIP})`);
if (totalRaw > MAX_RAW) failures.push(`raw ${totalRaw} > ${MAX_RAW}`);
if (totalGzip > MAX_GZIP) failures.push(`gzip ${totalGzip} > ${MAX_GZIP}`);

if (failures.length) {
  for (const f of failures) console.error(`BUNDLE BUDGET FAIL: ${f}`);
  process.exit(1);
}
console.log('BUNDLE BUDGET PASS');
