import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, Row } from '../components/common';
import { search, type SearchHit } from '../../core/search';
import { openEntity } from '../openEntity';
import { registeredTables } from '../../core/repo/entityStore';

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
            onClick={() => { onClose(); const m = modules[h.entity_type]; if (['document', 'task', 'item'].includes(h.entity_type) || (m && m !== 'core')) openEntity(push, h.entity_type, h.entity_id, m ?? 'core'); }} />
        ))}
      </div>
    </Sheet>
  );
}
