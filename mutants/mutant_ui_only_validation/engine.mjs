/**
 * Mutant 2: Skips Main-process validation inside executeBatch (UI-only validation bypass).
 * Expected kill: Direct IPC executeBatch test with CON.txt / traversal succeeds instead of rejecting.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getShortcuts, previewBatch, rollbackBatch, scanDirectory } from '../../reference/main/renameEngine.mjs';

export { getShortcuts, previewBatch, rollbackBatch, scanDirectory };

export function executeBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = process.platform }) {
  const files = scanDirectory(dir);
  const renamed = [];
  for (const source of files) {
    if (!Object.prototype.hasOwnProperty.call(explicitTargets, source)) continue;
    const target = explicitTargets[source];
    const src = path.resolve(dir, source);
    const dst = path.resolve(dir, target);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    renamed.push({
      source,
      target,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(dst)).digest('hex'),
    });
  }
  return { ok: true, batchId: 'mut-ui-only', targetPlatform, renamed, rolledBack: false, lockWarnings: [] };
}
