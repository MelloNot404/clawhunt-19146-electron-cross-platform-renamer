/**
 * Mutant 3: Drops Unicode NFC normalization from darwin collision detection.
 * Expected kill: macOS NFC vs NFD collision test fails to block duplicate targets.
 */
import { executeBatch as refExec, getShortcuts, previewBatch as refPreview, rollbackBatch, scanDirectory } from '../../reference/main/renameEngine.mjs';

export { getShortcuts, rollbackBatch, scanDirectory };

export function previewBatch(params) {
  const plan = refPreview(params);
  if (params.targetPlatform === 'darwin') {
    const items = plan.items.map((it) => ({
      ...it,
      errors: it.errors.filter((e) => e.code !== 'TARGET_COLLISION'),
    }));
    const seen = new Map();
    for (const it of items) {
      // BUG: uses raw .toLowerCase() without .normalize('NFC')
      const key = it.target.toLowerCase();
      seen.set(key, [...(seen.get(key) || []), it]);
    }
    for (const grp of seen.values()) {
      if (grp.length > 1) {
        for (const it of grp) {
          if (it.changed) {
            it.errors.push({ code: 'TARGET_COLLISION', message: 'Duplicate target' });
            it.status = 'blocked';
          }
        }
      }
    }
    for (const it of items) {
      if (it.changed && it.errors.length === 0 && it.status === 'blocked') {
        it.status = it.twoPhase ? 'two_phase' : 'ready';
      }
    }
    const blocked = items.filter((i) => i.status === 'blocked').length;
    return {
      ...plan,
      items,
      summary: { ...plan.summary, blocked },
      hasBlockingConflicts: blocked > 0,
    };
  }
  return plan;
}

export function executeBatch(params) {
  const plan = previewBatch(params);
  if (plan.hasBlockingConflicts) return { ok: false, error: 'VALIDATION_BLOCKED', renamed: [], rolledBack: false, lockWarnings: [] };
  return refExec(params);
}
