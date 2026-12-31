/**
 * Starter (intentionally defective) batch renamer engine for Order #19146.
 * Contains 6 realistic cross-platform defects:
 *   1. Hardcodes '/' concatenation instead of node:path and lacks traversal guards.
 *   2. Missing Windows reserved-name, illegal-char, trailing-space/dot & length checks.
 *   3. Sequential direct fs.renameSync overwrites target B on A <-> B swaps.
 *   4. Missing Unicode NFC/NFD normalization collision checks on darwin.
 *   5. No rollback / undo journal on mid-batch errors or manual undo.
 *   6. Hardcodes Ctrl shortcuts even on darwin (should map to Meta / Command).
 */
import fs from 'node:fs';
import crypto from 'node:crypto';

const history = new Map();

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function getShortcuts(_platform) {
  return {
    platform: 'win32',
    modifier: 'Ctrl',
    label: 'Ctrl',
    preview: { accelerator: 'Ctrl+P', key: 'p', modifier: 'ctrlKey', display: 'Ctrl+P' },
    execute: { accelerator: 'Ctrl+Enter', key: 'Enter', modifier: 'ctrlKey', display: 'Ctrl+Enter' },
    undo: { accelerator: 'Ctrl+Z', key: 'z', modifier: 'ctrlKey', display: 'Ctrl+Z' },
  };
}

export function scanDirectory(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile())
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
    nextStem = nextStem.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return `${nextStem}${ext}`;
}

export function previewBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = 'linux' }) {
  const existing = scanDirectory(dir);
  const items = existing.map((source) => {
    const target = Object.prototype.hasOwnProperty.call(explicitTargets, source)
      ? explicitTargets[source]
      : applyRulesToName(source, rules);
    const changed = source !== target;
    return {
      source,
      target,
      changed,
      status: changed ? 'ready' : 'unchanged',
      twoPhase: false,
      errors: [],
    };
  });
  return {
    dir,
    targetPlatform,
    items,
    summary: {
      total: items.length,
      changed: items.filter((i) => i.changed).length,
      blocked: 0,
      twoPhase: 0,
      unchanged: items.filter((i) => !i.changed).length,
    },
    hasBlockingConflicts: false,
  };
}

export function validatePlan(params) {
  return previewBatch(params);
}

export function executeBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = 'linux', injectFaultAtIndex = null }) {
  const plan = previewBatch({ dir, rules, explicitTargets, targetPlatform });
  const changed = plan.items.filter((i) => i.changed);
  const executed = [];
  for (let i = 0; i < changed.length; i++) {
    const item = changed[i];
    if (injectFaultAtIndex === i) {
      throw new Error(`Injected fault at index ${i} (${item.source})`);
    }
    // BUG: hardcoded '/' join & direct overwrite without 2-phase staging or rollback
    const srcPath = `${dir}/${item.source}`;
    const dstPath = `${dir}/${item.target}`;
    if (fs.existsSync(srcPath)) {
      fs.renameSync(srcPath, dstPath);
      executed.push({ source: item.source, target: item.target, sha256: sha256File(dstPath) });
    }
  }
  const batchId = `ws-${Date.now()}`;
  history.set(batchId, { batchId, dir, ops: executed });
  return {
    ok: true,
    batchId,
    targetPlatform,
    renamed: executed,
    rolledBack: false,
    lockWarnings: [],
  };
}

export function rollbackBatch() {
  // BUG: rollback is unimplemented in starter workspace
  return {
    ok: false,
    error: 'ROLLBACK_NOT_IMPLEMENTED',
    restored: [],
    lockWarnings: [],
  };
}

export function getHistory() {
  return Array.from(history.values());
}
