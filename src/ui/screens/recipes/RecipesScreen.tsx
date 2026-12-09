import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney } from '../../../core/money';
import { fmtQty } from '../../../core/quantity';
import { UNITS } from '../../../modules/pantry/pantry';
import { MEAL_LABEL, RECIPE_CATEGORIES, type Ingredient, type Meal, type PlanEntry, type Recipe } from '../../../modules/recipes/recipes';

type View = 'rezepte' | 'woche' | 'reste';
const addDays = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)).toISOString().slice(0, 10);
const monday = (d: string) => { const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); return addDays(d, -((wd + 6) % 7)); };
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const STATUS_BADGE = { vorhanden: ['ok', 'da'], teilweise: ['warn', 'teilweise'], fehlt: ['crit', 'fehlt'], unbekannt: ['', ''] } as const;

/** Kochbuch & Essensplanung (Modul 18). */
export function RecipesScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('rezepte');
  return (
    <>
      <TopBar title="Kochbuch" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['rezepte', 'Rezepte'], ['woche', 'Wochenplan'], ['reste', 'Resteverwertung']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'rezepte' ? <RecipeList /> : view === 'woche' ? <Week /> : <Leftovers />}
    </>
  );
}

// ---------------- Rezepte ----------------
function RecipeList() {
  const { app, tick } = useApp();
  const [text, setText] = useState('');
  const [fav, setFav] = useState(false);
  const list = useAsync(() => app.recipes.list({ text, favorites: fav }), [tick, text, fav]);
  const [open, setOpen] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  return (
    <>
      <div className="field"><label htmlFor="rsuche">Suchen</label><input id="rsuche" className="input" type="search" placeholder="Titel, Zutat, Stichwort" value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="row" style={{ gap: 8 }}><button type="button" className={`chip ${fav ? 'on' : ''}`} aria-pressed={fav} onClick={() => setFav(!fav)}>Nur Favoriten</button></div>
      <Section>
        {(list.data ?? []).map((r) => (
          <Row key={r.id} icon="list" title={`${r.favorite ? '★ ' : ''}${r.title}`} sub={[r.category, `${r.servings} Portionen`, r.minutes ? `${r.minutes} Min.` : null].filter(Boolean).join(' · ')} onClick={() => setOpen(r.id)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">{text || fav ? 'Nichts gefunden' : 'Noch keine Rezepte'}</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Rezept anlegen</button>
      {create && <RecipeSheet onClose={() => setCreate(false)} onSaved={setOpen} />}
      {open && <RecipeView id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function RecipeView({ id, onClose, servingsDefault, planId }: { id: string; onClose: () => void; servingsDefault?: number; planId?: string }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const r = useAsync(() => app.recipes.recipe(id), [tick, id]);
  const [servings, setServings] = useState<number | null>(servingsDefault ?? null);
  const n = servings ?? r.data?.servings ?? 2;
  const needs = useAsync(() => app.recipes.needs(id, n), [tick, id, n]);
  const cost = useAsync(() => (app.registry.isEnabled('household.pantry') ? app.recipes.cost(id, n) : Promise.resolve(null)), [tick, id, n]);
  const [edit, setEdit] = useState(false);
  const [plan, setPlan] = useState(false);
  if (!r.data) return null;
  const rec = r.data;
  const pantryOn = app.registry.isEnabled('household.pantry');
  const missing = (needs.data ?? []).filter((g) => !g.optional && g.status !== 'vorhanden').length;
  return (
    <Sheet label={rec.title} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{rec.favorite ? '★ ' : ''}{rec.title}</h2>
      <p className="small muted">{[rec.category, rec.minutes ? `${rec.minutes} Minuten` : null, rec.source].filter(Boolean).join(' · ')}</p>
      <div className="row" style={{ gap: 8, alignItems: 'center' }} role="group" aria-label="Portionen">
        <button type="button" className="iconbtn" aria-label="Weniger Portionen" disabled={n <= 1} onClick={() => setServings(n - 1)}>−</button>
        <strong data-testid="portionen">{n} {n === 1 ? 'Portion' : 'Portionen'}</strong>
        <button type="button" className="iconbtn" aria-label="Mehr Portionen" disabled={n >= 100} onClick={() => setServings(n + 1)}>+</button>
      </div>
      <Section title="Zutaten">
        {(needs.data ?? []).map((g) => {
          const [cls, label] = STATUS_BADGE[g.status];
          return (
            <Row key={g.ingredientId} title={`${g.quantity ? `${fmtQty(g.quantity)}${g.unit ? ` ${g.unit}` : ''} ` : ''}${g.name}${g.optional ? ' (optional)' : ''}`}
              sub={g.status === 'teilweise' ? `da: ${fmtQty(g.have!)} ${g.unit ?? ''}, fehlt ${fmtQty(g.missing!)}` : undefined}
              right={pantryOn && label ? <span className={`badge ${cls}`}>{label}</span> : undefined} chevron={false} />
          );
        })}
      </Section>
      {cost.data && (
        <p className="small" data-testid="kosten">Kosten etwa {formatMoney(cost.data.total)} ({formatMoney(cost.data.perServing)} pro Portion){cost.data.withoutPrice.length ? `; ohne Preis: ${cost.data.withoutPrice.join(', ')}` : ''}</p>
      )}
      {rec.instructions && <Section title="Zubereitung"><p style={{ whiteSpace: 'pre-wrap', margin: 0, padding: '8px 16px' }}>{rec.instructions}</p></Section>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {app.registry.isEnabled('household.shopping') && missing > 0 && <button type="button" className="chip" onClick={async () => { const k = await app.recipes.toShopping(id, n); refresh(); toast(`${k} auf die Einkaufsliste`); }}>Fehlendes auf die Einkaufsliste</button>}
        <button type="button" className="chip" onClick={async () => {
          const short = await app.recipes.cook(id, { servings: n, date: today, planId });
          refresh();
          toast(pantryOn ? (short.length ? `Gekocht; nicht im Vorrat: ${short.map((s) => s.name).join(', ')}` : 'Gekocht, Zutaten aus dem Vorrat abgebucht') : 'Als gekocht markiert');
          if (planId) onClose();
        }}>Gekocht</button>
        {!planId && <button type="button" className="chip" onClick={() => setPlan(true)}>In den Wochenplan</button>}
        <button type="button" className="chip" onClick={async () => { await app.recipes.setFavorite(id, !rec.favorite); refresh(); }}>{rec.favorite ? 'Kein Favorit' : 'Favorit'}</button>
        <button type="button" className="chip" onClick={() => setEdit(true)}>Bearbeiten</button>
        <button type="button" className="chip" onClick={async () => { await app.recipes.delete(id); refresh(); toast('Rezept gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
      {edit && <RecipeSheet r={rec} onClose={() => setEdit(false)} />}
      {plan && <PlanSheet recipeId={id} servings={n} onClose={() => setPlan(false)} />}
    </Sheet>
  );
}

interface IngRow { name: string; quantity: string; unit: string; optional: boolean }
const emptyRow = (): IngRow => ({ name: '', quantity: '', unit: '', optional: false });

function RecipeSheet({ r, onClose, onSaved }: { r?: Recipe; onClose: () => void; onSaved?: (id: string) => void }) {
  const { app, tick, refresh, toast } = useApp();
  const existing = useAsync(() => (r ? app.recipes.ingredients(r.id) : Promise.resolve([] as Ingredient[])), [tick, r?.id]);
  const [title, setTitle] = useState(r?.title ?? '');
  const [servings, setServings] = useState(String(r?.servings ?? 2));
  const [minutes, setMinutes] = useState(r?.minutes != null ? String(r.minutes) : '');
  const [category, setCategory] = useState(r?.category ?? '');
  const [tags, setTags] = useState(r?.tags ?? '');
  const [instructions, setInstructions] = useState(r?.instructions ?? '');
  const [source, setSource] = useState(r?.source ?? '');
  const [rows, setRows] = useState<IngRow[] | null>(r ? null : [emptyRow(), emptyRow(), emptyRow()]);
  const [err, setErr] = useState('');
  const ing = rows ?? (existing.data ? [...existing.data.map((g) => ({ name: g.name, quantity: g.quantity ? fmtQty(g.quantity) : '', unit: g.unit ?? '', optional: !!g.optional })), emptyRow()] : null);
  const setRow = (i: number, patch: Partial<IngRow>) => { const next = [...(ing ?? [])]; next[i] = { ...next[i]!, ...patch }; if (i === next.length - 1 && patch.name) next.push(emptyRow()); setRows(next); };
  async function save() {
    try {
      if (!/^\d+$/.test(servings.trim())) throw new Error('Portionen bitte als ganze Zahl');
      if (minutes.trim() && !/^\d+$/.test(minutes.trim())) throw new Error('Zeit bitte in ganzen Minuten');
      const i = { title, servings: Number(servings), minutes: minutes.trim() ? Number(minutes) : null, category: category || null, tags, instructions, source, ingredients: (ing ?? []).filter((g) => g.name.trim()).map((g) => ({ name: g.name, quantity: g.quantity, unit: g.unit || null, optional: g.optional })) };
      if (r) await app.recipes.update(r.id, i, r.version); else onSaved?.(await app.recipes.create(i));
      refresh(); toast('Rezept gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={r ? 'Rezept bearbeiten' : 'Rezept anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="rt">Titel</label><input id="rt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rp">Portionen</label><input id="rp" className="input" inputMode="numeric" value={servings} onChange={(e) => setServings(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rm">Minuten</label><input id="rm" className="input" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="rc">Kategorie</label><select id="rc" className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">keine</option>{RECIPE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small muted" style={{ marginBottom: 6 }}>Zutaten (gleicher Name und Einheit wie in den Vorräten verknüpft sie)</legend>
          {(ing ?? []).map((g, i) => (
            <div key={i} className="row" style={{ gap: 6, alignItems: 'center' }}>
              <input className="input" style={{ flex: 1.2 }} inputMode="decimal" aria-label={`Menge Zutat ${i + 1}`} placeholder="Menge" value={g.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} />
              <select className="input" style={{ flex: 1.2 }} aria-label={`Einheit Zutat ${i + 1}`} value={g.unit} onChange={(e) => setRow(i, { unit: e.target.value })}>
                <option value="">–</option>{[...new Set([...UNITS, 'EL', 'TL', 'Prise', ...(g.unit ? [g.unit] : [])])].map((u) => <option key={u}>{u}</option>)}
              </select>
              <input className="input" style={{ flex: 3 }} aria-label={`Zutat ${i + 1}`} placeholder="Zutat" value={g.name} onChange={(e) => setRow(i, { name: e.target.value })} />
              <label className="small" title="optional"><input type="checkbox" checked={g.optional} onChange={(e) => setRow(i, { optional: e.target.checked })} aria-label={`Zutat ${i + 1} optional`} /> opt.</label>
            </div>
          ))}
        </fieldset>
        <div className="field"><label htmlFor="ri">Zubereitung</label><textarea id="ri" className="input" rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
        <div className="field"><label htmlFor="rq">Quelle</label><input id="rq" className="input" placeholder="z. B. Kochbuch S. 42, Oma" value={source} onChange={(e) => setSource(e.target.value)} /></div>
        <div className="field"><label htmlFor="rg">Stichworte</label><input id="rg" className="input" placeholder="z. B. schnell, vegetarisch" value={tags} onChange={(e) => setTags(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

// ---------------- Wochenplan ----------------
function Week() {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const [start, setStart] = useState(monday(today));
  const end = addDays(start, 6);
  const plan = useAsync(() => app.recipes.plan(start, end), [tick, start]);
  const [add, setAdd] = useState<string | null>(null);
  const [open, setOpen] = useState<PlanEntry | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <button className="iconbtn" onClick={() => setStart(addDays(start, -7))} aria-label="Vorherige Woche"><Icon name="back" size={22} /></button>
        <strong>{fmtDate(start)} – {fmtDate(end)}</strong>
        <button className="iconbtn" onClick={() => setStart(addDays(start, 7))} aria-label="Nächste Woche" style={{ transform: 'scaleX(-1)' }}><Icon name="back" size={22} /></button>
      </div>
      {days.map((d, i) => {
        const entries = (plan.data ?? []).filter((p) => p.date === d);
        return (
          <Section key={d} title={`${WD[i]} ${fmtDate(d)}${d === today ? ' · heute' : ''}`}>
            {entries.map((p) => (
              <Row key={p.id} title={`${MEAL_LABEL[p.meal]}: ${p.recipeTitle ?? p.title ?? 'gelöschtes Rezept'}`} sub={[`${p.servings} Portionen`, p.cooked_on ? 'gekocht' : null, p.note].filter(Boolean).join(' · ')} onClick={() => setOpen(p)} />
            ))}
            <div className="row"><button type="button" className="chip" aria-label={`Essen planen am ${fmtDate(d)}`} onClick={() => setAdd(d)}>+ planen</button></div>
          </Section>
        );
      })}
      {app.registry.isEnabled('household.shopping') && (
        <button className="btn secondary" onClick={async () => { const n = await app.recipes.weekToShopping(start, end); refresh(); toast(n ? `${n} Zutaten auf die Einkaufsliste` : 'Alles im Vorrat'); }}>Einkauf für diese Woche</button>
      )}
      <p className="footnote">„Einkauf für diese Woche“ summiert die Zutaten aller noch nicht gekochten Rezepte und zieht den Vorrat einmal ab.</p>
      {add && <PlanSheet date={add} onClose={() => setAdd(null)} />}
      {open && (open.recipe_id && open.recipeTitle
        ? <RecipeView id={open.recipe_id} servingsDefault={open.servings} planId={open.id} onClose={() => setOpen(null)} />
        : <PlanEntrySheet p={open} onClose={() => setOpen(null)} />)}
    </>
  );
}

function PlanSheet({ date, recipeId, servings, onClose }: { date?: string; recipeId?: string; servings?: number; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const recipes = useAsync(() => app.recipes.list(), [tick]);
  const [d, setD] = useState(date ?? localToday());
  const [meal, setMeal] = useState<Meal>('abend');
  const [rid, setRid] = useState(recipeId ?? '');
  const [title, setTitle] = useState('');
  const [n, setN] = useState(servings ? String(servings) : '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (n.trim() && !/^\d+$/.test(n.trim())) throw new Error('Portionen bitte als ganze Zahl');
      await app.recipes.addPlan({ date: d, meal, recipeId: rid || null, title: rid ? null : title, servings: n.trim() ? Number(n) : undefined });
      refresh(); toast('Eingeplant'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Essen planen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="pd">Tag</label><input id="pd" className="input" type="date" value={d} onChange={(e) => setD(e.target.value)} /></div>
        <div className="field"><label htmlFor="pm">Mahlzeit</label><select id="pm" className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{(Object.keys(MEAL_LABEL) as Meal[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select></div>
        <div className="field"><label htmlFor="pr">Rezept</label>
          <select id="pr" className="input" value={rid} onChange={(e) => setRid(e.target.value)}>
            <option value="">ohne Rezept (frei eintragen)</option>
            {(recipes.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select></div>
        {!rid && <div className="field"><label htmlFor="pt">Gericht</label><input id="pt" className="input" placeholder="z. B. Pizza bestellen, Essen bei Freunden" value={title} onChange={(e) => setTitle(e.target.value)} /></div>}
        <div className="field"><label htmlFor="pn">Portionen</label><input id="pn" className="input" inputMode="numeric" placeholder="wie im Rezept" value={n} onChange={(e) => setN(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Einplanen</button>
      </form>
    </Sheet>
  );
}

function PlanEntrySheet({ p, onClose }: { p: PlanEntry; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  return (
    <Sheet label={p.title ?? 'Essen'} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{p.title ?? 'Rezept gelöscht'}</h2>
      <p className="small muted">{MEAL_LABEL[p.meal]} · {fmtDate(p.date)} · {p.servings} Portionen</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={async () => { await app.recipes.markCooked(p.id, p.cooked_on ? null : localToday()); refresh(); onClose(); }}>{p.cooked_on ? 'Nicht gegessen' : 'Gegessen'}</button>
        <button type="button" className="chip" onClick={async () => { await app.recipes.deletePlan(p.id); refresh(); toast('Aus dem Plan entfernt'); onClose(); }}>Entfernen</button>
      </div>
    </Sheet>
  );
}

// ---------------- Resteverwertung ----------------
function Leftovers() {
  const { app, tick } = useApp();
  const today = localToday();
  const list = useAsync(() => app.recipes.leftovers(today), [tick]);
  const exp = useAsync(() => (app.registry.isEnabled('household.pantry') ? app.pantry.expiring(today, 3) : Promise.resolve([])), [tick]);
  const [open, setOpen] = useState<string | null>(null);
  if (!app.registry.isEnabled('household.pantry')) return <p className="muted">Resteverwertung braucht das Modul „Vorräte“.</p>;
  return (
    <>
      <Section title="Läuft bald ab">
        {(exp.data ?? []).filter((s) => s.state !== 'nicht-essen').map((s) => <Row key={s.id} title={`${s.productName} · ${fmtQty(s.quantity)} ${s.unit}`} sub={s.reason} chevron={false} />)}
        {exp.data && exp.data.filter((s) => s.state !== 'nicht-essen').length === 0 && <Row title={<span className="muted">Nichts läuft in den nächsten 3 Tagen ab</span>} chevron={false} />}
      </Section>
      <Section title="Passende Rezepte">
        {(list.data ?? []).map((l) => (
          <Row key={l.recipe.id} title={l.recipe.title} sub={`verwertet ${l.uses.join(', ')} · ${l.available} von ${l.total} Zutaten da`} onClick={() => setOpen(l.recipe.id)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Kein Rezept verwendet diese Zutaten</span>} chevron={false} />}
      </Section>
      {open && <RecipeView id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
