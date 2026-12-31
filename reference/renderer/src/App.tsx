import React, { useCallback, useEffect, useState } from 'react';

type Platform = 'win32' | 'darwin' | 'linux';
type CaseMode = 'keep' | 'upper' | 'lower' | 'title';

interface ShortcutSpec {
  accelerator: string;
  key: string;
  modifier: 'ctrlKey' | 'metaKey';
  display: string;
}

interface ShortcutMap {
  platform: Platform;
  modifier: string;
  label: string;
  preview: ShortcutSpec;
  execute: ShortcutSpec;
  undo: ShortcutSpec;
}

interface ValidationError {
  code: string;
  message: string;
}

interface PreviewItem {
  source: string;
  target: string;
  changed: boolean;
  status: 'ready' | 'two_phase' | 'blocked' | 'unchanged';
  twoPhase: boolean;
  errors: ValidationError[];
}

interface PreviewResult {
  dir: string;
  targetPlatform: Platform;
  items: PreviewItem[];
  summary: {
    total: number;
    changed: number;
    blocked: number;
    twoPhase: number;
    unchanged: number;
  };
  hasBlockingConflicts: boolean;
}

interface HistoryEntry {
  batchId: string;
  dir: string;
  targetPlatform: Platform;
  ops: { source: string; target: string; sha256: string }[];
  createdAt: string;
}

interface FixtureEntry {
  name: string;
  path: string;
}

declare global {
  interface Window {
    renameBridge: {
      getPlatform: () => Promise<{
        hostPlatform: string;
        targetPlatform: Platform;
        initialDir: string | null;
        shortcuts: ShortcutMap;
      }>;
      getShortcuts: (platform: Platform) => Promise<ShortcutMap>;
      listFixtures: () => Promise<FixtureEntry[]>;
      scan: (dir: string) => Promise<string[]>;
      preview: (params: Record<string, unknown>) => Promise<PreviewResult>;
      execute: (params: Record<string, unknown>) => Promise<{
        ok: boolean;
        batchId?: string | null;
        error?: string;
        renamed?: { source: string; target: string; sha256: string }[];
        lockWarnings?: { file: string; message: string }[];
      }>;
      rollback: (params: Record<string, unknown>) => Promise<{
        ok: boolean;
        batchId?: string;
        error?: string;
        restored?: { from: string; to: string; sha256: string }[];
        lockWarnings?: { file: string; message: string }[];
      }>;
      getHistory: (dir?: string) => Promise<HistoryEntry[]>;
      pickDir: () => Promise<string | null>;
    };
  }
}

const DEFAULT_SHORTCUTS: ShortcutMap = {
  platform: 'win32',
  modifier: 'Ctrl',
  label: 'Ctrl',
  preview: { accelerator: 'Ctrl+P', key: 'p', modifier: 'ctrlKey', display: 'Ctrl+P' },
  execute: { accelerator: 'Ctrl+Enter', key: 'Enter', modifier: 'ctrlKey', display: 'Ctrl+Enter' },
  undo: { accelerator: 'Ctrl+Z', key: 'z', modifier: 'ctrlKey', display: 'Ctrl+Z' },
};

const PLATFORM_META: Record<Platform, { name: string; hint: string }> = {
  win32: { name: 'Windows', hint: 'Blocks <>:"/\\|?*, CON/NUL/PRN/COM1-9, trailing dot/space, >260 path' },
  darwin: { name: 'macOS', hint: 'Blocks /, :, NUL; checks case-insensitive & Unicode NFC/NFD collisions' },
  linux: { name: 'Linux', hint: 'Case-sensitive; allows CON.txt & Foo/foo; blocks /, NUL & exact dupes' },
};

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('crossrename.theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [dir, setDir] = useState('');
  const [fixtures, setFixtures] = useState<FixtureEntry[]>([]);
  const [platform, setPlatform] = useState<Platform>('win32');
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(DEFAULT_SHORTCUTS);

  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [caseMode, setCaseMode] = useState<CaseMode>('keep');
  const [explicitJson, setExplicitJson] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('crossrename.theme', theme);
    } catch {
      // ignore storage errors in restricted contexts
    }
  }, [theme]);

  const parseExplicitTargets = useCallback((raw: string): { ok: true; value: Record<string, string> } | { ok: false; error: string } => {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: {} };
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Explicit overrides must be a JSON object mapping source -> target.' };
      }
      return { ok: true, value: parsed as Record<string, string> };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }, []);

  const refreshHistory = useCallback(async (targetDir: string) => {
    if (!window.renameBridge?.getHistory || !targetDir) return;
    const list = await window.renameBridge.getHistory(targetDir);
    setHistory(list);
    setLastBatchId(list.length > 0 ? list[list.length - 1].batchId : null);
  }, []);

  const runPreview = useCallback(async (overrideDir?: string, overridePlat?: Platform, overrideExplicit?: string, silent = false) => {
    const activeDir = overrideDir ?? dir;
    const activePlat = overridePlat ?? platform;
    const activeRaw = overrideExplicit ?? explicitJson;
    if (!activeDir) {
      if (!silent) setToast({ kind: 'error', text: 'Select a target directory first.' });
      return;
    }
    const parsed = parseExplicitTargets(activeRaw);
    if (!parsed.ok) {
      setJsonError(parsed.error);
      if (!silent) setToast({ kind: 'error', text: parsed.error });
      return;
    }
    setJsonError(null);
    const res = await window.renameBridge.preview({
      dir: activeDir,
      targetPlatform: activePlat,
      rules: { find, replace, useRegex, prefix, suffix, caseMode },
      explicitTargets: parsed.value,
    });
    setPreview(res);
    if (!silent) {
      setToast({
        kind: res.hasBlockingConflicts ? 'error' : 'info',
        text: res.hasBlockingConflicts
          ? `Blocked: ${res.summary.blocked} conflict(s) detected under ${activePlat} rules.`
          : `Preview ready: ${res.summary.changed} change(s), ${res.summary.twoPhase} two-phase safe.`,
      });
    }
  }, [dir, platform, explicitJson, find, replace, useRegex, prefix, suffix, caseMode, parseExplicitTargets]);

  const runExecute = useCallback(async () => {
    if (!dir) return;
    const parsed = parseExplicitTargets(explicitJson);
    if (!parsed.ok) {
      setJsonError(parsed.error);
      return;
    }
    const res = await window.renameBridge.execute({
      dir,
      targetPlatform: platform,
      rules: { find, replace, useRegex, prefix, suffix, caseMode },
      explicitTargets: parsed.value,
    });
    if (!res.ok) {
      setToast({ kind: 'error', text: `Execution blocked/rolled back: ${res.error}` });
      await runPreview(dir, platform, explicitJson, true);
      return;
    }
    setToast({
      kind: 'success',
      text: res.renamed?.length
        ? `Executed batch ${res.batchId}: ${res.renamed.length} file(s) renamed safely.`
        : 'No files required renaming.',
    });
    setExplicitJson('');
    await refreshHistory(dir);
    await runPreview(dir, platform, '', true);
  }, [dir, platform, explicitJson, find, replace, useRegex, prefix, suffix, caseMode, parseExplicitTargets, refreshHistory, runPreview]);

  const runRollback = useCallback(async () => {
    if (!dir) return;
    const res = await window.renameBridge.rollback({ batchId: lastBatchId || undefined, dir });
    if (!res.ok) {
      setToast({ kind: 'error', text: `Rollback failed: ${res.error}` });
      return;
    }
    setToast({
      kind: 'success',
      text: `Rolled back batch ${res.batchId}: ${res.restored?.length ?? 0} file(s) restored.`,
    });
    await refreshHistory(dir);
    await runPreview(dir, platform, '', true);
  }, [dir, lastBatchId, platform, refreshHistory, runPreview]);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!window.renameBridge) return;
      const [platInfo, fixtureList] = await Promise.all([
        window.renameBridge.getPlatform(),
        window.renameBridge.listFixtures(),
      ]);
      if (!alive) return;
      setPlatform(platInfo.targetPlatform);
      setShortcuts(platInfo.shortcuts);
      setFixtures(fixtureList);
      const startDir = platInfo.initialDir || (fixtureList[0]?.path ?? '');
      if (startDir) {
        setDir(startDir);
        const res = await window.renameBridge.preview({
          dir: startDir,
          targetPlatform: platInfo.targetPlatform,
          rules: {},
          explicitTargets: {},
        });
        if (alive) {
          setPreview(res);
          await refreshHistory(startDir);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshHistory]);

  const handlePlatformChange = async (next: Platform) => {
    setPlatform(next);
    const sc = await window.renameBridge.getShortcuts(next);
    setShortcuts(sc);
    if (dir) {
      await runPreview(dir, next);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const modPressed = shortcuts.preview.modifier === 'metaKey' ? e.metaKey : e.ctrlKey;
      if (!modPressed) return;
      const key = e.key.toLowerCase();
      if (key === 'p') {
        e.preventDefault();
        void runPreview();
      } else if (e.key === 'Enter' && preview && !preview.hasBlockingConflicts && preview.summary.changed > 0) {
        e.preventDefault();
        void runExecute();
      } else if (key === 'z' && history.length > 0 && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        void runRollback();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcuts, preview, history.length, runPreview, runExecute, runRollback]);

  const applySwapPreset = () => {
    const json = JSON.stringify({ 'alpha.txt': 'beta.txt', 'beta.txt': 'alpha.txt' }, null, 2);
    setExplicitJson(json);
    void runPreview(dir, platform, json);
  };

  const applyIllegalPreset = () => {
    const json = JSON.stringify({ 'draft_01.txt': 'CON.txt' }, null, 2);
    setExplicitJson(json);
    void runPreview(dir, 'win32', json);
    if (platform !== 'win32') void handlePlatformChange('win32');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">⇄</div>
          <div>
            <h1>CrossRename Studio</h1>
            <p className="subtitle">Transactional cross-platform batch renamer</p>
          </div>
        </div>
        <div className="topbar-actions">
          <div className="platform-switch" role="group" aria-label="Target OS rules">
            {(['win32', 'darwin', 'linux'] as Platform[]).map((p) => (
              <button
                key={p}
                type="button"
                data-testid={`platform-${p}`}
                className={platform === p ? 'seg active' : 'seg'}
                onClick={() => void handlePlatformChange(p)}
              >
                {PLATFORM_META[p].name}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="theme-toggle"
            className="ghost-btn"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle light or dark theme"
          >
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>
        </div>
      </header>

      <section className="panel dir-bar">
        <label className="field grow">
          <span>Target Directory</span>
          <div className="input-group">
            <input
              data-testid="dir-input"
              value={dir}
              onChange={(e) => setDir(e.target.value)}
              placeholder="Select folder containing files"
            />
            <button
              type="button"
              className="ghost-btn"
              onClick={async () => {
                const picked = await window.renameBridge.pickDir();
                if (picked) {
                  setDir(picked);
                  await refreshHistory(picked);
                  await runPreview(picked);
                }
              }}
            >
              Browse
            </button>
          </div>
        </label>
        <label className="field fixture-select">
          <span>Synthetic Fixture</span>
          <select
            data-testid="fixture-select"
            value={fixtures.find((f) => f.path === dir)?.path ?? ''}
            onChange={(e) => {
              const next = e.target.value;
              if (next) {
                setDir(next);
                setExplicitJson('');
                void refreshHistory(next);
                void runPreview(next, platform, '');
              }
            }}
          >
            <option value="">Custom directory</option>
            {fixtures.map((f) => (
              <option key={f.path} value={f.path}>{f.name}</option>
            ))}
          </select>
        </label>
      </section>

      <div className="policy-banner" data-testid="shortcut-bar">
        <span className="policy-pill">{PLATFORM_META[platform].name} rules</span>
        <span className="policy-hint">{PLATFORM_META[platform].hint}</span>
        <span className="kbd-legend">
          <kbd data-testid="kbd-preview">{shortcuts.preview.display}</kbd> Preview
          <kbd data-testid="kbd-execute">{shortcuts.execute.display}</kbd> Execute
          <kbd data-testid="kbd-undo">{shortcuts.undo.display}</kbd> Undo
        </span>
      </div>

      <section className="panel rules-panel">
        <div className="rules-grid">
          <label className="field">
            <span>Find</span>
            <input data-testid="find-input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Substring or regex" />
          </label>
          <label className="field">
            <span>Replace</span>
            <input data-testid="replace-input" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Replacement" />
          </label>
          <label className="field">
            <span>Prefix</span>
            <input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="pre_" />
          </label>
          <label className="field">
            <span>Suffix</span>
            <input value={suffix} onChange={(e) => setSuffix(e.target.value)} placeholder="_v2" />
          </label>
          <label className="field">
            <span>Stem Case</span>
            <select value={caseMode} onChange={(e) => setCaseMode(e.target.value as CaseMode)}>
              <option value="keep">Keep</option>
              <option value="upper">UPPER</option>
              <option value="lower">lower</option>
              <option value="title">Title</option>
            </select>
          </label>
          <label className="checkbox-field">
            <input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} />
            <span>Regex</span>
          </label>
        </div>

        <label className="field overrides-field">
          <div className="label-row">
            <span>Explicit Overrides (JSON map: source → target)</span>
            <div className="preset-row">
              <button type="button" className="chip-btn" onClick={applySwapPreset}>Preset: A↔B Swap</button>
              <button type="button" className="chip-btn" onClick={applyIllegalPreset}>Preset: Win CON</button>
              <button type="button" className="chip-btn" onClick={() => { setExplicitJson(''); setJsonError(null); }}>Clear</button>
            </div>
          </div>
          <textarea
            data-testid="explicit-json"
            rows={3}
            value={explicitJson}
            onChange={(e) => setExplicitJson(e.target.value)}
            placeholder='{"alpha.txt": "beta.txt", "beta.txt": "alpha.txt"}'
          />
          {jsonError && <span className="inline-err">{jsonError}</span>}
        </label>

        <div className="action-bar">
          <button type="button" data-testid="btn-preview" className="secondary-btn" onClick={() => void runPreview()}>
            Preview ({shortcuts.preview.display})
          </button>
          <button
            type="button"
            data-testid="btn-execute"
            className="primary-btn"
            disabled={!preview || preview.hasBlockingConflicts || preview.summary.changed === 0}
            onClick={() => void runExecute()}
          >
            Execute Batch ({shortcuts.execute.display})
          </button>
          <button
            type="button"
            data-testid="btn-undo"
            className="ghost-btn"
            disabled={history.length === 0}
            onClick={() => void runRollback()}
          >
            Undo Last Batch ({shortcuts.undo.display})
          </button>
        </div>
      </section>

      {toast && (
        <div role="status" data-testid="status-toast" className={`toast ${toast.kind}`}>
          {toast.text}
        </div>
      )}

      <section className="metrics-strip">
        <div className="metric"><span>Total</span><strong>{preview?.summary.total ?? 0}</strong></div>
        <div className="metric"><span>Changed</span><strong>{preview?.summary.changed ?? 0}</strong></div>
        <div className="metric"><span>2-Phase Safe</span><strong className="accent">{preview?.summary.twoPhase ?? 0}</strong></div>
        <div className="metric"><span>Blocked</span><strong className={preview?.summary.blocked ? 'danger' : ''}>{preview?.summary.blocked ?? 0}</strong></div>
      </section>

      <section className="panel table-panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Original</th>
                <th>Proposed</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {(preview?.items ?? []).length === 0 ? (
                <tr><td colSpan={4} className="empty-cell">No files loaded. Choose a directory and run Preview.</td></tr>
              ) : (
                preview!.items.map((item) => (
                  <tr key={item.source} className={item.status === 'blocked' ? 'row-blocked' : ''}>
                    <td className="mono">{item.source}</td>
                    <td className="mono">{item.target}</td>
                    <td>
                      <span className={`badge ${item.status}`} data-testid={`status-${item.source}`}>
                        {item.status === 'two_phase' ? '2-PHASE SAFE' : item.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="details-cell">
                      {item.errors.length > 0
                        ? item.errors.map((e) => `${e.code}: ${e.message}`).join(' | ')
                        : item.twoPhase
                        ? 'Staged via temp sibling name to prevent overwrite'
                        : item.changed
                        ? 'Direct safe rename'
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {history.length > 0 && (
        <section className="panel history-panel">
          <h2>Rollback Journal ({history.length})</h2>
          <ul>
            {history.slice().reverse().map((entry) => (
              <li key={entry.batchId}>
                <span className="mono">{entry.batchId}</span> · {entry.ops.length} op(s) · {entry.targetPlatform}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
