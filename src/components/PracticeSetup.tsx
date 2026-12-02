import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, StarFilter, Store, matchesStarFilter } from "../lib/db";
import { CatSel } from "../lib/categories";
import CategoryBrowser from "./CategoryBrowser";
import { IconText } from "./Icon";

const THRESHOLDS = [1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const fmt = (n: number) => n.toLocaleString("pl-PL", { maximumFractionDigits: 1 });

interface Props {
  store: Store;
  version: number;
  level: string | null;
  onLevel: (level: string | null) => void;
  onStart: (tags: string[], shuffle: boolean, stars: StarFilter, sel: CatSel) => void;
}

/**
 * Tryb swobodny: ten sam wybór kategorii co w Nauce i Powtórce (kafelki z paskiem nauczone / w Powtórce / w Nauce / nowe),
 * a pod spodem ustawienia przeglądania – tagi, filtr gwiazdek i kolejność. Liczby na kafelkach uwzględniają filtry.
 */
export default function PracticeSetup({ store, version, level, onLevel, onStart }: Props) {
  const [all, setAll] = useState<Card[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [shuffle, setShuffle] = useState(true);
  const [useStars, setUseStars] = useState(false);
  const [below, setBelow] = useState(2);
  const [includeUnrated, setIncludeUnrated] = useState(true);
  const stars: StarFilter = useMemo(() => ({ below: useStars ? below : null, includeUnrated }), [useStars, below, includeUnrated]);

  useEffect(() => {
    store.practiceCards().then(setAll);
  }, [store, version]);

  // Liczba aktywnych (nieuśpionych) fiszek w każdym tagu.
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of all) for (const t of c.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pl"));
  }, [all]);

  const noTags = chosen.length === 0;
  const inTags = useCallback((c: Card) => noTags || c.tags.some((t) => chosen.includes(t)), [noTags, chosen]);
  const filter = useCallback((c: Card) => inTags(c) && matchesStarFilter(c, stars), [inTags, stars]);
  const tagged = all.filter(inTags);
  const unrated = tagged.filter((c) => c.avgStars === null).length;
  const skipped = tagged.length - tagged.filter(filter).length;

  const toggleTag = (t: string) =>
    setChosen((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));

  return (
    <CategoryBrowser store={store} version={version} mode="practice" level={level} onLevel={onLevel} filter={filter} onStart={(sel) => onStart(chosen, shuffle, stars, sel)}>
      <div className="practice-setup">
        <p className="muted mode-lead hint-text">Przeglądanie fiszek bez ocen. Nie zmienia terminów ani statystyk.</p>
        <details className="panel settings-fold practice-fold">
          <summary><IconText icon="settings">Ustawienia przeglądu</IconText></summary>
          <div className="practice-opts">
            <label className="check normal">
              <input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} />
              losowa kolejność
            </label>
            <span className="star-filter">
              <label className="check normal">
                <input type="checkbox" checked={useStars} onChange={(e) => setUseStars(e.target.checked)} />
                tylko fiszki ze średnią poniżej
              </label>
              <select value={below} disabled={!useStars} onChange={(e) => setBelow(Number(e.target.value))} aria-label="Próg średniej">
                {THRESHOLDS.map((t) => (
                  <option key={t} value={t}>{fmt(t)} ★</option>
                ))}
              </select>
            </span>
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
          {tagCounts.length > 0 && (
            <>
              <h2>Tagi</h2>
              <div className="tag-checks">
                <label className={`check tag-check ${noTags ? "on" : ""}`}>
                  <input type="checkbox" checked={noTags} onChange={() => setChosen([])} />
                  wszystkie
                </label>
                {tagCounts.map(([t, n]) => (
                  <label key={t} className={`check tag-check ${chosen.includes(t) ? "on" : ""}`}>
                    <input type="checkbox" checked={chosen.includes(t)} onChange={() => toggleTag(t)} />
                    #{t} <span className="muted">({n})</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </details>
      </div>
    </CategoryBrowser>
  );
}
