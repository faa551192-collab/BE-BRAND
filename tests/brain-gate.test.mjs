import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHECK_IDS, localChecks, redact, sanitizeDiff, validateVerdict } from '../scripts/brain-gate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', 'scripts', 'brain-gate.mjs');

test('redactor removes phones, emails, tokens, passwords, amounts', () => {
  const dirty = [
    'phone 01012345678 mail a.b@example.com',
    'key sk-1234567890abcdefghij token=supersecretvalue',
    'jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart',
    'db postgres://user:hunter2pass@host:5432/db',
    'paid 250 ج.م total_collected_piasters: 45000',
    'Authorization: Bearer abcdefghijklmnopqrstuvwx',
  ].join('\n');
  const clean = redact(dirty);
  for (const leak of ['01012345678', 'a.b@example.com', 'sk-1234', 'supersecretvalue', 'eyJhbG', 'hunter2pass', '250 ج.م', '45000', 'abcdefghijklmnopqrstuvwx']) {
    assert.ok(!clean.includes(leak), `leaked: ${leak}`);
  }
  assert.match(clean, /\[PHONE\]/);
  assert.match(clean, /\[SECRET\]/);
});

test('sanitizeDiff excludes sensitive file bodies and flags them', () => {
  const diff = [
    'diff --git a/.env b/.env', '+++ b/.env', '+DEEPSEEK_API_KEY=realvalue123456',
    'diff --git a/src/app.ts b/src/app.ts', '+++ b/src/app.ts', '+export const x = 1;',
  ].join('\n');
  const { diff: clean, flagged } = sanitizeDiff(diff);
  assert.deepEqual(flagged, ['.env']);
  assert.ok(!clean.includes('realvalue123456'));
  assert.ok(clean.includes('export const x'));
});

test('localChecks fail closed on storage/cache abuse', () => {
  const issues = localChecks({
    diff: "+localStorage.setItem('finance', JSON.stringify(amounts))\n+caches.put('/api/students', res)",
    flagged: [],
  });
  assert.equal(issues.length, 2);
});

test('validateVerdict rejects PASS with non-PASS checks', () => {
  const v = {
    verdict: 'PASS',
    checks: CHECK_IDS.map((id, i) => ({ id, status: i ? 'PASS' : 'NOT_MEASURED', evidence: 'x' })),
    blocking_issues: [], required_fixes: [], notes: '',
  };
  assert.ok(validateVerdict(v).length > 0);
});

function runCli(args, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-gate-'));
  const out = path.join(dir, 'gate.json');
  const diffFile = path.join(dir, 'change.diff');
  fs.writeFileSync(diffFile, 'diff --git a/src/app.ts b/src/app.ts\n+export const ok = true; // 01012345678\n');
  let code = 0;
  try {
    execFileSync(process.execPath, [script, '--diff-file', diffFile, '--out', out, ...args],
      { encoding: 'utf8', env: { ...process.env, DEEPSEEK_API_KEY: '', ...env } });
  } catch (e) {
    code = e.status;
  }
  return { code, verdict: JSON.parse(fs.readFileSync(out, 'utf8')) };
}

test('mock pass exits 0, mock partial/fail block, missing key fails closed', () => {
  assert.equal(runCli(['--mock', 'pass']).code, 0);
  const partial = runCli(['--mock', 'partial']);
  assert.equal(partial.code, 1);
  assert.equal(partial.verdict.verdict, 'PARTIAL');
  assert.equal(runCli(['--mock', 'fail']).code, 1);
  const noKey = runCli([]);
  assert.equal(noKey.code, 2);
  assert.equal(noKey.verdict.verdict, 'PARTIAL');
});
