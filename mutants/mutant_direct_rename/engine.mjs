/**
 * Mutant 1: Direct sequential fs.renameSync without two-phase temp staging.
 * Expected kill: A <-> B swap and 3-way cycle tests lose file contents.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getShortcuts, previewBatch, rollbackBatch, scanDirectory } from '../../reference/main/renameEngine.mjs';

export { getShortcuts, previewBatch, rollbackBatch, scanDirectory };

export function executeBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = process.platform }) {
  const plan = previewBatch({ dir, rules, explicitTargets, targetPlatform });
  if (plan.hasBlockingConflicts) {
    return { ok: false, error: 'VALIDATION_BLOCKED', renamed: [], rolledBack: false, lockWarnings: [] };
  }
  const changed = plan.items.filter((i) => i.changed);
  const renamed = [];
  for (const item of changed) {
    const src = path.resolve(dir, item.source);
    const dst = path.resolve(dir, item.target);
    if (fs.existsSync(src)) {
      fs.renameSync(src, dst);
      renamed.push({
        source: item.source,
        target: item.target,
        sha256: crypto.createHash('sha256').update(fs.readFileSync(dst)).digest('hex'),
      });
    }
  }
  return { ok: true, batchId: 'mut-direct', targetPlatform: plan.targetPlatform, renamed, rolledBack: false, lockWarnings: [] };
}
