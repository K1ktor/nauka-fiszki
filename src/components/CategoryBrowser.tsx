import { ReactNode, useEffect, useMemo, useState } from "react";
import { Card, catProgress, CatProgress, learnCards, reviewQueue, Store } from "../lib/db";
import { ALL, Category, CatSel, childrenOf, pathOf, selectionMatcher, UNCATEGORIZED, UNCATEGORIZED_NAME } from "../lib/categories";
import { toDay } from "../lib/dates";
import { MASTERED_DAYS } from "../lib/progress";

interface Props {
  store: Store;
  version: number;
  mode: "learn" | "review";
  /** Bieżący poziom drzewa (null = najwyższy). */
  level: string | null;
  onLevel: (level: string | null) => void;
  onStart: (sel: CatSel) => void;
  /** Dodatkowa treść pod kafelkami (np. ustawienia nauki). */
  children?: ReactNode;
  onManage?: () => void;
}

interface Tile {
  sel: CatSel;
  name: string;
  hasChildren: boolean;
  progress: CatProgress;
  /** Ile fiszek do nauki / do powtórki dziś. */
  count: number;
}

/** Polska odmiana: 1 fiszka, 2–4 fiszki, 5+ fiszek. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

/**
 * Nauka / Powtórka: wybór kategorii jak w szkicu – „Czego chcesz się uczyć?”, przycisk „Wszystko”, kreska
 * i kafelki kategorii z paskiem postępu (opanowane / w nauce / do nauki). Kliknięcie kafelka z podkategoriami
 * schodzi poziom niżej, kafelek bez podkategorii od razu zaczyna sesję.
 */
export default function CategoryBrowser({ store, version, mode, level, onLevel, onStart, children, onManage }: Props) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const today = toDay();

  useEffect(() => {
    Promise.all([store.listCards(), store.listCategories()]).then(([c, k]) => {
      setCards(c);
      setCats(k);
    });
  }, [store, version]);

  // Poziom, którego już nie ma (np. kategoria usunięta na innym urządzeniu) → najwyższy.
  useEffect(() => {
    if (cards && level !== null && !cats.some((c) => c.uid === level)) onLevel(null);
  }, [cards, cats, level, onLevel]);

  const count = (list: Card[]) => (mode === "learn" ? learnCards(list).length : reviewQueue(list, today).length);

  const { all, tiles } = useMemo(() => {
    if (!cards) return { all: null, tiles: [] as Tile[] };
    const active = cards.filter((c) => !c.suspended);
    const pick = (sel: CatSel) => {
      const m = selectionMatcher(cats, sel);
      return active.filter((c) => m(c.category));
    };
    const here = pick(level ?? ALL);
    const tiles: Tile[] = childrenOf(cats, level).map((c) => {
      const list = pick(c.uid);
      return { sel: c.uid, name: c.name, hasChildren: childrenOf(cats, c.uid).length > 0, progress: catProgress(list, today), count: count(list) };
    });
    if (level === null && cats.length > 0) {
      const none = pick(UNCATEGORIZED);
      if (none.length > 0) {
        tiles.push({ sel: UNCATEGORIZED, name: UNCATEGORIZED_NAME, hasChildren: false, progress: catProgress(none, today), count: count(none) });
      }
    }
    return { all: { progress: catProgress(here, today), count: count(here), total: here.length }, tiles };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, cats, level, mode, today]);

  useEffect(() => {
    if (level === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) onLevel(cats.find((c) => c.uid === level)?.parent ?? null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [level, cats, onLevel]);

  if (!cards || !all) return null;

  const learn = mode === "learn";
  const path = pathOf(cats, level);
  const title = level === null ? (learn ? "Czego chcesz się uczyć?" : "Co chcesz powtórzyć?") : path[path.length - 1]?.name ?? "";
  const unit = (n: number) => (learn ? `${n} do nauki` : `${n} do powtórki`);

  if (cards.length === 0) {
    return (
      <div className="empty">
        <h1>{learn ? "Nauka" : "Powtórka"}</h1>
        <p className="muted">Nie masz jeszcze fiszek. Dodaj je w zakładce „Dodaj fiszki”.</p>
      </div>
    );
  }

  return (
    <div className="cat-browser">
      <div className="cat-crumbs">
        <span className="cat-mode">{learn ? "Nauka" : "Powtórka"}</span>
        {path.length > 0 && (
          <nav aria-label="Ścieżka kategorii">
            <button className="link" onClick={() => onLevel(null)}>Wszystkie</button>
            {path.slice(0, -1).map((c) => (
              <span key={c.uid}> › <button className="link" onClick={() => onLevel(c.uid)}>{c.name}</button></span>
            ))}
            <span className="muted"> › {path[path.length - 1].name}</span>
          </nav>
        )}
      </div>
      <div className="cat-head">
        {level !== null && (
          <button className="cat-up" onClick={() => onLevel(path[path.length - 2]?.uid ?? null)} title="Poziom wyżej (Esc)" aria-label="Poziom wyżej">←</button>
        )}
        <h1>{title}</h1>
      </div>

      <div className="cat-all">
        <button className="primary big cat-all-btn" disabled={all.count === 0} onClick={() => onStart(level ?? ALL)}>
          Wszystko
          <span className="cat-all-count">{all.count > 0 ? unit(all.count) : learn ? "wszystko nauczone ✓" : "nic na dziś ✓"}</span>
        </button>
        <ProgressBar p={all.progress} />
      </div>

      <hr className="cat-sep" />

      {tiles.length > 0 ? (
        <div className="cat-grid">
          {tiles.map((t, i) => {
            const empty = t.count === 0 && !t.hasChildren;
            return (
              <button
                key={t.sel}
                className={`cat-tile${t.sel === UNCATEGORIZED ? " uncategorized" : ""}`}
                disabled={empty}
                onClick={() => (t.hasChildren ? onLevel(t.sel) : onStart(t.sel))}
                title={t.hasChildren ? "Pokaż podkategorie" : learn ? "Ucz się tej kategorii" : "Powtórz tę kategorię"}
              >
                <span className="cat-tile-top">
                  {t.sel !== UNCATEGORIZED && <span className="cat-n">{i + 1}</span>}
                  <span className="cat-name">{t.name}</span>
                  <span className="cat-go" aria-hidden="true">{t.hasChildren ? "›" : "▶"}</span>
                </span>
                <ProgressBar p={t.progress} />
                <span className="cat-meta muted small">
                  {t.count > 0 ? unit(t.count) : learn ? "nauczone ✓" : "nic na dziś"}
                  {" · "}
                  {t.progress.done}/{t.progress.done + t.progress.learning + t.progress.todo} opanowane
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="muted small cat-hint">
          {cats.length === 0
            ? "Nie masz jeszcze kategorii. Utworzysz je w zakładce „Fiszki” (przycisk „Kategorie”) albo przy imporcie z AI – wtedy wybierzesz tu, z jakiej dziedziny się uczyć."
            : "Ta kategoria nie ma podkategorii."}
          {onManage && cats.length === 0 && <> <button className="link" onClick={onManage}>Utwórz kategorie</button></>}
        </p>
      )}

      <div className="cat-legend muted small">
        <span title={`Kolejna powtórka za ${MASTERED_DAYS}+ dni – tak jak na ekranie Dziś`}><i className="m-dot m-mastered" />opanowane ({MASTERED_DAYS}+ dni)</span>
        <span><i className="m-dot m-learning" />w nauce</span>
        <span><i className="m-dot m-new" />do nauki</span>
        {learn && tiles.length > 1 && <span className="cat-order-note">Kategorie są w kolejności nauki: najpierw wcześniejsze, w środku wg priorytetu (P1 najpierw).</span>}
      </div>

      {children}
    </div>
  );
}

export function ProgressBar({ p }: { p: CatProgress }) {
  const total = p.done + p.learning + p.todo;
  return (
    <span className="cat-bar" title={`opanowane ${p.done} · w nauce ${p.learning} · do nauki ${p.todo}`} aria-label={`opanowane ${p.done} z ${total}`}>
      {total > 0 && (
        <>
          {p.done > 0 && <i className="m-mastered" style={{ flex: p.done }} />}
          {p.learning > 0 && <i className="m-learning" style={{ flex: p.learning }} />}
          {p.todo > 0 && <i className="m-new" style={{ flex: p.todo }} />}
        </>
      )}
    </span>
  );
}
