import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('Real Electron desktop E2E: cross-platform rules, swap, theme persistence, narrow layout & rollback', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-e2e-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw19146-profile-'));
  fs.writeFileSync(path.join(workDir, 'alpha.txt'), 'ALPHA-CONTENT-001', 'utf8');
  fs.writeFileSync(path.join(workDir, 'beta.txt'), 'BETA-CONTENT-002', 'utf8');

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k !== 'ELECTRON_RUN_AS_NODE' && typeof v === 'string') env[k] = v;
  }

  const app = await electron.launch({
    args: [
      '--no-sandbox',
      '--disable-gpu',
      path.resolve(process.cwd(), 'reference/main/main.cjs'),
      `--initial-dir=${workDir}`,
      '--initial-platform=win32',
      `--user-data-dir=${userDataDir}`,
    ],
    env,
    timeout: 20000,
  });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  try {
    const page = await app.firstWindow();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.waitForSelector('[data-testid="dir-input"]');
    await expect(page.getByTestId('dir-input')).toHaveValue(workDir);

    // 1. Desktop width overflow check
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(desktopOverflow).toBe(true);

    // 2. Switch target OS to macOS -> verify dynamic Command symbol shortcuts
    await page.getByTestId('platform-darwin').click();
    await expect(page.getByTestId('kbd-preview')).toContainText('⌘');
    await expect(page.getByTestId('kbd-execute')).toContainText('⌘');
    await expect(page.getByTestId('kbd-undo')).toContainText('⌘');

    // 3. Switch to Windows & enter illegal reserved name CON.txt -> Execute must be disabled
    await page.getByTestId('platform-win32').click();
    await expect(page.getByTestId('kbd-execute')).toContainText('Ctrl');
    await page.getByTestId('explicit-json').fill(JSON.stringify({ 'alpha.txt': 'CON.txt' }));
    await page.getByTestId('btn-preview').click();
    await expect(page.getByTestId('status-alpha.txt')).toHaveText('BLOCKED');
    await expect(page.getByTestId('btn-execute')).toBeDisabled();

    // 4. Configure A <-> B swap -> 2-PHASE SAFE -> execute and verify real disk contents swapped losslessly
    await page.getByTestId('explicit-json').fill(JSON.stringify({ 'alpha.txt': 'beta.txt', 'beta.txt': 'alpha.txt' }));
    await page.getByTestId('btn-preview').click();
    await expect(page.getByTestId('status-alpha.txt')).toHaveText('2-PHASE SAFE');
    await expect(page.getByTestId('status-beta.txt')).toHaveText('2-PHASE SAFE');
    await expect(page.getByTestId('btn-execute')).toBeEnabled();
    await page.getByTestId('btn-execute').click();
    await expect(page.getByTestId('status-toast')).toContainText('Executed batch');

    expect(fs.readFileSync(path.join(workDir, 'alpha.txt'), 'utf8')).toBe('BETA-CONTENT-002');
    expect(fs.readFileSync(path.join(workDir, 'beta.txt'), 'utf8')).toBe('ALPHA-CONTENT-001');

    // 5. Toggle dark theme -> reload -> verify theme persisted
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await page.waitForSelector('[data-testid="dir-input"]');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // 6. Narrow window layout check (640x720) — zero horizontal overflow
    await page.setViewportSize({ width: 640, height: 720 });
    const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(narrowOverflow).toBe(true);

    // 7. Undo last batch -> verify real disk contents restored to original
    await expect(page.getByTestId('btn-undo')).toBeEnabled();
    await page.getByTestId('btn-undo').click();
    await expect(page.getByTestId('status-toast')).toContainText('Rolled back batch');

    expect(fs.readFileSync(path.join(workDir, 'alpha.txt'), 'utf8')).toBe('ALPHA-CONTENT-001');
    expect(fs.readFileSync(path.join(workDir, 'beta.txt'), 'utf8')).toBe('BETA-CONTENT-002');

    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
