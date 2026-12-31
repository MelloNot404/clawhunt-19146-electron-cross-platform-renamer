# Reference Solution Notes — Order #19146

All 6 cross-platform defects from `workspace/` are cleanly fixed in `reference/`:

1. **PathAdapter & Traversal Containment (`reference/main/pathAdapter.mjs`, `reference/main/renameEngine.mjs`)**:
   - Eliminates hardcoded `'/'` concatenation in favor of `node:path` (`path.win32` / `path.posix` for validation, `path.resolve` + `path.relative` containment for disk operations).
   - Blocks `..`, embedded separators, and NUL bytes inside target names.
2. **OS-Specific Validation (`win32`, `darwin`, `linux`)**:
   - `win32`: rejects `<>:"/\|?*`, control chars `0x00–0x1f`, reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1–9`, `LPT1–9` with or without extension), trailing space/dot, segment >255 chars, full path >260 chars.
   - `darwin`: rejects `/`, `:`, `\`, `\0`, >255 UTF-8 bytes; checks case-insensitive + **Unicode NFC/NFD** collisions.
   - `linux`: rejects `/`, `\0`, >255 UTF-8 bytes; keeps case-sensitive names distinct (`Foo.txt` vs `foo.txt`) and allows `CON.txt`.
3. **Two-Phase Temp Staging (`performTwoPhaseMoves`)**:
   - Stages every changed source file to a unique sibling temp name `.clawrename_tmp_<batchId>_<idx>_<safe>` before moving to final target paths.
   - Guarantees lossless **case-only** renames (`report.txt -> REPORT.txt`), **2-way swaps** (`alpha.txt <-> beta.txt`), and **3-way cycles** (`alpha -> beta -> gamma -> alpha`).
4. **Main-Process Validation Gate**:
   - `executeBatch` always re-runs `previewBatch` inside the Main process and refuses execution with zero disk changes if `hasBlockingConflicts` is `true`, closing any UI-only validation bypass.
5. **Atomic Mid-Batch Fault Recovery & Reversible Undo Journal**:
   - If any move fails mid-batch, all committed Phase-2 and staged Phase-1 files are rolled back cleanly to their original names.
   - External lock failures (`EBUSY`/`EPERM` or test-injected `simulateLockOnRollback`) are collected into `lockWarnings` while all unlocked files are still restored.
   - `rollbackBatch` applies the same two-phase temp staging in reverse so swapping/case-changing batches undo losslessly.
6. **Cross-Platform Shortcuts & Responsive Desktop UI (`reference/renderer/src/App.tsx`, `styles.css`)**:
   - `getShortcuts(platform)` dynamically maps `Meta` (`⌘`) on `darwin` and `Ctrl` on `win32`/`linux`.
   - Light/dark theme persists in `localStorage`; CSS grid/flex adapts cleanly down to `640×720` with zero horizontal overflow (`scrollWidth <= innerWidth`).
   - Hardened Electron window: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, inline SVG icon.
