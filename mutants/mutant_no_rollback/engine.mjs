/**
 * Mutant 4: Performs no rollback on mid-batch fault and disables rollbackBatch().
 * Expected kill: Mid-batch fault recovery and manual undo tests fail.
 */
import fs from 'node:fs';
import path from 'node:path';
import { getShortcuts, previewBatch, scanDirectory } from '../../reference/main/renameEngine.mjs';

export { getShortcuts, previewBatch, scanDirectory };

export function executeBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = process.platform, injectFaultAtIndex = null }) {
  const plan = previewBatch({ dir, rules, explicitTargets, targetPlatform });
  if (plan.hasBlockingConflicts) return { ok: false, error: 'VALIDATION_BLOCKED', renamed: [], rolledBack: false, lockWarnings: [] };
  const changed = plan.items.filter((i) => i.changed);
  const moved = [];
  for (let i = 0; i < changed.length; i++) {
    if (injectFaultAtIndex === i) {
      // BUG: leaves partially renamed files behind with rolledBack=false
      return { ok: false, error: `INJECTED_FAULT at ${i}`, renamed: moved, rolledBack: false, lockWarnings: [] };
    }
    const item = changed[i];
    fs.renameSync(path.resolve(dir, item.source), path.resolve(dir, item.target));
    moved.push({ source: item.source, target: item.target });
  }
  return { ok: true, batchId: 'mut-no-rollback', targetPlatform: plan.targetPlatform, renamed: moved, rolledBack: false, lockWarnings: [] };
}

export function rollbackBatch() {
  return { ok: false, error: 'ROLLBACK_DISABLED', restored: [], lockWarnings: [] };
}
