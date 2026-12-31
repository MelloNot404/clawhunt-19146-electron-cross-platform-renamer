/**
 * Deterministic master verification runner for Order #19146.
 * Prints stable, timestamp-free, machine-path-free output so local and
 * anonymous GitHub tarball reruns match byte-for-byte.
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function runNode(scriptRel, args = [], extraEnv = {}) {
  return spawnSync(process.execPath, [path.join(ROOT, scriptRel), ...args], {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
  });
}

const auditRes = runNode('scripts/audit_package.mjs');
const reproRes = runNode('scripts/verify_repro.mjs');
const smokeRes = runNode('workspace/tests/smoke/smoke.test.mjs');
const calRes = runNode('verifier/run_calibration.mjs');

const vitestBin = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const refUnitRes = spawnSync(
  process.execPath,
  [vitestBin, 'run', 'verifier/cross_platform_rename.test.ts', '--reporter=json'],
  { cwd: ROOT, env: { ...process.env, TARGET_ENGINE: path.join(ROOT, 'reference/main/renameEngine.mjs') }, encoding: 'utf8' }
);
let refPassed = 0;
let refFailed = 0;
const idx = (refUnitRes.stdout || '').indexOf('{');
if (idx >= 0) {
  try {
    const parsed = JSON.parse(refUnitRes.stdout.slice(idx));
    refPassed = parsed.numPassedTests ?? 0;
    refFailed = parsed.numFailedTests ?? 0;
  } catch {
    // ignore
  }
}

const e2eEnv = { ...process.env };
delete e2eEnv.ELECTRON_RUN_AS_NODE;
const e2eRes = spawnSync(process.execPath, [path.join(ROOT, 'verifier/run_e2e.mjs')], {
  cwd: ROOT,
  env: e2eEnv,
  encoding: 'utf8',
  timeout: 60000,
});

const allOk =
  auditRes.status === 0 &&
  reproRes.status === 0 &&
  smokeRes.status === 0 &&
  refUnitRes.status === 0 &&
  calRes.status === 0 &&
  e2eRes.status === 0;

console.log(`CLAW_19146_DETERMINISTIC_CHECK: ${allOk ? 'PASS' : 'FAIL'}`);
console.log((auditRes.stdout || '').trim());
console.log((reproRes.stdout || '').trim());
console.log((smokeRes.stdout || '').trim());
console.log(`VITEST_REFERENCE: ${refPassed} passed, ${refFailed} failed (exit_code=${refUnitRes.status})`);
for (const line of (calRes.stdout || '').trim().split(/\r?\n/)) {
  console.log(line);
}
console.log((e2eRes.stdout || '').trim() || `ELECTRON_E2E: ${e2eRes.status === 0 ? 'PASS' : 'FAIL'} (exit_code=${e2eRes.status})`);
if (e2eRes.status !== 0) {
  console.error('E2E_STDERR:', e2eRes.stderr || e2eRes.error);
}

process.exit(allOk ? 0 : 1);
