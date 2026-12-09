import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, Row } from '../components/common';
import { search, type SearchHit } from '../../core/search';
import { registeredTables } from '../../core/repo/entityStore';
import { openDocumentNext } from './documents/DocumentsScreen';
import { openTaskNext } from './Tasks';
import { openItemNext } from './inventory/InventoryScreen';

export function SearchSheet({ onClose }: { onClose: () => void }) {
  const { app, push } = useApp();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const labels = Object.fromEntries(registeredTables().map(([t, s]) => [t, s.label]));
  const modules = Object.fromEntries(registeredTables().map(([t, s]) => [t, s.module]));

  useEffect(() => {
    const active = new Set(app.registry.enabledIds());
    active.add('core');
    const t = setTimeout(() => search(app.db, q, active).then(setHits, () => setHits([])), 150);
    return () => clearTimeout(t);
  }, [q, app]);

  return (
    <Sheet label="Suche" onClose={onClose}>
      <input className="input" autoFocus placeholder="In allen Modulen suchen" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Suchbegriff" />
      <div className="group" style={{ marginTop: 12 }}>
        {q && hits.length === 0 && <div className="row muted">Keine Treffer.</div>}
        {hits.map((h) => (
          <Row key={h.entity_type + h.entity_id} title={h.title} sub={`${labels[h.entity_type] ?? h.entity_type} · ${h.snippet}`}
            onClick={() => { onClose(); if (h.entity_type === 'document') openDocumentNext(h.entity_id); if (h.entity_type === 'task') openTaskNext(h.entity_id); if (h.entity_type === 'item') openItemNext(h.entity_id); const m = h.entity_type === 'task' ? 'org.tasks' : h.entity_type === 'item' ? 'home.inventory' : h.entity_type === 'document' ? 'core.documents' : modules[h.entity_type]; if (m && m !== 'core') push({ kind: 'module', id: m }); }} />
        ))}
      </div>
    </Sheet>
  );
}
