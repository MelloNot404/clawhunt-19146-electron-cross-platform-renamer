# Task Specification — Cross-Platform Electron Batch File Renamer (`#19146`)

## Objective
Adapt the starter Electron + React + TypeScript batch file renamer in `workspace/` so it safely previews, validates, executes, and rolls back batch rename plans across **Windows (`win32`)**, **macOS (`darwin`)**, and **Linux (`linux`)** semantics, while maintaining a responsive, keyboard-accessible desktop UI.

## Starter Defects in `workspace/`
1. **Hardcoded `/` path concatenation & missing traversal protection**: Fails to use `node:path` safely and does not reject `../` or embedded path separators.
2. **Missing OS-specific filename validation**:
   - `win32`: Must reject `<>:"/\|?*`, control chars (`0x00–0x1f`), reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1–9`, `LPT1–9`, with or without extension, case-insensitive), trailing space or dot, segment length > 255, and full path > 260 characters.
   - `darwin`: Must reject `/`, `:`, `\`, `\0`, UTF-8 byte length > 255, and detect case-insensitive collisions.
   - `linux`: Must reject `/`, `\0`, UTF-8 byte length > 255, allow case-distinct names (`Foo.txt` + `foo.txt`) and `CON.txt`, and block exact duplicates.
3. **Unsafe direct sequential `fs.renameSync`**: Overwrites target files during swaps (`alpha.txt <-> beta.txt`) and 3-way cycles (`a -> b -> c -> a`), and breaks case-only renames (`report.txt -> REPORT.txt`) on case-insensitive filesystems.
4. **Missing Unicode NFC/NFD normalization on `darwin`**: Fails to detect collisions between `caf\u00e9.txt` (NFC) and `cafe\u0301.txt` (NFD).
5. **No Main-process enforcement or rollback**: Must reject invalid plans inside `executeBatch` (not UI-only), atomically roll back on mid-batch failure (reporting `lockWarnings` if a file cannot be restored), and support reversible `rollbackBatch`.
6. **Hardcoded `Ctrl` shortcuts & fixed-width layout**: Must map `Meta` (`⌘`) on `darwin` and `Ctrl` on `win32`/`linux`, and adapt cleanly from `1280×800` desktop down to `640×720` narrow windows with zero horizontal overflow (`scrollWidth <= innerWidth`).

## Public Black-Box Contract
Any valid engine implementation (tested via `TARGET_ENGINE=<path> npx vitest run verifier/cross_platform_rename.test.ts`) exports:
- `getShortcuts(platform)` → `{ platform, modifier, label, preview, execute, undo }`
- `previewBatch({ dir, rules, explicitTargets, targetPlatform })` → `{ dir, targetPlatform, items, summary, hasBlockingConflicts }`
- `executeBatch({ dir, rules, explicitTargets, targetPlatform, injectFaultAtIndex?, simulateLockOnRollback? })` → `{ ok, batchId, renamed, rolledBack, lockWarnings }`
- `rollbackBatch({ batchId, dir, simulateLockOnRollback? })` → `{ ok, batchId, restored, lockWarnings }`

No internal helper names, staging directory naming schemes, or React CSS structures are mandated; any correct implementation passing the black-box contract is accepted.
