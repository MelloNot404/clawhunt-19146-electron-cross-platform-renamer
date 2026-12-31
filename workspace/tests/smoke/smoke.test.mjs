import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeBatch, previewBatch } from '../../main/renamer.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-smoke-'));
try {
  fs.writeFileSync(path.join(tmp, 'file_a.txt'), 'HELLO-A', 'utf8');
  fs.writeFileSync(path.join(tmp, 'file_b.txt'), 'HELLO-B', 'utf8');

  const plan = previewBatch({ dir: tmp, rules: { prefix: 'pre_' }, targetPlatform: 'linux' });
  assert.equal(plan.items.length, 2);
  assert.equal(plan.summary.changed, 2);

  const res = executeBatch({ dir: tmp, rules: { prefix: 'pre_' }, targetPlatform: 'linux' });
  assert.equal(res.ok, true);
  assert.equal(fs.readFileSync(path.join(tmp, 'pre_file_a.txt'), 'utf8'), 'HELLO-A');
  assert.equal(fs.readFileSync(path.join(tmp, 'pre_file_b.txt'), 'utf8'), 'HELLO-B');
  console.log('WORKSPACE_SMOKE: PASS');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
