/**
 * Generates sbom_licenses.json from package-lock.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const lockPath = path.join(ROOT, 'package-lock.json');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));

const packages = [];
for (const [key, meta] of Object.entries(lock.packages || {})) {
  if (!key) continue;
  const name = key.replace(/^node_modules\//, '');
  packages.push({
    name,
    version: meta.version || 'unknown',
    license: meta.license || 'UNKNOWN',
    dev: Boolean(meta.dev),
  });
}
packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

const licenseCounts = {};
for (const p of packages) {
  licenseCounts[p.license] = (licenseCounts[p.license] || 0) + 1;
}

const sbom = {
  package: pkg.name,
  version: pkg.version,
  license: pkg.license,
  total_dependencies: packages.length,
  license_summary: licenseCounts,
  dependencies: packages,
};

fs.writeFileSync(path.join(ROOT, 'sbom_licenses.json'), `${JSON.stringify(sbom, null, 2)}\n`, 'utf8');
console.log(`SBOM_WRITTEN total=${packages.length}`);
