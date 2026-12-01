import { useEffect, useMemo, useState } from "react";
import { Card, StarFilter, Store, matchesStarFilter } from "../lib/db";
import { ALL, Category, CatSel, flatTree, selectionMatcher, UNCATEGORIZED, UNCATEGORIZED_NAME } from "../lib/categories";

const THRESHOLDS = [1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const fmt = (n: number) => n.toLocaleString("pl-PL", { maximumFractionDigits: 1 });

interface Props {
  store: Store;
  onStart: (tags: string[], shuffle: boolean, stars: StarFilter, sel: CatSel) => void;
}

export default function PracticeSetup({ store, onStart }: Props) {
  const [all, setAll] = useState<Card[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [sel, setSel] = useState<CatSel>(ALL);
  const [chosen, setChosen] = useState<string[]>([]);
  const [shuffle, setShuffle] = useState(true);
  const [useStars, setUseStars] = useState(false);
  const [below, setBelow] = useState(2);
  const [includeUnrated, setIncludeUnrated] = useState(true);
  const stars: StarFilter = { below: useStars ? below : null, includeUnrated };

  useEffect(() => {
    store.practiceCards().then(setAll);
    store.listCategories().then(setCats);
  }, [store]);

  const cards = useMemo(() => {
    const m = selectionMatcher(cats, sel);
    return all.filter((c) => m(c.category));
  }, [all, cats, sel]);

  // Liczba aktywnych (nieuśpionych) fiszek w każdym tagu.
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards) for (const t of c.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pl"));
  }, [cards]);

  const noTags = chosen.length === 0;
  const inTags = noTags ? cards : cards.filter((c) => c.tags.some((t) => chosen.includes(t)));
  const count = inTags.filter((c) => matchesStarFilter(c, stars)).length;
  const unrated = inTags.filter((c) => c.avgStars === null).length;
  const skipped = inTags.length - count;

  const toggleTag = (t: string) =>
    setChosen((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));

  return (
    <div className="practice-setup">
      <h1>Tryb swobodny</h1>
      <p className="muted mode-lead">Przeglądanie fiszek bez ocen. Nie zmienia terminów ani statystyk.</p>
      {cats.length > 0 && (
        <section className="panel">
          <h2>Kategoria</h2>
          <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Kategoria">
            <option value={ALL}>Wszystko</option>
            {flatTree(cats).map(({ cat, depth }) => (
              <option key={cat.uid} value={cat.uid}>{"\u00a0\u00a0\u00a0".repeat(depth)}{cat.name}</option>
            ))}
            <option value={UNCATEGORIZED}>{UNCATEGORIZED_NAME}</option>
          </select>
        </section>
      )}
      <section className="panel">
        <h2>Wybierz tagi</h2>
        <label className="check all-check">
          <input type="checkbox" checked={noTags} onChange={() => setChosen([])} />
          Wszystko <span className="muted">({cards.length})</span>
        </label>
        <div className="tag-checks">
          {tagCounts.map(([t, n]) => (
            <label key={t} className={`check tag-check ${chosen.includes(t) ? "on" : ""}`}>
              <input type="checkbox" checked={chosen.includes(t)} onChange={() => toggleTag(t)} />
              #{t} <span className="muted">({n})</span>
            </label>
          ))}
          {tagCounts.length === 0 && <p className="muted">Twoje fiszki nie mają jeszcze tagów.</p>}
        </div>
      </section>
      <section className="panel">
        <h2>Tylko to, czego jeszcze nie umiesz</h2>
        <div className="star-filter">
          <label className="check normal">
            <input type="checkbox" checked={useStars} onChange={(e) => setUseStars(e.target.checked)} />
            tylko fiszki ze średnią poniżej
          </label>
          <select value={below} disabled={!useStars} onChange={(e) => setBelow(Number(e.target.value))} aria-label="Próg średniej">
            {THRESHOLDS.map((t) => (
              <option key={t} value={t}>{fmt(t)} ★</option>
            ))}
          </select>
        </div>
        {useStars && (
          <>
            <label className="check normal">
              <input type="checkbox" checked={includeUnrated} onChange={(e) => setIncludeUnrated(e.target.checked)} />
              także fiszki jeszcze nieocenione <span className="muted">({unrated})</span>
            </label>
            <p className="muted small">
              Średnia liczona ze wszystkich Twoich ocen w Nauce i Powtórce.
              {skipped > 0 ? ` Pominięto ${skipped} – te już umiesz.` : ""}
            </p>
          </>
        )}
      </section>
      <div className="start-row">
        <button className="primary big" disabled={count === 0} onClick={() => onStart(chosen, shuffle, stars, sel)}>
          Rozpocznij ({count})
        </button>
        <label className="check normal">
          <input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} />
          losowa kolejność
        </label>
      </div>
    </div>
  );
}
