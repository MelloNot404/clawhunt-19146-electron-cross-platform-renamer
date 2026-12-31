/**
 * Security, privacy, absolute-path audit & SHA256SUMS.txt generator/verifier.
 * Usage:
 *   node scripts/audit_package.mjs          -> audit only (verifies existing SHA256SUMS.txt if present)
 *   node scripts/audit_package.mjs --write  -> audit and regenerate SHA256SUMS.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WRITE_SUMS = process.argv.includes('--write');

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'test-results', 'playwright-report', '.vite']);
const SECRET_PATTERNS = [
  /cph_[A-Za-z0-9_-]{16,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{24,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (?:RSA|EC|OPENSSH|PRIVATE) KEY-----/,
];
const ABSPATH_PATTERNS = [
  /[A-Za-z]:\\Users\\/,
  /[A-Za-z]:\\clawhuntagy/,
  /\/Users\/[A-Za-z0-9._-]+\//,
  /\/home\/[A-Za-z0-9._-]+\//,
];
const TEXT_EXT = new Set([
  '.md', '.txt', '.json', '.mjs', '.cjs', '.js', '.ts', '.tsx', '.css', '.html', '.svg', '.csv', '.yml', '.yaml', '.log',
]);

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name) || entry.name.startsWith('.tmp_')) continue;
      collectFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function sha256(fullPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
}

const files = collectFiles(ROOT);
let secrets = 0;
let abspaths = 0;
const findings = [];
const digestEntries = [];

for (const full of files) {
  const rel = path.relative(ROOT, full).split(path.sep).join('/');
  if (rel === 'SHA256SUMS.txt') continue;
  digestEntries.push([rel, sha256(full)]);

  const ext = path.extname(rel).toLowerCase();
  const base = path.basename(rel);
  if (TEXT_EXT.has(ext) || base === 'LICENSE' || base === '.gitignore') {
    const content = fs.readFileSync(full, 'utf8');
    // Skip self-patterns in audit_package.mjs
    if (rel === 'scripts/audit_package.mjs') continue;
    for (const re of SECRET_PATTERNS) {
      if (re.test(content)) {
        secrets += 1;
        findings.push(`SECRET ${rel}`);
      }
    }
    for (const re of ABSPATH_PATTERNS) {
      if (re.test(content)) {
        abspaths += 1;
        findings.push(`ABSPATH ${rel}`);
      }
    }
  }
}

digestEntries.sort((a, b) => a[0].localeCompare(b[0]));
const sumsPath = path.join(ROOT, 'SHA256SUMS.txt');
const expectedText = digestEntries.map(([rel, h]) => `${h}  ${rel}`).join('\n') + '\n';

let sumsVerified = true;
if (WRITE_SUMS) {
  fs.writeFileSync(sumsPath, expectedText, 'utf8');
} else if (fs.existsSync(sumsPath)) {
  const actual = fs.readFileSync(sumsPath, 'utf8').replace(/\r\n/g, '\n');
  sumsVerified = actual === expectedText;
  if (!sumsVerified) findings.push('SHA256SUMS_MISMATCH');
}

const ok = secrets === 0 && abspaths === 0 && sumsVerified;
console.log(`AUDIT ${ok ? 'PASS' : 'FAIL'} | files=${digestEntries.length} secrets=${secrets} abspaths=${abspaths} sums_verified=${sumsVerified}`);
for (const f of findings) console.log(`  FINDING: ${f}`);
process.exit(ok ? 0 : 1);
