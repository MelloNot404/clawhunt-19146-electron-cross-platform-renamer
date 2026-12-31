/**
 * Verifies deterministic fixture seeding across two clean temporary runs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { seedFixtures } from './seed_fixtures.mjs';

function treeDigest(root) {
  const hash = crypto.createHash('sha256');
  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (e.isDirectory()) {
        hash.update(`D:${rel}\n`);
        walk(full);
      } else if (e.isFile()) {
        const fh = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        hash.update(`F:${rel}:${fh}\n`);
      }
    }
  }
  walk(root);
  return hash.digest('hex');
}

const d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-repro1-'));
const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-repro2-'));
try {
  seedFixtures(d1);
  seedFixtures(d2);
  const h1 = treeDigest(d1);
  const h2 = treeDigest(d2);
  const ok = h1 === h2;
  console.log(`REPRO_CHECK ${ok ? 'PASS' : 'FAIL'} | run1_sha256=${h1.slice(0, 16)} run2_sha256=${h2.slice(0, 16)} identical=${ok}`);
  process.exit(ok ? 0 : 1);
} finally {
  fs.rmSync(d1, { recursive: true, force: true });
  fs.rmSync(d2, { recursive: true, force: true });
}
