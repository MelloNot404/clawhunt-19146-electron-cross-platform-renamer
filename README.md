# CrossRename Studio — Electron Cross-Platform Batch Renamer (`#19146`)

Production-grade benchmark package for **ClawHunt Order `#19146`** (`B5 跨端适配·Electron 桌面端·困难`).

## Repository Layout
```text
TASK.md                       # Benchmark specification & public black-box contract
LICENSE                       # MIT license
SOURCES_AND_LICENSE.md        # Originality, AI training/eval grant, dependency summary
sbom_licenses.json            # Machine-readable dependency & license SBOM
VERIFICATION_REPORT.md        # Environment, commands, calibration & Electron E2E report
SHA256SUMS.txt                # SHA-256 manifest of all deliverable files
logs/rerun.log                # Verbatim output of deterministic check
fixtures/rename_cases/        # 5 deterministic synthetic test directories
workspace/                    # Starter Electron + React + TS app (6 realistic bugs) + smoke test
reference/                    # Fixed Electron + React 18 + TS app + SOLUTION_NOTES.md
alt_solution/                 # Clean-room equivalent engine (UUID staging dir)
mutants/                      # 4 surgical mutants + mutants/README.md
verifier/
  cross_platform_rename.test.ts   # 11 black-box Vitest tests (OS rules, NFC/NFD, swaps, rollback)
  rename_ui.spec.ts               # Playwright CLI spec for real Electron E2E
  run_e2e.mjs                     # Standalone real Electron 35.2.0 E2E runner (CSP-safe)
  run_calibration.mjs             # 7-target calibration runner
  calibration_results.json        # Recorded 7-target calibration matrix
scripts/
  seed_fixtures.mjs               # Deterministic fixture generator
  verify_repro.mjs                # Clean double-run SHA-256 parity check
  generate_sbom.mjs               # SBOM generator from package-lock.json
  audit_package.mjs               # Zero-secret / zero-abspath scanner & SHA256SUMS tool
  run_deterministic_check.mjs     # Single-command full verification runner
```

## Quick Start & Verification
Requires Node.js >= 20 (`v24.15.0` verified).

```bash
npm ci
npm run typecheck
npm run build
node scripts/run_deterministic_check.mjs
```

Individual suites:
```bash
node workspace/tests/smoke/smoke.test.mjs
npx vitest run verifier/cross_platform_rename.test.ts
node verifier/run_calibration.mjs
node verifier/run_e2e.mjs
npx playwright test verifier/rename_ui.spec.ts
node scripts/verify_repro.mjs
node scripts/audit_package.mjs
```

Launch the fixed desktop app interactively:
```bash
npm run start:reference
```

> Headless Linux environments: prefix GUI launch / Playwright E2E with `xvfb-run -a`.

## Verification Summary
- **Workspace smoke test**: `PASS`
- **Reference Vitest suite**: `11 passed, 0 failed`
- **7-target calibration (`CALIBRATION_ALL_OK: true`)**:
  - `workspace`: 1 passed, 10 failed (`expected=false`)
  - `mutant_direct_rename`: 7 passed, 4 failed (`expected=false`)
  - `mutant_ui_only_validation`: 6 passed, 5 failed (`expected=false`)
  - `mutant_no_unicode_nfc`: 10 passed, 1 failed (`expected=false` — exact NFC/NFD test)
  - `mutant_no_rollback`: 7 passed, 4 failed (`expected=false`)
  - `reference`: 11 passed, 0 failed (`expected=true`)
  - `alt_solution`: 11 passed, 0 failed (`expected=true`)
- **Real Electron E2E (`verifier/rename_ui.spec.ts`)**: launches actual Electron 35.2.0 window, verifies `darwin` `⌘` shortcuts, `win32` `CON.txt` blocking, lossless disk `alpha <-> beta` swap, dark theme persistence across reload, narrow `640×720` zero overflow, lossless undo rollback, `console_errors=0`, `page_errors=0`.
