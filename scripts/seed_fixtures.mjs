/**
 * Deterministic synthetic fixture generator for Order #19146.
 * Usage:
 *   node scripts/seed_fixtures.mjs [targetDir]
 * Defaults to fixtures/rename_cases relative to repository root.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const FIXTURE_TREE = {
  case_case_only: {
    'report.txt': 'QUARTERLY-REPORT-2026-Q4\nSynthetic deterministic content.\n',
    'README.md': '# Case-Only Rename Fixture\nPreserve bytes on case change.\n',
    'notes.csv': 'id,note\n1,alpha\n2,beta\n',
  },
  case_swap_ab: {
    'alpha.txt': 'ALPHA-CONTENT-001\n',
    'beta.txt': 'BETA-CONTENT-002\n',
    'gamma.txt': 'GAMMA-CONTENT-003\n',
  },
  case_illegal_names: {
    'draft_01.txt': 'DRAFT-001\n',
    'invoice_02.pdf': 'SYNTHETIC-PDF-HEADER-002\n',
    'summary_03.md': '# Summary 003\n',
  },
  case_unicode_nfc_nfd: {
    'source_a.txt': 'CAFE-NFC-SOURCE-A\n',
    'source_b.txt': 'CAFE-NFD-SOURCE-B\n',
  },
  case_rollback_fault: {
    'doc_a.txt': 'DOC-A-ORIGINAL\n',
    'doc_b.txt': 'DOC-B-ORIGINAL\n',
    'doc_c.txt': 'DOC-C-ORIGINAL\n',
  },
};

export function seedFixtures(targetRoot = path.join(ROOT, 'fixtures', 'rename_cases')) {
  fs.rmSync(targetRoot, { recursive: true, force: true });
  fs.mkdirSync(targetRoot, { recursive: true });
  const created = [];
  for (const [caseName, files] of Object.entries(FIXTURE_TREE).sort()) {
    const dir = path.join(targetRoot, caseName);
    fs.mkdirSync(dir, { recursive: true });
    for (const [fileName, content] of Object.entries(files).sort()) {
      const full = path.join(dir, fileName);
      fs.writeFileSync(full, content, { encoding: 'utf8' });
      created.push(path.posix.join(caseName, fileName));
    }
  }
  return { targetRoot, files: created };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const custom = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'fixtures', 'rename_cases');
  const res = seedFixtures(custom);
  console.log(`SEEDED ${res.files.length} fixture files`);
}
