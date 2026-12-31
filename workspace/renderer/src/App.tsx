import React, { useEffect, useState } from 'react';

interface PreviewItem {
  source: string;
  target: string;
  changed: boolean;
  status: string;
}

interface WorkspaceBridge {
  listFixtures: () => Promise<{ name: string; path: string }[]>;
  preview: (p: Record<string, unknown>) => Promise<{ items: PreviewItem[] }>;
  execute: (p: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  rollback: (p: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
}

const getBridge = () => (window as unknown as { renameBridge?: WorkspaceBridge }).renameBridge;

export default function App() {
  const [dir, setDir] = useState('');
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [status, setStatus] = useState('Starter workspace (Ctrl-only shortcuts, fixed width).');

  useEffect(() => {
    getBridge()?.listFixtures().then((list) => {
      if (list[0]) setDir(list[0].path);
    });
  }, []);

  const runPreview = async () => {
    const res = await getBridge()!.preview({ dir, rules: { find, replace } });
    setItems(res.items);
    setStatus(`Previewed ${res.items.length} file(s).`);
  };

  const runExecute = async () => {
    const res = await getBridge()!.execute({ dir, rules: { find, replace } });
    setStatus(res.ok ? 'Renamed sequentially (no 2-phase staging).' : `Error: ${res.error}`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        runPreview();
      }
      if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        runExecute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="starter-shell">
      <h1>CrossRename Starter (workspace)</h1>
      <div className="row">
        <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="Directory path" />
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" />
        <input value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Replace" />
        <button onClick={runPreview}>Preview (Ctrl+P)</button>
        <button onClick={runExecute}>Execute (Ctrl+Enter)</button>
      </div>
      <p>{status}</p>
      <table>
        <thead>
          <tr><th>Original</th><th>Proposed</th><th>Status</th></tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.source}><td>{it.source}</td><td>{it.target}</td><td>{it.status}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
