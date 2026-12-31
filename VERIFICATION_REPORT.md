# Verification Report — Order #19146

## Environment
- Node.js: `v24.15.0`
- Electron: `35.2.0`
- React: `18.3.1` | Vite: `6.3.2` | TypeScript: `5.8.3`
- Vitest: `3.1.2` | Playwright: `1.52.0`
- Zero external APIs, zero network calls after `npm ci`, zero production data or credentials.

## Deterministic Verification Results
Command: `node scripts/run_deterministic_check.mjs` (verbatim output saved in `logs/rerun.log`).

1. **TypeScript check** (`npm run typecheck`): exit `0`, zero errors.
2. **Production builds** (`npm run build`): both `workspace/renderer/dist` and `reference/renderer/dist` built cleanly.
3. **Baseline smoke test** (`workspace/tests/smoke/smoke.test.mjs`): `WORKSPACE_SMOKE: PASS`.
4. **Fixture reproducibility** (`scripts/verify_repro.mjs`): two clean temp runs produced identical SHA-256 tree digest (`identical=true`).
5. **Independent black-box Vitest suite** (`verifier/cross_platform_rename.test.ts` on `reference/`): `11 passed, 0 failed` (`exit_code=0`).
6. **7-target calibration** (`verifier/run_calibration.mjs` -> `verifier/calibration_results.json`): `CALIBRATION_ALL_OK: true`
   - `workspace`: `exit_code=1`, 1 passed, 10 failed (`expected=false`)
   - `mutant_direct_rename`: `exit_code=1`, 7 passed, 4 failed (`expected=false`)
   - `mutant_ui_only_validation`: `exit_code=1`, 6 passed, 5 failed (`expected=false`)
   - `mutant_no_unicode_nfc`: `exit_code=1`, 10 passed, 1 failed (`expected=false` — exact NFC/NFD collision test)
   - `mutant_no_rollback`: `exit_code=1`, 7 passed, 4 failed (`expected=false`)
   - `reference`: `exit_code=0`, 11 passed, 0 failed (`expected=true`)
   - `alt_solution`: `exit_code=0`, 11 passed, 0 failed (`expected=true`)
7. **Real Electron 35.2.0 Desktop E2E** (`verifier/run_e2e.mjs`):
   - `ELECTRON_E2E: PASS | steps=7/7 console_errors=0 page_errors=0 desktop_overflow=false narrow_overflow=false swap_verified=true undo_verified=true theme_persisted=true`
   - Full journey: `1280×800` desktop overflow check -> `darwin` `⌘` shortcut legend -> `win32` `CON.txt` blocked & Execute disabled -> `alpha.txt <-> beta.txt` `2-PHASE SAFE` swap & disk content verification -> dark theme persisted across reload -> `640×720` narrow window zero overflow -> lossless undo rollback & disk content verification.
8. **Security & integrity audit** (`scripts/audit_package.mjs`): `secrets=0`, `abspaths=0`, `sums_verified=true` against `SHA256SUMS.txt`.

## UX Defect Caught & Fixed During E2E
Running the real Electron E2E revealed that `runExecute()` and `runRollback()` called `runPreview()` afterward without a `silent` flag, immediately overwriting the green `Executed batch ...` / `Rolled back batch ...` toast with `Preview ready: 0 change(s)`. Fixed in `reference/renderer/src/App.tsx` by adding `silent = false` to `runPreview()` and passing `silent = true` on post-action refreshes.
