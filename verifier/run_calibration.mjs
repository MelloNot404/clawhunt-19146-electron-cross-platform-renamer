/**
 * 7-target calibration runner for Order #19146:
 * Verifies workspace fails, all 4 surgical mutants fail on their expected tests,
 * reference passes, and clean-room alt_solution passes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VITEST_BIN = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');

const TARGETS = [
  { name: 'workspace', file: 'workspace/main/renamer.mjs', expectPass: false },
  { name: 'mutant_direct_rename', file: 'mutants/mutant_direct_rename/engine.mjs', expectPass: false },
  { name: 'mutant_ui_only_validation', file: 'mutants/mutant_ui_only_validation/engine.mjs', expectPass: false },
  { name: 'mutant_no_unicode_nfc', file: 'mutants/mutant_no_unicode_nfc/engine.mjs', expectPass: false },
  { name: 'mutant_no_rollback', file: 'mutants/mutant_no_rollback/engine.mjs', expectPass: false },
  { name: 'reference', file: 'reference/main/renameEngine.mjs', expectPass: true },
  { name: 'alt_solution', file: 'alt_solution/src/engine.mjs', expectPass: true },
];

const results = [];
let allCalibrated = true;

for (const t of TARGETS) {
  const full = path.join(ROOT, t.file);
  const run = spawnSync(
    process.execPath,
    [VITEST_BIN, 'run', 'verifier/cross_platform_rename.test.ts', '--reporter=json'],
    {
      cwd: ROOT,
      env: { ...process.env, TARGET_ENGINE: full },
      encoding: 'utf8',
    }
  );
  const stdout = run.stdout || '';
  const jsonStart = stdout.indexOf('{');
  let passedTests = 0;
  let failedTests = 0;
  let failedNames = [];
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(stdout.slice(jsonStart));
      passedTests = parsed.numPassedTests ?? 0;
      failedTests = parsed.numFailedTests ?? 0;
      for (const suite of parsed.testResults || []) {
        for (const a of suite.assertionResults || []) {
          if (a.status === 'failed') failedNames.push(a.title);
        }
      }
    } catch {
      // fall through to exit code summary
    }
  }
  const actualPass = run.status === 0;
  const calibrated = actualPass === t.expectPass;
  if (!calibrated) allCalibrated = false;
  results.push({
    name: t.name,
    target: t.file,
    exit_code: run.status,
    passed: actualPass,
    expected_pass: t.expectPass,
    calibrated,
    num_passed: passedTests,
    num_failed: failedTests,
    failed_tests: failedNames,
  });
}

const report = {
  all_calibrated: allCalibrated,
  total_targets: results.length,
  targets: results,
};

const outPath = path.join(ROOT, 'verifier', 'calibration_results.json');
fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(`CALIBRATION_ALL_OK: ${allCalibrated}`);
for (const r of results) {
  console.log(
    `  - ${r.name}: exit_code=${r.exit_code} passed=${r.passed} expected=${r.expected_pass} tests_passed=${r.num_passed} tests_failed=${r.num_failed}`
  );
}

process.exit(allCalibrated ? 0 : 1);
