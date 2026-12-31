# Surgical Mutants — Order #19146 Calibration

Each mutant injects exactly one realistic cross-platform defect into the otherwise valid rename engine so the independent black-box verifier proves it catches every failure mode specifically:

| Mutant | Injected Defect | Target Test Failure |
|---|---|---|
| `mutant_direct_rename` | Direct sequential `fs.renameSync` without 2-phase temp staging | Cyclic swaps (`alpha <-> beta`, 3-way cycle) overwrite/lose file contents |
| `mutant_ui_only_validation` | Skips validation inside `executeBatch` | Direct IPC call with `CON.txt` / path traversal is not rejected |
| `mutant_no_unicode_nfc` | Drops `.normalize('NFC')` in `darwin` collision key | `caf\u00e9.txt` vs `cafe\u0301.txt` NFC/NFD collision passes unblocked |
| `mutant_no_rollback` | Omits rollback on mid-batch error & disables `rollbackBatch` | Fault recovery leaves half-renamed dir & manual undo fails |
