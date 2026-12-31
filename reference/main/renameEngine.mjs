/**
 * Two-phase transactional cross-platform batch rename engine (reference solution).
 * Guarantees:
 *   - Strict Main-process validation regardless of UI state.
 *   - Safe case-only renames and arbitrary swap cycles (A <-> B, A -> B -> C -> A).
 *   - Platform-aware Unicode NFC/NFD + case collision detection.
 *   - Atomic mid-batch fault recovery and reversible batch undo journal.
 *   - Explicit lock-warning reporting when a file cannot be restored during rollback.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { collisionKey, getShortcuts, normalizePlatform, validateTargetName } from './pathAdapter.mjs';

export { getShortcuts };

const journal = new Map();
let batchCounter = 0;

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeTempName(batchId, index, originalName) {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48);
  return `.clawrename_tmp_${batchId}_${index}_${safe}`;
}

export function scanDirectory(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const resolved = path.resolve(dir);
  return fs
    .readdirSync(resolved, { withFileTypes: true })
    .filter((d) => d.isFile() && !d.name.startsWith('.clawrename_tmp_'))
    .map((d) => d.name)
    .sort();
}

export function applyRulesToName(name, rules = {}) {
  let next = name;
  if (rules.find) {
    if (rules.useRegex) {
      const re = new RegExp(rules.find, 'g');
      next = next.replace(re, rules.replace ?? '');
    } else {
      next = next.split(rules.find).join(rules.replace ?? '');
    }
  }
  const dot = next.lastIndexOf('.');
  const stem = dot > 0 ? next.slice(0, dot) : next;
  const ext = dot > 0 ? next.slice(dot) : '';
  let nextStem = `${rules.prefix ?? ''}${stem}${rules.suffix ?? ''}`;
  if (rules.caseMode === 'upper') nextStem = nextStem.toUpperCase();
  if (rules.caseMode === 'lower') nextStem = nextStem.toLowerCase();
  if (rules.caseMode === 'title') {
    nextStem = nextStem.replace(/\b([a-zA-Z])/g, (c) => c.toUpperCase());
  }
  return `${nextStem}${ext}`;
}

export function previewBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = process.platform }) {
  const platform = normalizePlatform(targetPlatform);
  const existing = scanDirectory(dir);
  const existingSet = new Set(existing);

  // Build initial candidate list
  const items = existing.map((source) => {
    const hasExplicit = Object.prototype.hasOwnProperty.call(explicitTargets, source);
    let target = source;
    let ruleError = null;
    if (hasExplicit) {
      target = String(explicitTargets[source]);
    } else {
      try {
        target = applyRulesToName(source, rules);
      } catch (err) {
        ruleError = { code: 'INVALID_REGEX', message: err instanceof Error ? err.message : String(err) };
      }
    }
    const changed = source !== target;
    const errors = ruleError ? [ruleError] : changed ? validateTargetName(target, { dir, platform }) : [];
    return {
      source,
      target,
      changed,
      status: errors.length > 0 ? 'blocked' : changed ? 'ready' : 'unchanged',
      twoPhase: false,
      errors,
    };
  });

  // Key lookup for collision detection
  const sourceByKey = new Map();
  for (const item of items) {
    const key = collisionKey(item.source, platform);
    if (!sourceByKey.has(key)) sourceByKey.set(key, []);
    sourceByKey.get(key).push(item.source);
  }

  // Group ALL planned final names (including unchanged files) by platform collision key
  const targetGroups = new Map();
  for (const item of items) {
    const key = collisionKey(item.target, platform);
    if (!targetGroups.has(key)) targetGroups.set(key, []);
    targetGroups.get(key).push(item);
  }

  // Detect target-target collisions (including NFC vs NFD and case-insensitive collisions)
  for (const [, group] of targetGroups.entries()) {
    if (group.length > 1) {
      for (const item of group) {
        if (item.changed) {
          item.errors.push({
            code: 'TARGET_COLLISION',
            message: `Collides with ${group.filter((g) => g !== item).map((g) => g.source).join(', ')} under ${platform} rules.`,
          });
          item.status = 'blocked';
        }
      }
    }
  }

  // Check for existing un-moved collisions & determine two-phase staging needs
  const movingSourceKeys = new Set(items.filter((i) => i.changed).map((i) => collisionKey(i.source, platform)));
  for (const item of items) {
    if (!item.changed || item.status === 'blocked') continue;
    const srcKey = collisionKey(item.source, platform);
    const dstKey = collisionKey(item.target, platform);

    // Case-only rename on the same logical key (e.g., report.txt -> REPORT.txt)
    if (srcKey === dstKey && item.source !== item.target) {
      item.twoPhase = true;
      item.status = 'two_phase';
      continue;
    }

    // Target shares a key with another source that is itself moving in this batch (swap / cycle)
    if (movingSourceKeys.has(dstKey) && srcKey !== dstKey) {
      item.twoPhase = true;
      item.status = 'two_phase';
      continue;
    }

    // Exact target exists and is not part of this batch's sources (defensive guard)
    if (existingSet.has(item.target) && !movingSourceKeys.has(dstKey)) {
      item.errors.push({
        code: 'EXISTING_CONFLICT',
        message: `Target "${item.target}" already exists and is not being moved.`,
      });
      item.status = 'blocked';
    }
  }

  const blocked = items.filter((i) => i.status === 'blocked').length;
  const changed = items.filter((i) => i.changed).length;
  const twoPhase = items.filter((i) => i.twoPhase && i.status !== 'blocked').length;
  const unchanged = items.filter((i) => !i.changed).length;

  return {
    dir,
    targetPlatform: platform,
    items,
    summary: {
      total: items.length,
      changed,
      blocked,
      twoPhase,
      unchanged,
    },
    hasBlockingConflicts: blocked > 0,
  };
}

export function validatePlan(params) {
  return previewBatch(params);
}

function safePathInDir(resolvedDir, name) {
  const full = path.resolve(resolvedDir, name);
  const rel = path.relative(resolvedDir, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep)) {
    throw new Error(`PATH_TRAVERSAL: "${name}" escapes target directory.`);
  }
  return full;
}

function performTwoPhaseMoves({ dir, pairs, batchId, injectFaultAtIndex = null, simulateLockOnRollback = null }) {
  const resolvedDir = path.resolve(dir);
  const staged = [];
  const committed = [];
  const lockWarnings = [];

  try {
    // Phase 1: Stage every source file to a unique temporary sibling name
    for (let i = 0; i < pairs.length; i++) {
      const { from, to } = pairs[i];
      const srcPath = safePathInDir(resolvedDir, from);
      const tmpName = makeTempName(batchId, i, from);
      const tmpPath = safePathInDir(resolvedDir, tmpName);
      fs.renameSync(srcPath, tmpPath);
      staged.push({ from, to, tmpName, tmpPath, srcPath });
    }

    // Phase 2: Move every staged file to its final destination
    for (let i = 0; i < staged.length; i++) {
      const entry = staged[i];
      if (injectFaultAtIndex === i) {
        throw new Error(`INJECTED_FAULT at step ${i} (${entry.from} -> ${entry.to})`);
      }
      const dstPath = safePathInDir(resolvedDir, entry.to);
      fs.renameSync(entry.tmpPath, dstPath);
      committed.push({ ...entry, dstPath });
    }

    return { ok: true, committed, lockWarnings };
  } catch (err) {
    // Roll back committed Phase-2 items first -> temp names
    const rollbackQueue = [];
    for (let i = committed.length - 1; i >= 0; i--) {
      const entry = committed[i];
      if (simulateLockOnRollback && (simulateLockOnRollback === entry.to || simulateLockOnRollback === entry.from)) {
        lockWarnings.push({
          file: entry.to,
          original: entry.from,
          code: 'EBUSY_LOCKED',
          message: `Cannot restore "${entry.to}" -> "${entry.from}" because the file is locked externally.`,
        });
        continue;
      }
      try {
        fs.renameSync(entry.dstPath, entry.tmpPath);
        rollbackQueue.push(entry);
      } catch (rbErr) {
        lockWarnings.push({
          file: entry.to,
          original: entry.from,
          code: rbErr?.code || 'ROLLBACK_FAILED',
          message: rbErr instanceof Error ? rbErr.message : String(rbErr),
        });
      }
    }

    // Any still-staged items (never moved in Phase 2) also return to original name
    for (let i = staged.length - 1; i >= 0; i--) {
      const entry = staged[i];
      if (committed.some((c) => c.tmpPath === entry.tmpPath)) continue;
      rollbackQueue.push(entry);
    }

    for (const entry of rollbackQueue) {
      if (simulateLockOnRollback && simulateLockOnRollback === entry.from && !committed.some((c) => c.tmpPath === entry.tmpPath)) {
        lockWarnings.push({
          file: entry.tmpName,
          original: entry.from,
          code: 'EBUSY_LOCKED',
          message: `Cannot restore staged file "${entry.tmpName}" -> "${entry.from}" because it is locked externally.`,
        });
        continue;
      }
      try {
        if (fs.existsSync(entry.tmpPath)) {
          fs.renameSync(entry.tmpPath, entry.srcPath);
        }
      } catch (rbErr) {
        lockWarnings.push({
          file: entry.tmpName,
          original: entry.from,
          code: rbErr?.code || 'ROLLBACK_FAILED',
          message: rbErr instanceof Error ? rbErr.message : String(rbErr),
        });
      }
    }

    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      rolledBack: true,
      lockWarnings,
    };
  }
}

export function executeBatch({
  dir,
  rules = {},
  explicitTargets = {},
  targetPlatform = process.platform,
  injectFaultAtIndex = null,
  simulateLockOnRollback = null,
}) {
  if (!dir || !fs.existsSync(dir)) {
    return {
      ok: false,
      error: 'DIRECTORY_NOT_FOUND',
      renamed: [],
      rolledBack: false,
      lockWarnings: [],
    };
  }

  // Always re-validate inside Main process (never trust UI-only checks)
  const plan = previewBatch({ dir, rules, explicitTargets, targetPlatform });
  if (plan.hasBlockingConflicts) {
    return {
      ok: false,
      error: 'VALIDATION_BLOCKED',
      conflicts: plan.items.filter((i) => i.status === 'blocked'),
      renamed: [],
      rolledBack: false,
      lockWarnings: [],
    };
  }

  const changed = plan.items.filter((i) => i.changed);
  if (changed.length === 0) {
    return {
      ok: true,
      batchId: null,
      targetPlatform: plan.targetPlatform,
      renamed: [],
      rolledBack: false,
      lockWarnings: [],
    };
  }

  batchCounter += 1;
  const batchId = `b${batchCounter}-${crypto.randomBytes(4).toString('hex')}`;
  const pairs = changed.map((item) => ({ from: item.source, to: item.target }));

  const res = performTwoPhaseMoves({
    dir,
    pairs,
    batchId,
    injectFaultAtIndex,
    simulateLockOnRollback,
  });

  if (!res.ok) {
    return {
      ok: false,
      batchId,
      error: res.error,
      renamed: [],
      rolledBack: true,
      lockWarnings: res.lockWarnings,
    };
  }

  const renamed = res.committed.map((c) => ({
    source: c.from,
    target: c.to,
    sha256: sha256File(c.dstPath),
  }));

  journal.set(batchId, {
    batchId,
    dir: path.resolve(dir),
    targetPlatform: plan.targetPlatform,
    ops: renamed,
    createdAt: new Date().toISOString(),
  });

  return {
    ok: true,
    batchId,
    targetPlatform: plan.targetPlatform,
    renamed,
    rolledBack: false,
    lockWarnings: [],
  };
}

export function rollbackBatch({ batchId, dir, simulateLockOnRollback = null } = {}) {
  let entry = batchId ? journal.get(batchId) : null;
  if (!entry && dir) {
    const resolved = path.resolve(dir);
    const matching = Array.from(journal.values()).filter((j) => j.dir === resolved);
    entry = matching[matching.length - 1] || null;
  }
  if (!entry) {
    return {
      ok: false,
      error: 'BATCH_NOT_FOUND',
      restored: [],
      lockWarnings: [],
    };
  }

  const reversePairs = entry.ops.map((op) => ({ from: op.target, to: op.source }));
  const res = performTwoPhaseMoves({
    dir: entry.dir,
    pairs: reversePairs,
    batchId: `undo-${entry.batchId}`,
    simulateLockOnRollback,
  });

  if (!res.ok) {
    return {
      ok: false,
      batchId: entry.batchId,
      error: res.error,
      restored: [],
      lockWarnings: res.lockWarnings,
    };
  }

  journal.delete(entry.batchId);
  const restored = res.committed.map((c) => ({
    from: c.from,
    to: c.to,
    sha256: sha256File(c.dstPath),
  }));

  return {
    ok: true,
    batchId: entry.batchId,
    restored,
    lockWarnings: [],
  };
}

export function getHistory(dir = null) {
  const all = Array.from(journal.values());
  if (!dir) return all;
  const resolved = path.resolve(dir);
  return all.filter((j) => j.dir === resolved);
}
