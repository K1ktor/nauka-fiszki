import Icon from "./Icon";
import { DragEvent, useEffect, useMemo, useState } from "react";
import { Card, Store } from "../lib/db";
import { Category, childrenOf, descendants, flatTree, UNCATEGORIZED_NAME } from "../lib/categories";

interface Props {
  store: Store;
  cats: Category[];
  cards: Card[];
  /** Po każdej zmianie – odświeżenie list. */
  onChange: () => void;
  onClose: () => void;
  /** Kliknięcie liczby fiszek: filtr listy na tę kategorię. */
  onFilter: (uid: string) => void;
}

type Zone = "before" | "inside" | "after";

/**
 * Menedżer drzewa kategorii: przeciąganie (kolejność i zagnieżdżenie), strzałki (też na telefonie),
 * zmiana nazwy, dodawanie podkategorii i usuwanie (fiszki i podkategorie przechodzą do rodzica).
 */
export default function CategoryManager({ store, cats, cards, onChange, onClose, onFilter }: Props) {
  const [renaming, setRenaming] = useState<{ uid: string; name: string } | null>(null);
  const [adding, setAdding] = useState<{ parent: string | null; name: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ uid: string; zone: Zone } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => setConfirmDel(null), [cats]);

  const rows = useMemo(() => {
    const hidden = new Set<string>();
    for (const uid of collapsed) for (const d of descendants(cats, uid)) if (d !== uid) hidden.add(d);
    return flatTree(cats).filter((r) => !hidden.has(r.cat.uid));
  }, [cats, collapsed]);

  // Liczba fiszek: bezpośrednio w kategorii i razem z podkategoriami.
  const counts = useMemo(() => {
    const own = new Map<string, number>();
    for (const c of cards) if (c.category) own.set(c.category, (own.get(c.category) ?? 0) + 1);
    const total = new Map<string, number>();
    for (const k of cats) {
      let n = 0;
      for (const d of descendants(cats, k.uid)) n += own.get(d) ?? 0;
      total.set(k.uid, n);
    }
    return { own, total };
  }, [cards, cats]);
  const known = useMemo(() => new Set(cats.map((c) => c.uid)), [cats]);
  const uncategorized = cards.filter((c) => !c.category || !known.has(c.category)).length;

  const run = async (p: Promise<unknown>) => {
    await p;
    onChange();
  };

  const siblingIndex = (c: Category) => childrenOf(cats, c.parent).findIndex((x) => x.uid === c.uid);

  const moveUp = (c: Category) => run(store.moveCategory(c.uid, c.parent, siblingIndex(c) - 1));
  const moveDown = (c: Category) => run(store.moveCategory(c.uid, c.parent, siblingIndex(c) + 1));
  const indent = (c: Category) => {
    const prev = childrenOf(cats, c.parent)[siblingIndex(c) - 1];
    if (prev) run(store.moveCategory(c.uid, prev.uid, Number.MAX_SAFE_INTEGER));
  };
  const outdent = (c: Category) => {
    const parent = cats.find((x) => x.uid === c.parent);
    if (parent) run(store.moveCategory(c.uid, parent.parent, siblingIndex(parent) + 1));
  };

  const zoneOf = (e: DragEvent<HTMLElement>): Zone => {
    const r = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - r.top) / Math.max(1, r.height);
    return y < 0.28 ? "before" : y > 0.72 ? "after" : "inside";
  };

  const drop = (target: Category, zone: Zone) => {
    if (!drag || drag === target.uid || descendants(cats, drag).has(target.uid)) return;
    if (zone === "inside") {
      run(store.moveCategory(drag, target.uid, Number.MAX_SAFE_INTEGER));
      setCollapsed((s) => {
        const n = new Set(s);
        n.delete(target.uid);
        return n;
      });
      return;
    }
    const sibs = childrenOf(cats, target.parent).filter((x) => x.uid !== drag);
    const i = sibs.findIndex((x) => x.uid === target.uid);
    run(store.moveCategory(drag, target.parent, zone === "before" ? i : i + 1));
  };

  const saveAdd = async () => {
    if (!adding || !adding.name.trim()) {
      setAdding(null);
      return;
    }
    await store.createCategory(adding.name, adding.parent);
    if (adding.parent) setCollapsed((s) => {
      const n = new Set(s);
      n.delete(adding.parent!);
      return n;
    });
    setAdding({ parent: adding.parent, name: "" });
    onChange();
  };

  const saveRename = async () => {
    if (renaming && renaming.name.trim()) await store.renameCategory(renaming.uid, renaming.name);
    setRenaming(null);
    onChange();
  };

  const addRow = (parent: string | null, depth: number) =>
    adding && adding.parent === parent ? (
      <div className="cm-row cm-add" style={{ "--depth": depth } as React.CSSProperties}>
        <input
          autoFocus
          value={adding.name}
          placeholder={parent ? "Nazwa podkategorii – Enter dodaje" : "Nazwa kategorii – Enter dodaje"}
          onChange={(e) => setAdding({ ...adding, name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") saveAdd();
            if (e.key === "Escape") setAdding(null);
          }}
        />
        <button className="primary" onClick={saveAdd}>Dodaj</button>
        <button onClick={() => setAdding(null)}>Gotowe</button>
      </div>
    ) : null;

  return (
    <section className="panel cat-manager">
      <div className="panel-head">
        <h2>Kategorie</h2>
        <div className="head-actions">
          <button className="ic-text" onClick={() => setAdding({ parent: null, name: "" })}><Icon name="plus" /> Nowa kategoria</button>
          <button className="cm-close" onClick={onClose} title="Zamknij" aria-label="Zamknij"><Icon name="close" /></button>
        </div>
      </div>
      <p className="muted small hint-text">
        Kolejność na liście = kolejność nauki. Przeciągnij kategorię nad/pod inną, żeby zmienić kolejność, albo na jej środek,
        żeby zrobić z niej podkategorię. Strzałki robią to samo. Usunięcie kategorii przenosi jej fiszki i podkategorie poziom wyżej.
      </p>

      {cats.length === 0 && !adding && <p className="muted">Nie masz jeszcze kategorii.</p>}
      <div className="cm-tree" onDragEnd={() => { setDrag(null); setOver(null); }}>
        {rows.map(({ cat, depth }) => {
          const kids = childrenOf(cats, cat.uid).length;
          const idx = siblingIndex(cat);
          const sibs = childrenOf(cats, cat.parent).length;
          const zone = over?.uid === cat.uid ? over.zone : null;
          const blocked = drag !== null && (drag === cat.uid || descendants(cats, drag).has(cat.uid));
          return (
            <div key={cat.uid}>
              <div
                className={`cm-row${drag === cat.uid ? " dragging" : ""}${zone && !blocked ? ` drop-${zone}` : ""}`}
                style={{ "--depth": depth } as React.CSSProperties}
                draggable={renaming?.uid !== cat.uid}
                onDragStart={(e) => {
                  setDrag(cat.uid);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", cat.name);
                }}
                onDragOver={(e) => {
                  if (!drag || blocked) return;
                  e.preventDefault();
                  const z = zoneOf(e);
                  if (over?.uid !== cat.uid || over.zone !== z) setOver({ uid: cat.uid, zone: z });
                }}
                onDragLeave={() => setOver((o) => (o?.uid === cat.uid ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(cat, zoneOf(e));
                  setDrag(null);
                  setOver(null);
                }}
              >
                <span className="cm-handle" aria-hidden="true">⠿</span>
                <button
                  className="cm-fold link"
                  style={{ visibility: kids ? "visible" : "hidden" }}
                  onClick={() => setCollapsed((s) => {
                    const n = new Set(s);
                    if (n.has(cat.uid)) n.delete(cat.uid);
                    else n.add(cat.uid);
                    return n;
                  })}
                  aria-label={collapsed.has(cat.uid) ? "Rozwiń" : "Zwiń"}
                >
                  {collapsed.has(cat.uid) ? "▸" : "▾"}
                </button>
                <span className="cm-n muted">{idx + 1}.</span>
                {renaming?.uid === cat.uid ? (
                  <input
                    className="cm-name-input"
                    autoFocus
                    value={renaming.name}
                    onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
                    onBlur={saveRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveRename();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <button className="cm-name link" title="Zmień nazwę" onClick={() => setRenaming({ uid: cat.uid, name: cat.name })}>{cat.name}</button>
                )}
                <button className="cm-count link" title="Pokaż fiszki tej kategorii" onClick={() => onFilter(cat.uid)}>
                  {counts.total.get(cat.uid) ?? 0} {kids > 0 && (counts.own.get(cat.uid) ?? 0) > 0 ? `(${counts.own.get(cat.uid)} tu)` : ""}
                </button>
                <span className="cm-actions">
                  <button title="W górę" aria-label="W górę" disabled={idx === 0} onClick={() => moveUp(cat)}><Icon name="up" /></button>
                  <button title="W dół" aria-label="W dół" disabled={idx >= sibs - 1} onClick={() => moveDown(cat)}><Icon name="down" /></button>
                  <button title="Poziom wyżej" aria-label="Poziom wyżej" disabled={cat.parent === null} onClick={() => outdent(cat)}><Icon name="back" /></button>
                  <button title="Podkategoria kategorii powyżej" aria-label="Zagnieźdź" disabled={idx === 0} onClick={() => indent(cat)}><Icon name="forward" /></button>
                  <button title="Dodaj podkategorię" aria-label="Dodaj podkategorię" onClick={() => setAdding({ parent: cat.uid, name: "" })}><Icon name="plus" /></button>
                  <button
                    className={confirmDel === cat.uid ? "danger-btn" : ""}
                    title="Usuń kategorię (fiszki przejdą poziom wyżej)"
                    aria-label="Usuń"
                    onClick={() => (confirmDel === cat.uid ? run(store.deleteCategory(cat.uid)) : setConfirmDel(cat.uid))}
                  >
                    {confirmDel === cat.uid ? "Usunąć?" : <Icon name="trash" />}
                  </button>
                </span>
              </div>
              {!collapsed.has(cat.uid) && addRow(cat.uid, depth + 1)}
            </div>
          );
        })}
        {addRow(null, 0)}
      </div>
      {uncategorized > 0 && (
        <p className="muted small cm-none">
          {UNCATEGORIZED_NAME}: {uncategorized} {uncategorized === 1 ? "fiszka" : "fiszek"} – zaznacz je na liście poniżej i użyj „Przenieś do…”.
        </p>
      )}
    </section>
  );
}
