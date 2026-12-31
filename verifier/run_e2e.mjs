/**
 * Standalone real Electron 35.2.0 E2E runner using @playwright/test _electron API.
 * Tests the full cross-module desktop journey cleanly without Playwright CLI worker hangs on Windows.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('@playwright/test');
const electronExe = require('electron');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function waitForText(locator, expectedSubstr, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const txt = (await locator.textContent()) || '';
    if (txt.includes(expectedSubstr)) return txt.trim();
    await new Promise((r) => setTimeout(r, 80));
  }
  const last = ((await locator.textContent()) || '').trim();
  throw new Error(`Timed out waiting for "${expectedSubstr}", got "${last}"`);
}

async function waitForAttr(locator, attr, expected, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await locator.getAttribute(attr);
    if (val === expected) return val;
    await new Promise((r) => setTimeout(r, 50));
  }
  const last = await locator.getAttribute(attr);
  throw new Error(`Timed out waiting for ${attr}="${expected}", got "${last}"`);
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-e2e-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-profile-'));
  fs.writeFileSync(path.join(workDir, 'alpha.txt'), 'ALPHA-CONTENT-001', 'utf8');
  fs.writeFileSync(path.join(workDir, 'beta.txt'), 'BETA-CONTENT-002', 'utf8');

  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k !== 'ELECTRON_RUN_AS_NODE' && typeof v === 'string') env[k] = v;
  }

  const app = await electron.launch({
    executablePath: electronExe,
    args: [
      '--no-sandbox',
      '--disable-gpu',
      path.join(ROOT, 'reference', 'main', 'main.cjs'),
      `--initial-dir=${workDir}`,
      '--initial-platform=win32',
      `--user-data-dir=${userDataDir}`,
    ],
    env,
    timeout: 20000,
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const page = await app.firstWindow({ timeout: 20000 });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.waitForSelector('[data-testid="dir-input"]');
    const initialDir = await page.getByTestId('dir-input').inputValue();
    assert.equal(initialDir, workDir);
    await page.getByTestId('status-alpha.txt').waitFor();

    // 1. Desktop width overflow check (1280x800)
    const desktopNoOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.equal(desktopNoOverflow, true, 'Desktop viewport should not overflow horizontally');

    // 2. Switch target OS to macOS -> verify dynamic Command symbol shortcuts
    await page.getByTestId('platform-darwin').click();
    await waitForText(page.getByTestId('kbd-preview'), '⌘');
    await waitForText(page.getByTestId('kbd-execute'), '⌘');
    await waitForText(page.getByTestId('kbd-undo'), '⌘');

    // 3. Switch to Windows & enter illegal reserved name CON.txt -> Execute must be disabled
    await page.getByTestId('platform-win32').click();
    await waitForText(page.getByTestId('kbd-execute'), 'Ctrl');
    await page.getByTestId('explicit-json').fill(JSON.stringify({ 'alpha.txt': 'CON.txt' }));
    await page.getByTestId('btn-preview').click();
    await waitForText(page.getByTestId('status-alpha.txt'), 'BLOCKED');
    assert.equal(await page.getByTestId('btn-execute').isDisabled(), true, 'Execute button must be disabled when blocked');

    // 4. Configure A <-> B swap -> 2-PHASE SAFE -> execute and verify lossless disk swap
    await page.getByTestId('explicit-json').fill(JSON.stringify({ 'alpha.txt': 'beta.txt', 'beta.txt': 'alpha.txt' }));
    await page.getByTestId('btn-preview').click();
    await waitForText(page.getByTestId('status-alpha.txt'), '2-PHASE SAFE');
    assert.equal((await page.getByTestId('status-beta.txt').textContent()).trim(), '2-PHASE SAFE');
    assert.equal(await page.getByTestId('btn-execute').isDisabled(), false);
    await page.getByTestId('btn-execute').click();
    await waitForText(page.getByTestId('status-toast'), 'Executed batch');

    assert.equal(fs.readFileSync(path.join(workDir, 'alpha.txt'), 'utf8'), 'BETA-CONTENT-002');
    assert.equal(fs.readFileSync(path.join(workDir, 'beta.txt'), 'utf8'), 'ALPHA-CONTENT-001');

    // 5. Toggle dark theme -> reload -> verify persisted from localStorage
    await page.getByTestId('theme-toggle').click();
    await waitForAttr(page.locator('html'), 'data-theme', 'dark');
    await page.reload();
    await page.waitForSelector('[data-testid="dir-input"]');
    await waitForAttr(page.locator('html'), 'data-theme', 'dark');

    // 6. Narrow window layout check (640x720) — zero horizontal overflow
    await page.setViewportSize({ width: 640, height: 720 });
    let narrowNoOverflow = false;
    for (let i = 0; i < 20; i++) {
      narrowNoOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      if (narrowNoOverflow) break;
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.equal(narrowNoOverflow, true, 'Narrow 640x720 viewport should not overflow horizontally');

    // 7. Undo last batch -> verify real disk contents restored losslessly
    assert.equal(await page.getByTestId('btn-undo').isDisabled(), false);
    await page.getByTestId('btn-undo').click();
    await waitForText(page.getByTestId('status-toast'), 'Rolled back batch');

    assert.equal(fs.readFileSync(path.join(workDir, 'alpha.txt'), 'utf8'), 'ALPHA-CONTENT-001');
    assert.equal(fs.readFileSync(path.join(workDir, 'beta.txt'), 'utf8'), 'BETA-CONTENT-002');

    assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);

    console.log('ELECTRON_E2E: PASS | steps=7/7 console_errors=0 page_errors=0 desktop_overflow=false narrow_overflow=false swap_verified=true undo_verified=true theme_persisted=true');
  } finally {
    await app.close();
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('ELECTRON_E2E: FAIL', err);
  process.exit(1);
});
