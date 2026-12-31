import { describe, expect, it, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

type EngineModule = {
  previewBatch: (args: Record<string, unknown>) => {
    dir: string;
    targetPlatform: string;
    items: {
      source: string;
      target: string;
      changed: boolean;
      status: string;
      twoPhase: boolean;
      errors: { code: string; message: string }[];
    }[];
    summary: { total: number; changed: number; blocked: number; twoPhase: number; unchanged: number };
    hasBlockingConflicts: boolean;
  };
  executeBatch: (args: Record<string, unknown>) => {
    ok: boolean;
    batchId?: string | null;
    error?: string;
    renamed?: { source: string; target: string; sha256?: string }[];
    rolledBack?: boolean;
    lockWarnings?: { file: string; original?: string; code?: string; message?: string }[];
  };
  rollbackBatch: (args?: Record<string, unknown>) => {
    ok: boolean;
    batchId?: string;
    error?: string;
    restored?: { from: string; to: string; sha256?: string }[];
    lockWarnings?: { file: string; message?: string }[];
  };
  getShortcuts: (platform: string) => {
    platform: string;
    modifier: string;
    label: string;
    preview: { accelerator: string; key: string; modifier: string; display: string };
    execute: { accelerator: string; key: string; modifier: string; display: string };
    undo: { accelerator: string; key: string; modifier: string; display: string };
  };
};

let engine: EngineModule;

beforeAll(async () => {
  const target = process.env.TARGET_ENGINE
    ? path.resolve(process.env.TARGET_ENGINE)
    : path.resolve(process.cwd(), 'reference/main/renameEngine.mjs');
  engine = (await import(pathToFileURL(target).href)) as EngineModule;
});

function withTempFiles(files: Record<string, string>, fn: (dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-vitest-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), content, 'utf8');
    }
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function sha(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

describe('Cross-Platform Batch Renamer Black-Box Contract', () => {
  it('1. win32 blocks reserved device names, illegal chars, trailing space/dot, and traversal', () => {
    withTempFiles({ 'a.txt': 'A', 'b.txt': 'B', 'c.txt': 'C', 'd.txt': 'D', 'e.txt': 'E', 'f.txt': 'F' }, (dir) => {
      const plan = engine.previewBatch({
        dir,
        targetPlatform: 'win32',
        explicitTargets: {
          'a.txt': 'CON.txt',
          'b.txt': 'nul',
          'c.txt': 'bad:name?.txt',
          'd.txt': 'trailing ',
          'e.txt': 'trailing.',
          'f.txt': '../escape.txt',
        },
      });
      expect(plan.hasBlockingConflicts).toBe(true);
      expect(plan.summary.blocked).toBe(6);
      for (const it of plan.items) {
        expect(it.status).toBe('blocked');
        expect(it.errors.length).toBeGreaterThan(0);
      }
    });
  });

  it('2. win32 blocks segment >255 chars and full path >260 chars', () => {
    withTempFiles({ 'short.txt': 'S' }, (dir) => {
      const longSeg = `${'x'.repeat(256)}.txt`;
      const p1 = engine.previewBatch({
        dir,
        targetPlatform: 'win32',
        explicitTargets: { 'short.txt': longSeg },
      });
      expect(p1.hasBlockingConflicts).toBe(true);

      const deepDir = 'C:\\very\\long\\' + 'folder\\'.repeat(35);
      const p2 = engine.previewBatch({
        dir,
        targetPlatform: 'win32',
        explicitTargets: { 'short.txt': 'file_near_limit.txt' },
      });
      expect(p2.hasBlockingConflicts).toBe(false);
      // Verify long path via explicit target exceeding 260 when combined with deep host dir
      const nearLimit = `${'y'.repeat(Math.max(10, 265 - dir.length))}.txt`;
      const p3 = engine.previewBatch({
        dir,
        targetPlatform: 'win32',
        explicitTargets: { 'short.txt': nearLimit },
      });
      expect(deepDir.length).toBeGreaterThan(200);
      expect(p3.hasBlockingConflicts).toBe(true);
    });
  });

  it('3. darwin detects Unicode NFC vs NFD target collisions and illegal colon/slash', () => {
    withTempFiles({ 'src_a.txt': 'NFC', 'src_b.txt': 'NFD', 'src_c.txt': 'BAD' }, (dir) => {
      const nfc = 'caf\u00e9.txt';
      const nfd = 'cafe\u0301.txt';
      expect(nfc).not.toBe(nfd);
      expect(nfc.normalize('NFC')).toBe(nfd.normalize('NFC'));

      const plan = engine.previewBatch({
        dir,
        targetPlatform: 'darwin',
        explicitTargets: {
          'src_a.txt': nfc,
          'src_b.txt': nfd,
          'src_c.txt': 'bad:mac.txt',
        },
      });
      expect(plan.hasBlockingConflicts).toBe(true);
      const a = plan.items.find((i) => i.source === 'src_a.txt')!;
      const b = plan.items.find((i) => i.source === 'src_b.txt')!;
      const c = plan.items.find((i) => i.source === 'src_c.txt')!;
      expect(a.status).toBe('blocked');
      expect(b.status).toBe('blocked');
      expect(c.status).toBe('blocked');
    });
  });

  it('4. linux allows case-distinct Foo.txt/foo.txt and CON.txt while blocking slash and exact dupes', () => {
    withTempFiles({ 'one.txt': '1', 'two.txt': '2', 'three.txt': '3' }, (dir) => {
      const okPlan = engine.previewBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'one.txt': 'Foo.txt', 'two.txt': 'foo.txt', 'three.txt': 'CON.txt' },
      });
      expect(okPlan.hasBlockingConflicts).toBe(false);
      expect(okPlan.summary.blocked).toBe(0);

      const badPlan = engine.previewBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'one.txt': 'dup.txt', 'two.txt': 'dup.txt', 'three.txt': 'sub/escape.txt' },
      });
      expect(badPlan.hasBlockingConflicts).toBe(true);
      expect(badPlan.summary.blocked).toBe(3);
    });
  });

  it('5. case-only rename preserves content with zero leftover temp files', () => {
    withTempFiles({ 'report.txt': 'REPORT-BYTES-123' }, (dir) => {
      const origHash = sha(path.join(dir, 'report.txt'));
      const res = engine.executeBatch({
        dir,
        targetPlatform: 'win32',
        explicitTargets: { 'report.txt': 'REPORT.txt' },
      });
      expect(res.ok).toBe(true);
      const entries = fs.readdirSync(dir);
      expect(entries).toEqual(['REPORT.txt']);
      expect(sha(path.join(dir, 'REPORT.txt'))).toBe(origHash);
    });
  });

  it('6. two-phase staging swaps A <-> B losslessly with full content integrity', () => {
    withTempFiles({ 'alpha.txt': 'ALPHA-CONTENT-001', 'beta.txt': 'BETA-CONTENT-002' }, (dir) => {
      const res = engine.executeBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'alpha.txt': 'beta.txt', 'beta.txt': 'alpha.txt' },
      });
      expect(res.ok).toBe(true);
      expect(fs.readdirSync(dir).sort()).toEqual(['alpha.txt', 'beta.txt']);
      expect(fs.readFileSync(path.join(dir, 'alpha.txt'), 'utf8')).toBe('BETA-CONTENT-002');
      expect(fs.readFileSync(path.join(dir, 'beta.txt'), 'utf8')).toBe('ALPHA-CONTENT-001');
    });
  });

  it('7. three-way cycle A -> B -> C -> A preserves all three file contents', () => {
    withTempFiles({ 'a.txt': 'A1', 'b.txt': 'B2', 'c.txt': 'C3' }, (dir) => {
      const res = engine.executeBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'a.txt': 'b.txt', 'b.txt': 'c.txt', 'c.txt': 'a.txt' },
      });
      expect(res.ok).toBe(true);
      expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('A1');
      expect(fs.readFileSync(path.join(dir, 'c.txt'), 'utf8')).toBe('B2');
      expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('C3');
    });
  });

  it('8. Main-process executeBatch rejects illegal targets directly (blocks UI-only bypass)', () => {
    withTempFiles({ 'safe.txt': 'KEEP-ME' }, (dir) => {
      const res = engine.executeBatch({
        dir,
        targetPlatform: 'win32',
        explicitTargets: { 'safe.txt': 'CON.txt' },
      });
      expect(res.ok).toBe(false);
      expect(fs.readdirSync(dir)).toEqual(['safe.txt']);
      expect(fs.readFileSync(path.join(dir, 'safe.txt'), 'utf8')).toBe('KEEP-ME');
    });
  });

  it('9. mid-batch injected fault rolls back every file cleanly and reports lock warnings when locked', () => {
    withTempFiles({ 'doc_a.txt': 'DOC-A', 'doc_b.txt': 'DOC-B', 'doc_c.txt': 'DOC-C' }, (dir) => {
      const res = engine.executeBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'doc_a.txt': 'x_a.txt', 'doc_b.txt': 'x_b.txt', 'doc_c.txt': 'x_c.txt' },
        injectFaultAtIndex: 2,
      });
      expect(res.ok).toBe(false);
      expect(res.rolledBack).toBe(true);
      expect(fs.readdirSync(dir).sort()).toEqual(['doc_a.txt', 'doc_b.txt', 'doc_c.txt']);
      expect(fs.readFileSync(path.join(dir, 'doc_a.txt'), 'utf8')).toBe('DOC-A');
      expect(fs.readFileSync(path.join(dir, 'doc_b.txt'), 'utf8')).toBe('DOC-B');
      expect(fs.readFileSync(path.join(dir, 'doc_c.txt'), 'utf8')).toBe('DOC-C');
    });

    withTempFiles({ 'doc_a.txt': 'DOC-A', 'doc_b.txt': 'DOC-B', 'doc_c.txt': 'DOC-C' }, (dir) => {
      const res = engine.executeBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'doc_a.txt': 'x_a.txt', 'doc_b.txt': 'x_b.txt', 'doc_c.txt': 'x_c.txt' },
        injectFaultAtIndex: 2,
        simulateLockOnRollback: 'x_a.txt',
      });
      expect(res.ok).toBe(false);
      expect((res.lockWarnings ?? []).length).toBeGreaterThan(0);
      // Other unlocked files still restored cleanly
      expect(fs.existsSync(path.join(dir, 'doc_b.txt'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'doc_c.txt'))).toBe(true);
    });
  });

  it('10. rollbackBatch reverses A <-> B swap cleanly to exact original hashes', () => {
    withTempFiles({ 'alpha.txt': 'ALPHA-ORIG', 'beta.txt': 'BETA-ORIG' }, (dir) => {
      const origA = sha(path.join(dir, 'alpha.txt'));
      const origB = sha(path.join(dir, 'beta.txt'));
      const execRes = engine.executeBatch({
        dir,
        targetPlatform: 'linux',
        explicitTargets: { 'alpha.txt': 'beta.txt', 'beta.txt': 'alpha.txt' },
      });
      expect(execRes.ok).toBe(true);
      expect(fs.readFileSync(path.join(dir, 'alpha.txt'), 'utf8')).toBe('BETA-ORIG');

      const undoRes = engine.rollbackBatch({ batchId: execRes.batchId, dir });
      expect(undoRes.ok).toBe(true);
      expect(sha(path.join(dir, 'alpha.txt'))).toBe(origA);
      expect(sha(path.join(dir, 'beta.txt'))).toBe(origB);
    });
  });

  it('11. getShortcuts maps Meta/Command on darwin and Ctrl on win32/linux', () => {
    const mac = engine.getShortcuts('darwin');
    expect(mac.modifier).toBe('Meta');
    expect(mac.label).toContain('⌘');
    expect(mac.preview.modifier).toBe('metaKey');
    expect(mac.execute.display).toContain('⌘');

    const win = engine.getShortcuts('win32');
    expect(win.modifier).toBe('Ctrl');
    expect(win.preview.modifier).toBe('ctrlKey');

    const lin = engine.getShortcuts('linux');
    expect(lin.modifier).toBe('Ctrl');
    expect(lin.undo.modifier).toBe('ctrlKey');
  });
});
