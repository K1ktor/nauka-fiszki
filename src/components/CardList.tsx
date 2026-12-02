import Icon from "./Icon";
import { useEffect, useMemo, useState } from "react";
import { Card, Store, TagInfo, toExportCards } from "../lib/db";
import { ALL, Category, CatSel, DEFAULT_PRIORITY, pathOf, pathString, selectionMatcher, UNCATEGORIZED, UNCATEGORIZED_NAME, flatTree } from "../lib/categories";
import CategoryManager from "./CategoryManager";
import { CategorySelect, PrioritySelect } from "./CategorySelect";
import { diffDays, formatInterval, toDay } from "../lib/dates";
import { parseTags, toCsv } from "../lib/csv";
import { saveTextFile } from "../lib/exportFile";
import RichText from "./RichText";
import { hasMath } from "../lib/math";

interface Props {
  store: Store;
  version: number;
  onChange: () => void;
  /** Czy pokazać menedżer kategorii. */
  manage: boolean;
  onManage: (open: boolean) => void;
}

interface Draft {
  id: number | null;
  question: string;
  answer: string;
  tags: string;
  category: string | null;
  priority: number;
}

type Status = "all" | "active" | "suspended";

export default function CardList({ store, version, onChange, manage, onManage }: Props) {
  const [cards, setCards] = useState<Card[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [catSel, setCatSel] = useState<CatSel>(ALL);
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exported, setExported] = useState<string | null>(null);
  const today = toDay();

  useEffect(() => {
    store.listCards().then((all) => {
      setCards(all);
      // Usuń z zaznaczenia fiszki, których już nie ma.
      setSelected((sel) => new Set([...sel].filter((id) => all.some((c) => c.id === id))));
    });
    store.listTags(today).then(setTags);
    store.listCategories().then(setCats);
  }, [store, version, today]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inCat = selectionMatcher(cats, catSel);
    return cards.filter(
      (c) =>
        inCat(c.category) &&
        (!tag || c.tags.includes(tag)) &&
        (status === "all" || (status === "suspended") === c.suspended) &&
        (!q || c.question.toLowerCase().includes(q) || c.answer.toLowerCase().includes(q)),
    );
  }, [cards, cats, catSel, query, tag, status]);

  const visibleSelected = filtered.filter((c) => selected.has(c.id));
  const allSelected = filtered.length > 0 && visibleSelected.length === filtered.length;
  const someSelected = visibleSelected.length > 0 && !allSelected;
  const selectedSuspended = visibleSelected.filter((c) => c.suspended).length;

  useEffect(() => setConfirmDelete(false), [selected, filtered]);

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const toggleAll = () =>
    setSelected((s) => {
      const n = new Set(s);
      if (allSelected) filtered.forEach((c) => n.delete(c.id));
      else filtered.forEach((c) => n.add(c.id));
      return n;
    });

  const ids = () => visibleSelected.map((c) => c.id);

  const suspend = async (value: boolean) => {
    await store.setSuspended(ids(), value);
    onChange();
  };

  const removeSelected = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    await store.deleteCards(ids());
    setSelected(new Set());
    onChange();
  };

  const moveTo = async (category: string | null) => {
    await store.setCardsCategory(ids(), category);
    onChange();
  };

  const prioritize = async (p: number) => {
    await store.setCardsPriority(ids(), p);
    onChange();
  };

  const save = async () => {
    if (!draft || !draft.question.trim() || !draft.answer.trim()) return;
    const t = parseTags(draft.tags);
    if (draft.id === null) {
      await store.addCards([{ question: draft.question, answer: draft.answer, tags: t }], [], today, { category: draft.category, priority: draft.priority });
    } else {
      await store.updateCard(draft.id, draft.question, draft.answer, t, { category: draft.category, priority: draft.priority });
    }
    setDraft(null);
    onChange();
  };

  const suspendedCount = cards.filter((c) => c.suspended).length;

  // Eksport: zaznaczone fiszki, a bez zaznaczenia – wszystkie widoczne w bieżącym filtrze.
  const toExport = visibleSelected.length > 0 ? visibleSelected : filtered;
  const exportCsv = async () => {
    try {
      const catName = catSel === ALL ? "" : catSel === UNCATEGORIZED ? "bez-kategorii" : pathOf(cats, catSel).slice(-1)[0]?.name ?? "";
      const label = (catName || tag || "wszystkie").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
      const name = `fiszki-${label}-${today}.csv`;
      const where = await saveTextFile(name, toCsv(toExportCards(toExport, cats)));
      if (where) setExported(`Wyeksportowano ${toExport.length} fiszek do ${where}`);
    } catch (e) {
      setExported(`Eksport nie powiódł się: ${e}`);
    }
  };

  return (
    <div>
      <div className="panel-head">
        <h1>Fiszki</h1>
        <div className="head-actions list-actions">
          <button className={manage ? "on" : ""} aria-label="Kategorie" onClick={() => onManage(!manage)} title="Drzewo kategorii: kolejność nauki, nazwy, podkategorie">
            <Icon name="folder" /><span className="btn-label">Kategorie</span>
          </button>
          <button aria-label="Eksportuj CSV" onClick={exportCsv} disabled={toExport.length === 0} title="Zapisz do pliku CSV (zgodnego z importem): kategoria, priorytet i stan nauki">
            <Icon name="download" /><span className="btn-label">Eksportuj CSV ({toExport.length})</span>
          </button>
          <button className="primary" onClick={() => setDraft({ id: null, question: "", answer: "", tags: tag, category: catSel !== ALL && catSel !== UNCATEGORIZED ? catSel : null, priority: DEFAULT_PRIORITY })}>
            <Icon name="plus" /><span className="btn-label">Nowa fiszka</span>
          </button>
        </div>
      </div>
      {exported && (
        <div className="export-note">
          <span>{exported}</span>
          <button className="link" onClick={() => setExported(null)}>zamknij</button>
        </div>
      )}
      {manage && (
        <CategoryManager store={store} cats={cats} cards={cards} onChange={onChange} onClose={() => onManage(false)} onFilter={setCatSel} />
      )}
      <div className="toolbar">
        <input placeholder="Szukaj w pytaniach i odpowiedziach…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {cats.length > 0 && (
          <select value={catSel} onChange={(e) => setCatSel(e.target.value)} aria-label="Kategoria">
            <option value={ALL}>Wszystkie kategorie</option>
            {flatTree(cats).map(({ cat, depth }) => (
              <option key={cat.uid} value={cat.uid}>{"\u00a0\u00a0\u00a0".repeat(depth)}{cat.name}</option>
            ))}
            <option value={UNCATEGORIZED}>{UNCATEGORIZED_NAME}</option>
          </select>
        )}
        <select value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="">Wszystkie tagi</option>
          {tags.map((t) => (
            <option key={t.name} value={t.name}>#{t.name} ({t.count})</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          <option value="all">Wszystkie fiszki</option>
          <option value="active">Aktywne</option>
          <option value="suspended">Uśpione ({suspendedCount})</option>
        </select>
      </div>

      <div className="bulkbar">
        <label className="check">
          <input
            type="checkbox"
            checked={allSelected}
            ref={(el) => {
              if (el) el.indeterminate = someSelected;
            }}
            onChange={toggleAll}
            disabled={filtered.length === 0}
          />
          <span className="btn-label">Zaznacz wszystkie</span>
        </label>
        <span className="muted small">
          {visibleSelected.length > 0 ? `zaznaczono ${visibleSelected.length} z ${filtered.length}` : `${filtered.length} z ${cards.length} fiszek`}
        </span>
        <div className="bulk-actions">
          {visibleSelected.length > 0 && (
            <>
              <CategorySelect cats={cats} value={null} placeholder="Przenieś do…" label="Przenieś do kategorii" onChange={moveTo} />
              <PrioritySelect value={null} placeholder="Priorytet…" onChange={prioritize} />
            </>
          )}
          {selectedSuspended < visibleSelected.length && (
            <button title="Uśpij" aria-label="Uśpij" onClick={() => suspend(true)} disabled={visibleSelected.length === 0}><Icon name="sleep" /><span className="btn-label">Uśpij</span></button>
          )}
          {selectedSuspended > 0 && <button title="Obudź" aria-label="Obudź" onClick={() => suspend(false)}><Icon name="wake" /><span className="btn-label">Obudź</span></button>}
          <button className={confirmDelete ? "danger-btn" : ""} title="Usuń" onClick={removeSelected} disabled={visibleSelected.length === 0}>
            {confirmDelete ? `Na pewno usunąć ${visibleSelected.length}?` : <><Icon name="trash" /><span className="btn-label">Usuń</span></>}
          </button>
        </div>
      </div>

      <div className="card-list">
        {filtered.map((c) => {
          const d = diffDays(today, c.dueDate);
          return (
            <div key={c.id} className={`row ${selected.has(c.id) ? "selected" : ""} ${c.suspended ? "is-suspended" : ""}`}>
              <input type="checkbox" className="row-check" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label="Zaznacz fiszkę" />
              <div className="row-main">
                <div className="row-q"><RichText text={c.question} /></div>
                <div className="row-a muted"><RichText text={c.answer} /></div>
                <div className="row-tags">
                  {c.category && cats.some((k) => k.uid === c.category) && (
                    <button className="chip small cat-chip" onClick={() => setCatSel(c.category!)} title="Pokaż fiszki tej kategorii">
                      <Icon name="folder" /> {pathString(cats, c.category).replace(/\//g, " › ")}
                    </button>
                  )}
                  <span className={`prio prio-${c.priority}`} title="Priorytet (P1 = najważniejszy)">P{c.priority}</span>
                  {c.tags.map((t) => (
                    <button key={t} className="chip small" onClick={() => setTag(t)}>#{t}</button>
                  ))}
                </div>
              </div>
              <div className="row-side">
                {c.suspended ? (
                  <span className="due sleeping"><Icon name="sleep" /> uśpiona</span>
                ) : (
                  <span className={c.stage === "learn" || d <= 0 ? "due now" : "due"}>
                    {c.stage === "learn" ? (c.lastReviewed === null ? "nowa" : `w nauce ${"●".repeat(c.learnStreak)}${"○".repeat(3 - c.learnStreak)}`) : d < 0 ? "zaległa" : formatInterval(d)}
                  </span>
                )}
                {c.avgStars !== null && (
                  <span className="avg-stars" title={`Średnia z ${c.ratings} ocen`}>
                    {c.avgStars.toLocaleString("pl-PL", { maximumFractionDigits: 1 })}★
                  </span>
                )}
                <div className="row-actions">
                  <button className="link" onClick={() => setDraft({ id: c.id, question: c.question, answer: c.answer, tags: c.tags.join(", "), category: c.category && cats.some((k) => k.uid === c.category) ? c.category : null, priority: c.priority })} aria-label="Edytuj" title="Edytuj"><Icon name="edit" /><span className="btn-label">edytuj</span></button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {draft && (
        <div className="modal-bg" onClick={() => setDraft(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>{draft.id === null ? "Nowa fiszka" : "Edytuj fiszkę"}</h2>
            <label>Pytanie<textarea autoFocus value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} /></label>
            <label>Odpowiedź<textarea value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} /></label>
            {(hasMath(draft.question) || hasMath(draft.answer)) && (
              <div className="creator-preview">
                <div className="row-q"><RichText text={draft.question} /></div>
                <div className="row-a muted"><RichText text={draft.answer} /></div>
              </div>
            )}
            <div className="modal-cat">
              <label>Kategoria<CategorySelect cats={cats} value={draft.category} onChange={(category) => setDraft({ ...draft, category })} /></label>
              <label>Priorytet<PrioritySelect value={draft.priority} onChange={(priority) => setDraft({ ...draft, priority })} /></label>
            </div>
            <label>Tagi (oddzielone przecinkami)<input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="np. biologia, komórka" /></label>
            <div className="modal-actions">
              <button onClick={() => setDraft(null)}>Anuluj</button>
              <button className="primary" onClick={save} disabled={!draft.question.trim() || !draft.answer.trim()}>Zapisz</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
