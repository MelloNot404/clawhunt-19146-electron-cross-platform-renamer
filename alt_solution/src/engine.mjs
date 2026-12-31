/**
 * Structurally distinct clean-room alternative implementation for Order #19146.
 * Uses a dedicated UUID staging subdirectory and independent rule evaluators,
 * exposing the same black-box contract as reference/.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const RESERVED_WIN = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

const undoStack = new Map();

function digest(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function normKey(name, osMode) {
  if (osMode === 'linux') return name;
  return name.normalize('NFC').toLowerCase();
}

function checkNameRules(name, dir, osMode) {
  const errs = [];
  if (!name) return [{ code: 'EMPTY_NAME', message: 'Empty filename' }];
  if (name === '.' || name === '..' || name.includes('\0') || name.includes('/')) {
    errs.push({ code: 'PATH_TRAVERSAL', message: 'Invalid path segment' });
  }
  if (osMode === 'win32') {
    if (name.includes('\\')) errs.push({ code: 'ILLEGAL_SEPARATOR', message: 'Backslash disallowed' });
    if (/[<>:"|?*\x00-\x1f]/.test(name)) errs.push({ code: 'WIN_ILLEGAL_CHAR', message: 'Illegal Windows char' });
    const base = name.split('.')[0].toUpperCase();
    if (RESERVED_WIN.has(base)) errs.push({ code: 'WIN_RESERVED_NAME', message: 'Reserved Windows device' });
    if (/[ .]$/.test(name)) errs.push({ code: 'WIN_TRAILING_CHAR', message: 'Trailing dot or space' });
    if (name.length > 255) errs.push({ code: 'NAME_TOO_LONG', message: 'Name > 255' });
    if (dir && path.win32.join(dir, name).length > 260) errs.push({ code: 'WIN_PATH_TOO_LONG', message: 'Path > 260' });
  } else if (osMode === 'darwin') {
    if (/[:\\]/.test(name)) errs.push({ code: 'DARWIN_ILLEGAL_CHAR', message: 'Illegal macOS char' });
    if (Buffer.byteLength(name, 'utf8') > 255) errs.push({ code: 'NAME_TOO_LONG', message: 'Name > 255 bytes' });
  } else {
    if (name.includes('\\') && name.includes('..')) errs.push({ code: 'PATH_TRAVERSAL', message: 'Traversal sequence' });
    if (Buffer.byteLength(name, 'utf8') > 255) errs.push({ code: 'NAME_TOO_LONG', message: 'Name > 255 bytes' });
  }
  return errs;
}

function listFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name).sort();
}

function transform(name, rules = {}) {
  let out = name;
  if (rules.find) {
    out = rules.useRegex ? out.replace(new RegExp(rules.find, 'g'), rules.replace ?? '') : out.split(rules.find).join(rules.replace ?? '');
  }
  const idx = out.lastIndexOf('.');
  let stem = idx > 0 ? out.slice(0, idx) : out;
  const ext = idx > 0 ? out.slice(idx) : '';
  stem = `${rules.prefix ?? ''}${stem}${rules.suffix ?? ''}`;
  if (rules.caseMode === 'upper') stem = stem.toUpperCase();
  if (rules.caseMode === 'lower') stem = stem.toLowerCase();
  if (rules.caseMode === 'title') stem = stem.replace(/\b([a-zA-Z])/g, (c) => c.toUpperCase());
  return stem + ext;
}

export function getShortcuts(platform = process.platform) {
  const osMode = ['win32', 'darwin', 'linux'].includes(platform) ? platform : 'linux';
  const mac = osMode === 'darwin';
  return {
    platform: osMode,
    modifier: mac ? 'Meta' : 'Ctrl',
    label: mac ? '⌘' : 'Ctrl',
    preview: { accelerator: `${mac ? 'Cmd' : 'Ctrl'}+P`, key: 'p', modifier: mac ? 'metaKey' : 'ctrlKey', display: `${mac ? '⌘' : 'Ctrl'}+P` },
    execute: { accelerator: `${mac ? 'Cmd' : 'Ctrl'}+Enter`, key: 'Enter', modifier: mac ? 'metaKey' : 'ctrlKey', display: `${mac ? '⌘' : 'Ctrl'}+Enter` },
    undo: { accelerator: `${mac ? 'Cmd' : 'Ctrl'}+Z`, key: 'z', modifier: mac ? 'metaKey' : 'ctrlKey', display: `${mac ? '⌘' : 'Ctrl'}+Z` },
  };
}

export function previewBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = process.platform }) {
  const osMode = ['win32', 'darwin', 'linux'].includes(targetPlatform) ? targetPlatform : 'linux';
  const files = listFiles(dir);
  const items = files.map((source) => {
    const target = Object.prototype.hasOwnProperty.call(explicitTargets, source) ? String(explicitTargets[source]) : transform(source, rules);
    const changed = source !== target;
    const errors = changed ? checkNameRules(target, dir, osMode) : [];
    return { source, target, changed, status: errors.length ? 'blocked' : changed ? 'ready' : 'unchanged', twoPhase: false, errors };
  });

  const bucket = new Map();
  for (const it of items) {
    const k = normKey(it.target, osMode);
    bucket.set(k, [...(bucket.get(k) || []), it]);
  }
  for (const grp of bucket.values()) {
    if (grp.length > 1) {
      for (const it of grp) {
        if (it.changed) {
          it.errors.push({ code: 'TARGET_COLLISION', message: `Collision in ${osMode} mode` });
          it.status = 'blocked';
        }
      }
    }
  }
  const moving = new Set(items.filter((i) => i.changed).map((i) => normKey(i.source, osMode)));
  for (const it of items) {
    if (it.changed && it.status !== 'blocked' && moving.has(normKey(it.target, osMode))) {
      it.twoPhase = true;
      it.status = 'two_phase';
    }
  }
  const blocked = items.filter((i) => i.status === 'blocked').length;
  return {
    dir,
    targetPlatform: osMode,
    items,
    summary: {
      total: items.length,
      changed: items.filter((i) => i.changed).length,
      blocked,
      twoPhase: items.filter((i) => i.twoPhase && i.status !== 'blocked').length,
      unchanged: items.filter((i) => !i.changed).length,
    },
    hasBlockingConflicts: blocked > 0,
  };
}

function stageAndCommit(dir, pairs, { injectFaultAtIndex = null, simulateLockOnRollback = null } = {}) {
  const root = path.resolve(dir);
  const stageDir = path.join(root, `.alt_stage_${crypto.randomUUID()}`);
  fs.mkdirSync(stageDir);
  const movedToStage = [];
  const movedToDest = [];
  const lockWarnings = [];

  try {
    for (let i = 0; i < pairs.length; i++) {
      const fromFull = path.resolve(root, pairs[i].from);
      const stageFull = path.join(stageDir, `item_${i}`);
      fs.renameSync(fromFull, stageFull);
      movedToStage.push({ ...pairs[i], fromFull, stageFull });
    }
    for (let i = 0; i < movedToStage.length; i++) {
      if (injectFaultAtIndex === i) throw new Error(`Injected alt fault at ${i}`);
      const m = movedToStage[i];
      const toFull = path.resolve(root, m.to);
      fs.renameSync(m.stageFull, toFull);
      movedToDest.push({ ...m, toFull });
    }
    fs.rmSync(stageDir, { recursive: true, force: true });
    return { ok: true, movedToDest, lockWarnings };
  } catch (err) {
    for (let i = movedToDest.length - 1; i >= 0; i--) {
      const m = movedToDest[i];
      if (simulateLockOnRollback && (simulateLockOnRollback === m.to || simulateLockOnRollback === m.from)) {
        lockWarnings.push({ file: m.to, original: m.from, code: 'EBUSY_LOCKED', message: 'Locked externally' });
        continue;
      }
      fs.renameSync(m.toFull, m.stageFull);
    }
    for (let i = movedToStage.length - 1; i >= 0; i--) {
      const m = movedToStage[i];
      if (fs.existsSync(m.stageFull)) {
        if (simulateLockOnRollback && simulateLockOnRollback === m.from) {
          lockWarnings.push({ file: m.from, original: m.from, code: 'EBUSY_LOCKED', message: 'Locked externally' });
          continue;
        }
        fs.renameSync(m.stageFull, m.fromFull);
      }
    }
    try {
      if (fs.readdirSync(stageDir).length === 0) fs.rmdirSync(stageDir);
    } catch {
      // keep if locked remnant remains
    }
    return { ok: false, error: err.message, rolledBack: true, lockWarnings };
  }
}

export function executeBatch({ dir, rules = {}, explicitTargets = {}, targetPlatform = process.platform, injectFaultAtIndex = null, simulateLockOnRollback = null }) {
  const plan = previewBatch({ dir, rules, explicitTargets, targetPlatform });
  if (plan.hasBlockingConflicts) {
    return { ok: false, error: 'VALIDATION_BLOCKED', conflicts: plan.items.filter((i) => i.status === 'blocked'), renamed: [], rolledBack: false, lockWarnings: [] };
  }
  const changed = plan.items.filter((i) => i.changed);
  if (changed.length === 0) return { ok: true, batchId: null, targetPlatform: plan.targetPlatform, renamed: [], rolledBack: false, lockWarnings: [] };
  const res = stageAndCommit(dir, changed.map((i) => ({ from: i.source, to: i.target })), { injectFaultAtIndex, simulateLockOnRollback });
  if (!res.ok) return { ok: false, error: res.error, renamed: [], rolledBack: true, lockWarnings: res.lockWarnings };
  const batchId = `alt-${crypto.randomUUID().slice(0, 8)}`;
  const renamed = res.movedToDest.map((m) => ({ source: m.from, target: m.to, sha256: digest(m.toFull) }));
  undoStack.set(batchId, { dir: path.resolve(dir), ops: renamed });
  return { ok: true, batchId, targetPlatform: plan.targetPlatform, renamed, rolledBack: false, lockWarnings: [] };
}

export function rollbackBatch({ batchId, dir, simulateLockOnRollback = null } = {}) {
  const entry = batchId ? undoStack.get(batchId) : null;
  if (!entry) return { ok: false, error: 'BATCH_NOT_FOUND', restored: [], lockWarnings: [] };
  const res = stageAndCommit(entry.dir, entry.ops.map((o) => ({ from: o.target, to: o.source })), { simulateLockOnRollback });
  if (!res.ok) return { ok: false, error: res.error, restored: [], lockWarnings: res.lockWarnings };
  undoStack.delete(batchId);
  return { ok: true, batchId, restored: res.movedToDest.map((m) => ({ from: m.from, to: m.to, sha256: digest(m.toFull) })), lockWarnings: [] };
}

export { listFiles as scanDirectory };
