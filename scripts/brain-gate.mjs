#!/usr/bin/env node
/**
 * BRAIN GATE — automated pre-push reviewer (Supreme Mode, Method B).
 *
 * Collects a redacted diff + evidence, sends it to the DeepSeek API with the
 * Brain Gate contract prompt, validates the strict-JSON verdict, writes
 * HANDS_EVIDENCE_GATE.json, and exits 0 ONLY on PASS.
 *
 * Key handling: DEEPSEEK_API_KEY is read from the environment ONLY
 * (GitHub Actions Secrets / Vault / Doppler / 1Password). Never hardcode it,
 * never pass it as a CLI argument, never print it.
 *
 * Usage:
 *   node scripts/brain-gate.mjs [--base <ref>] [--head <ref>] [--staged]
 *   node scripts/brain-gate.mjs --diff-file <path> [--stat-file <path>]
 *   node scripts/brain-gate.mjs --mock pass|partial|fail   (no network, no key)
 *   node scripts/brain-gate.mjs --dry-run                  (redact + report, no call)
 * Options:
 *   --evidence-dir <dir>  look for commands.log / bundle-report.json here (default: .)
 *   --out <path>          verdict output (default: HANDS_EVIDENCE_GATE.json)
 *   --prompt <path>       prompt file (default: scripts/brain-gate.prompt.txt)
 * Env:
 *   DEEPSEEK_API_KEY      required unless --mock/--dry-run
 *   BRAIN_GATE_MODEL      default deepseek-flash (JSON mode); deepseek-v4-pro
 *                         may not support response_format — override knowingly.
 *   BRAIN_GATE_API_URL    default https://api.deepseek.com/chat/completions
 * Exit codes: 0 = PASS, 1 = PARTIAL/FAIL (push blocked), 2 = gate could not run.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHECK_IDS = [
  'stack-lock', 'pwa-privacy', 'finance-owner-only', 'error-contract',
  'arabic-rtl', 'dock-overlap', 'no-debug-route', 'perf-targets',
  'evidence-completeness', 'secrets-safety',
];

const MAX_DIFF = 60_000;
const MAX_LOG = 10_000;
const SENSITIVE_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_rsa.*|credentials.*|.*secret.*)$/i;

/** Redact secrets/PII before anything leaves the machine. Order matters. */
export function redact(input) {
  let s = String(input ?? '');
  s = s.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[SECRET]');
  s = s.replace(/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '[SECRET]');
  s = s.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, '[SECRET]');
  s = s.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [SECRET]');
  s = s.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s:]+:[^/@\s]+@/gi, '$1[SECRET]@');
  s = s.replace(/\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|dsn)\b(\s*[:=]\s*)(["']?)[^\s"']{4,}\3/gi, '$1$2[SECRET]');
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]');
  s = s.replace(/(?:\+?20|0)?1[0125]\d{8}\b/g, '[PHONE]');
  s = s.replace(/\b\d[\d,]*(?:\.\d+)?\s*(?:ج\.م|EGP|piasters?|قرش)(?![A-Za-z])/gi, '[AMOUNT]');
  s = s.replace(/\b(amount|balance|total_collected|expected)_piasters\b(\s*[:=]\s*)\d+/gi, '$1_piasters$2[AMOUNT]');
  return s;
}

/** Drop the body of diffs that touch sensitive files; keep the filename as a flag. */
export function sanitizeDiff(diff) {
  const flagged = [];
  const chunks = String(diff ?? '').split(/(?=^diff --git )/m);
  const out = chunks.map((chunk) => {
    const m = chunk.match(/^diff --git a\/(\S+) b\/(\S+)/m);
    const file = m?.[2] ?? m?.[1] ?? '';
    if (file && SENSITIVE_FILE.test(file)) {
      flagged.push(file);
      return `diff --git a/${file} b/${file}\n[EXCLUDED: sensitive file body never sent to reviewer]\n`;
    }
    return chunk;
  });
  return { diff: out.join(''), flagged };
}

/** Deterministic local checks that must fail closed even before the API call. */
export function localChecks({ diff, flagged }) {
  const issues = [];
  if (flagged.length) issues.push(`Sensitive file(s) in diff: ${flagged.join(', ')}`);
  const after = redact(diff);
  if (/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/.test(after)) {
    issues.push('Secret-shaped token survived redaction');
  }
  if (/\+.*(?:localStorage|sessionStorage)\.setItem\([^)]*(?:amount|balance|student|finance)/i.test(diff)) {
    issues.push('Possible student/financial data written to web storage');
  }
  if (/\+.*caches?\.(?:put|add|addAll)\([^)]*\/api\//i.test(diff)) {
    issues.push('Possible /api response cached by service worker');
  }
  return issues;
}

export function validateVerdict(v) {
  const errors = [];
  if (!v || typeof v !== 'object') return ['verdict is not an object'];
  if (!['PASS', 'PARTIAL', 'FAIL'].includes(v.verdict)) errors.push(`bad verdict: ${v.verdict}`);
  if (!Array.isArray(v.checks)) errors.push('checks is not an array');
  else {
    const ids = v.checks.map((c) => c?.id);
    for (const id of CHECK_IDS) if (!ids.includes(id)) errors.push(`missing check: ${id}`);
    for (const c of v.checks) {
      if (!['PASS', 'FAIL', 'NOT_MEASURED'].includes(c?.status)) errors.push(`bad status for ${c?.id}`);
    }
    if (v.verdict === 'PASS' && v.checks.some((c) => c.status !== 'PASS')) {
      errors.push('PASS verdict with non-PASS checks (fail-closed)');
    }
  }
  if (!Array.isArray(v.blocking_issues)) errors.push('blocking_issues is not an array');
  if (!Array.isArray(v.required_fixes)) errors.push('required_fixes is not an array');
  return errors;
}

function parseArgs(argv) {
  const args = { evidenceDir: '.', out: 'HANDS_EVIDENCE_GATE.json', prompt: 'scripts/brain-gate.prompt.txt' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--base') args.base = next();
    else if (a === '--head') args.head = next();
    else if (a === '--staged') args.staged = true;
    else if (a === '--diff-file') args.diffFile = next();
    else if (a === '--stat-file') args.statFile = next();
    else if (a === '--evidence-dir') args.evidenceDir = next();
    else if (a === '--out') args.out = next();
    else if (a === '--prompt') args.prompt = next();
    else if (a === '--mock') args.mock = next();
    else if (a === '--dry-run') args.dryRun = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function readIf(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

export function collectPayload(args) {
  let diff = '';
  let stat = 'NOT_MEASURED: no git diff available';
  let log = 'NOT_MEASURED: no git log available';
  if (args.diffFile) {
    diff = readIf(args.diffFile) ?? '';
    if (args.statFile) stat = readIf(args.statFile) ?? stat;
  } else if (args.staged) {
    diff = git(['diff', '--staged']) ?? '';
    stat = git(['diff', '--staged', '--stat']) ?? stat;
    log = git(['log', '--oneline', '-n', '20']) ?? log;
  } else {
    const range = args.base ? `${args.base}...${args.head ?? 'HEAD'}` : 'HEAD~1...HEAD';
    diff = git(['diff', range]) ?? '';
    stat = git(['diff', range, '--stat']) ?? stat;
    log = git(['log', '--oneline', '-n', '20']) ?? log;
  }
  const { diff: cleanDiff, flagged } = sanitizeDiff(diff);
  const commands = readIf(path.join(args.evidenceDir, 'commands.log'));
  const bundle = readIf(path.join(args.evidenceDir, 'bundle-report.json'))
    ?? readIf(path.join(args.evidenceDir, 'docs/bundle-report.json'));
  const truncated = cleanDiff.length > MAX_DIFF;
  const payload = {
    meta: {
      generated_at: new Date().toISOString(),
      diff_chars: cleanDiff.length,
      diff_truncated: truncated,
      sensitive_files_excluded: flagged,
      note: 'Redacted payload. [PHONE]/[EMAIL]/[SECRET]/[AMOUNT] are expected.',
    },
    stat: redact(stat).slice(0, MAX_LOG),
    git_log: redact(log).slice(0, MAX_LOG),
    diff: redact(cleanDiff).slice(0, MAX_DIFF),
    commands_log: commands ? redact(commands).slice(0, MAX_LOG) : 'NOT_MEASURED: commands.log not provided',
    bundle_report: bundle ? redact(bundle).slice(0, MAX_LOG) : 'NOT_MEASURED: bundle-report.json not provided',
  };
  return { payload, flagged, rawDiff: diff };
}

function mockVerdict(kind) {
  const status = kind === 'pass' ? 'PASS' : kind === 'fail' ? 'FAIL' : 'NOT_MEASURED';
  return {
    verdict: kind === 'pass' ? 'PASS' : kind === 'fail' ? 'FAIL' : 'PARTIAL',
    checks: CHECK_IDS.map((id) => ({ id, status, evidence: `mock ${kind}` })),
    blocking_issues: kind === 'pass' ? [] : [`mock ${kind} blocking issue`],
    required_fixes: kind === 'pass' ? [] : [`mock ${kind} required fix`],
    notes: 'MOCK verdict — no API call was made. Not a real review.',
  };
}

async function callDeepSeek({ prompt, payload }) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return null;
  const url = process.env.BRAIN_GATE_API_URL || 'https://api.deepseek.com/chat/completions';
  const model = process.env.BRAIN_GATE_MODEL || 'deepseek-flash';
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(60_000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: JSON.stringify(payload) },
          ],
        }),
      });
      if (res.status >= 500 && attempt === 0) { lastError = new Error(`HTTP ${res.status}`); continue; }
      if (!res.ok) throw new Error(`DeepSeek API HTTP ${res.status}`);
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) throw new Error('DeepSeek API returned no content');
      return JSON.parse(content);
    } catch (e) {
      lastError = e;
      if (attempt === 1) throw lastError;
    }
  }
  throw lastError;
}

function writeVerdict(out, verdict) {
  fs.writeFileSync(out, `${JSON.stringify(verdict, null, 2)}\n`);
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const { payload, flagged, rawDiff } = collectPayload(args);
  const local = localChecks({ diff: rawDiff, flagged });

  if (args.dryRun) {
    console.log(JSON.stringify({
      mode: 'dry-run', diff_chars: payload.meta.diff_chars,
      diff_truncated: payload.meta.diff_truncated,
      sensitive_files_excluded: flagged, local_issues: local,
      payload_preview: JSON.stringify(payload).slice(0, 500),
    }, null, 2));
    return local.length ? 1 : 0;
  }

  let verdict;
  if (args.mock) {
    if (!['pass', 'partial', 'fail'].includes(args.mock)) throw new Error('--mock must be pass|partial|fail');
    verdict = mockVerdict(args.mock);
  } else {
    const prompt = readIf(args.prompt);
    if (!prompt) {
      verdict = { verdict: 'PARTIAL', checks: CHECK_IDS.map((id) => ({ id, status: 'NOT_MEASURED', evidence: 'prompt file missing' })),
        blocking_issues: [`Prompt file not found: ${args.prompt}`], required_fixes: ['Restore scripts/brain-gate.prompt.txt'], notes: 'Gate could not run.' };
      writeVerdict(args.out, verdict);
      console.error(`BRAIN GATE BLOCKED: ${verdict.blocking_issues[0]}`);
      return 2;
    }
    if (!process.env.DEEPSEEK_API_KEY) {
      verdict = { verdict: 'PARTIAL', checks: CHECK_IDS.map((id) => ({ id, status: 'NOT_MEASURED', evidence: 'DEEPSEEK_API_KEY not set' })),
        blocking_issues: ['DEEPSEEK_API_KEY is not set (env/Vault/GitHub Secrets only)'],
        required_fixes: ['Add DEEPSEEK_API_KEY as a GitHub Actions secret or Vault env var'], notes: 'Gate could not run. Never paste the key in chat or code.' };
      writeVerdict(args.out, verdict);
      console.error('BRAIN GATE BLOCKED: DEEPSEEK_API_KEY is not set');
      return 2;
    }
    try {
      verdict = await callDeepSeek({ prompt, payload });
    } catch (e) {
      verdict = { verdict: 'PARTIAL', checks: CHECK_IDS.map((id) => ({ id, status: 'NOT_MEASURED', evidence: `API error: ${e.message}` })),
        blocking_issues: [`Brain Gate API failed: ${e.message}`], required_fixes: ['Retry the gate; do not push on a failed gate'], notes: 'Fail-closed.' };
      writeVerdict(args.out, verdict);
      console.error(`BRAIN GATE BLOCKED: ${e.message}`);
      return 2;
    }
  }

  const errors = validateVerdict(verdict);
  if (errors.length) {
    verdict = { verdict: 'PARTIAL', checks: CHECK_IDS.map((id) => ({ id, status: 'NOT_MEASURED', evidence: 'invalid reviewer JSON' })),
      blocking_issues: errors, required_fixes: ['Re-run the gate; reviewer returned invalid JSON'], notes: 'Fail-closed on invalid verdict.' };
  }
  if (local.length && verdict.verdict === 'PASS') {
    verdict.verdict = 'FAIL';
    verdict.blocking_issues = [...local, ...verdict.blocking_issues];
    verdict.notes = `${verdict.notes ?? ''} Local deterministic checks overrode reviewer PASS.`.trim();
  } else if (local.length) {
    verdict.blocking_issues = [...local, ...(verdict.blocking_issues ?? [])];
  }
  verdict.meta = { ...payload.meta, mock: Boolean(args.mock), model: args.mock ? 'mock' : (process.env.BRAIN_GATE_MODEL || 'deepseek-flash') };
  writeVerdict(args.out, verdict);
  console.log(`BRAIN GATE: ${verdict.verdict} -> ${args.out}`);
  if (verdict.verdict !== 'PASS') {
    for (const issue of verdict.blocking_issues) console.error(`  BLOCKING: ${issue}`);
    return 1;
  }
  return 0;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  main().then((code) => process.exit(code)).catch((e) => {
    console.error(`BRAIN GATE ERROR: ${e.message}`);
    process.exit(2);
  });
}
