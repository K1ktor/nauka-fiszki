import Icon from "./Icon";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { Card, DEFAULT_SETTINGS, learnCards, learnProgress, reviewQueue, reviewTodayProgress, stageProgress, Store } from "../lib/db";
import { ALL, Category, CatSel, childrenOf, pathOf, selectionMatcher, UNCATEGORIZED, UNCATEGORIZED_NAME } from "../lib/categories";
import { DayString, toDay } from "../lib/dates";
import Mascot from "./Mascot";
import { MASTERED_DAYS } from "../lib/progress";

export type BrowserMode = "learn" | "review" | "practice";

interface Props {
  store: Store;
  version: number;
  mode: BrowserMode;
  /** Bieżący poziom drzewa (null = najwyższy). */
  level: string | null;
  onLevel: (level: string | null) => void;
  onStart: (sel: CatSel) => void;
  /** Tryb swobodny: dodatkowy filtr fiszek (tagi, gwiazdki) – liczby i paski go uwzględniają. */
  filter?: (c: Card) => boolean;
  /** Dodatkowa treść pod kafelkami (np. ustawienia nauki). */
  children?: ReactNode;
  onManage?: () => void;
}

/** Odcinek paska postępu: klasa koloru, liczba fiszek i podpis do dymka. */
export interface Segment {
  cls: string;
  n: number;
  label: string;
}

interface Stats {
  /** Ile fiszek można teraz zacząć (do nauki / do powtórki dziś / do przejrzenia). */
  count: number;
  segments: Segment[];
  /** Krótki opis pod paskiem. */
  meta: string;
  /** Krótka wersja na telefon: samo x/y. */
  short: string;
  /** Nauka: wszystkie fiszki kategorii (z wybranymi priorytetami) są już w Powtórce. */
  learned: boolean;
  /** Nauka: kategoria ma fiszki, ale żadnej z wybranymi priorytetami. */
  noneWithPriority?: boolean;
}

interface Tile extends Stats {
  sel: CatSel;
  name: string;
  /** Numer kategorii w kolejności drzewa (bez „Bez kategorii”). */
  n: number | null;
  hasChildren: boolean;
}

/** Polska odmiana: 1 fiszka, 2–4 fiszki, 5+ fiszek. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

const MODE_NAME: Record<BrowserMode, string> = { learn: "Nauka", review: "Powtórka", practice: "Tryb swobodny" };
const MODE_TITLE: Record<BrowserMode, string> = {
  learn: "Czego chcesz się uczyć?",
  review: "Co chcesz powtórzyć?",
  practice: "Co chcesz przejrzeć?",
};

const fiszek = (n: number) => `${n} ${plural(n, "fiszka", "fiszki", "fiszek")}`;

/** Liczby i pasek postępu dla zbioru fiszek – osobno dla każdej zakładki. */
function statsFor(mode: BrowserMode, list: Card[], today: DayString, reviewed: Set<number>, priorities: number[]): Stats {
  if (mode === "learn") {
    // Liczby i pasek tylko dla fiszek z priorytetami zaznaczonymi w Ustawieniach nauki (np. same P1 → 30/50 zamiast 140/200).
    const picked = list.filter((c) => priorities.includes(c.priority));
    const count = learnCards(picked).length;
    const { inReview, total } = learnProgress(picked);
    const learned = total > 0 && inReview === total;
    const noneWithPriority = total === 0 && list.some((c) => !c.suspended);
    return {
      count,
      learned,
      noneWithPriority,
      segments: [
        { cls: "m-violet", n: inReview, label: "w Powtórce" },
        { cls: "m-new", n: total - inReview, label: "jeszcze w Nauce" },
      ],
      meta: noneWithPriority
        ? "brak fiszek z wybranymi priorytetami"
        : learned ? `${total}/${total} w Powtórce` : `${count} do nauki · ${inReview}/${total} w Powtórce`,
      short: `${inReview}/${total}`,
    };
  }
  if (mode === "review") {
    const count = reviewQueue(list, today).length;
    const { done, left } = reviewTodayProgress(list, reviewed, today);
    return {
      count,
      learned: false,
      segments: [
        { cls: "m-mastered", n: done, label: "powtórzone dziś" },
        { cls: "m-new", n: left, label: "do powtórzenia dziś" },
      ],
      meta: `${count} do powtórki · ${done}/${done + left} powtórzone dziś`,
      short: `${done}/${done + left}`,
    };
  }
  const p = stageProgress(list);
  const active = list.filter((c) => !c.suspended).length;
  return {
    count: active,
    learned: false,
    segments: [
      { cls: "m-mastered", n: p.mastered, label: "nauczone" },
      { cls: "m-violet-deep", n: p.review, label: "w Powtórce" },
      { cls: "m-violet", n: p.learning, label: "w Nauce" },
      { cls: "m-new", n: p.fresh, label: "nowe" },
    ],
    meta: `${fiszek(active)} · ${p.mastered} nauczone`,
    short: `${p.mastered}/${active}`,
  };
}

/**
 * Nauka / Powtórka / Tryb swobodny: wybór kategorii jak w szkicu – „Czego chcesz się uczyć?”, przycisk „Wszystko”,
 * kreska i kafelki kategorii z paskiem postępu. Każda zakładka ma swój pasek:
 * - Nauka: fiszki, które trafiły do Powtórki / wszystkie (fiolet + szary), kategoria w całości w Powtórce = „Nauczone ✓”,
 * - Powtórka: powtórzone dziś / do powtórzenia dziś (zielony + szary), kategorie bez powtórek na dziś są ukryte,
 *   a gdy wszystko powtórzone – napis „Wszystko powtórzone” i kot,
 * - Tryb swobodny: nauczone / w Powtórce / w Nauce / nowe.
 * Kliknięcie kafelka z podkategoriami schodzi poziom niżej, kafelek bez podkategorii od razu zaczyna sesję.
 */
export default function CategoryBrowser({ store, version, mode, level, onLevel, onStart, filter, children, onManage }: Props) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [reviewed, setReviewed] = useState<Set<number>>(new Set());
  const [priorities, setPriorities] = useState<number[]>(DEFAULT_SETTINGS.learnPriorities);
  const today = toDay();

  useEffect(() => {
    Promise.all([
      store.listCards(),
      store.listCategories(),
      mode === "review" ? store.reviewedTodayIds(today) : Promise.resolve(new Set<number>()),
      store.getSettings(),
    ]).then(([c, k, r, s]) => {
      setCards(c);
      setCats(k);
      setReviewed(r);
      setPriorities(s.learnPriorities);
    });
  }, [store, version, mode, today]);

  // Poziom, którego już nie ma (np. kategoria usunięta na innym urządzeniu) → najwyższy.
  useEffect(() => {
    if (cards && level !== null && !cats.some((c) => c.uid === level)) onLevel(null);
  }, [cards, cats, level, onLevel]);

  const { all, tiles } = useMemo(() => {
    if (!cards) return { all: null, tiles: [] as Tile[] };
    const active = cards.filter((c) => !c.suspended && (!filter || filter(c)));
    const pick = (sel: CatSel) => {
      const m = selectionMatcher(cats, sel);
      return active.filter((c) => m(c.category));
    };
    const stats = (list: Card[]) => statsFor(mode, list, today, reviewed, priorities);
    let tiles: Tile[] = childrenOf(cats, level).map((c, i) => ({
      sel: c.uid,
      name: c.name,
      n: i + 1,
      hasChildren: childrenOf(cats, c.uid).length > 0,
      ...stats(pick(c.uid)),
    }));
    if (level === null && cats.length > 0) {
      const none = pick(UNCATEGORIZED);
      if (none.length > 0) tiles.push({ sel: UNCATEGORIZED, name: UNCATEGORIZED_NAME, n: null, hasChildren: false, ...stats(none) });
    }
    // Powtórka: kategorie w całości powtórzone albo bez fiszek w Powtórce nie są pokazywane.
    if (mode === "review") tiles = tiles.filter((t) => t.count > 0);
    return { all: stats(pick(level ?? ALL)), tiles };
  }, [cards, cats, level, mode, today, reviewed, filter, priorities]);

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
  const review = mode === "review";
  const path = pathOf(cats, level);
  const title = level === null ? MODE_TITLE[mode] : path[path.length - 1]?.name ?? "";
  const unit = (n: number) => (learn ? `${n} do nauki` : review ? `${n} do powtórki` : fiszek(n));
  const allDone = review && all.count === 0;
  const doneToday = all.segments[0].n;

  if (cards.length === 0) {
    return (
      <div className="empty">
        <h1>{MODE_NAME[mode]}</h1>
        <p className="muted">Nie masz jeszcze fiszek. Dodaj je w zakładce „Dodaj fiszki”.</p>
      </div>
    );
  }

  return (
    <div className="cat-browser">
      <div className="cat-crumbs">
        <span className="cat-mode">{MODE_NAME[mode]}</span>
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

      {allDone ? (
        <div className="all-done">
          {level !== null && (
            <button className="cat-up" onClick={() => onLevel(path[path.length - 2]?.uid ?? null)} title="Poziom wyżej (Esc)" aria-label="Poziom wyżej"><Icon name="back" /></button>
          )}
          <Mascot />
          <h1>Wszystko powtórzone</h1>
          <p className="muted">
            {doneToday > 0
              ? `Dziś ${plural(doneToday, "powtórzona", "powtórzone", "powtórzonych")} ${fiszek(doneToday)}. Kolejne powtórki pojawią się w następnych dniach.`
              : "Na dziś nie ma nic do powtórki. Kolejne powtórki pojawią się w następnych dniach."}
          </p>
        </div>
      ) : (
        <>
          <div className="cat-head">
            {level !== null && (
              <button className="cat-up" onClick={() => onLevel(path[path.length - 2]?.uid ?? null)} title="Poziom wyżej (Esc)" aria-label="Poziom wyżej"><Icon name="back" /></button>
            )}
            <h1>{title}</h1>
          </div>

          <div className="cat-all">
            <button className="primary big cat-all-btn" disabled={all.count === 0} onClick={() => onStart(level ?? ALL)}>
              Wszystko
              <span className="cat-all-count">{all.count > 0
                  ? unit(all.count)
                  : learn && all.learned
                    ? "wszystko nauczone ✓"
                    : all.noneWithPriority
                      ? "brak fiszek z wybranymi priorytetami"
                      : "brak fiszek"}</span>
            </button>
            <ProgressBar segments={all.segments} />
          </div>

          <hr className="cat-sep" />

          {tiles.length > 0 ? (
            <div className="cat-grid">
              {tiles.map((t) => (
                <button
                  key={t.sel}
                  className={`cat-tile${t.sel === UNCATEGORIZED ? " uncategorized" : ""}${t.learned ? " learned" : ""}`}
                  disabled={t.count === 0 && !t.hasChildren}
                  onClick={() => (t.hasChildren ? onLevel(t.sel) : onStart(t.sel))}
                  title={t.hasChildren ? "Pokaż podkategorie" : learn ? (t.learned ? "Wszystkie fiszki tej kategorii są już w Powtórce" : "Ucz się tej kategorii") : review ? "Powtórz tę kategorię" : "Przeglądaj tę kategorię"}
                >
                  <span className="cat-tile-top">
                    {t.n !== null && <span className="cat-n">{t.n}</span>}
                    <span className="cat-name">{t.name}</span>
                    {!t.learned && <span className="cat-go" aria-hidden="true"><Icon name={t.hasChildren ? "chevron" : "play"} /></span>}
                  </span>
                  <ProgressBar segments={t.segments} />
                  {t.learned ? (
                    <span className="cat-meta small cat-learned">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      Nauczone <span className="muted">· <span className="meta-long">{t.meta}</span><span className="meta-short">{t.short}</span></span>
                    </span>
                  ) : (
                    <span className="cat-meta muted small"><span className="meta-long">{t.meta}</span><span className="meta-short">{t.short}</span></span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <p className="muted small cat-hint">
              {cats.length === 0
                ? "Nie masz jeszcze kategorii. Utworzysz je w zakładce „Fiszki” (przycisk „Kategorie”) albo przy imporcie z AI – wtedy wybierzesz tu, z jakiej dziedziny się uczyć."
                : review
                  ? "Pozostałe kategorie są już powtórzone."
                  : "Ta kategoria nie ma podkategorii."}
              {onManage && cats.length === 0 && <> <button className="link" onClick={onManage}>Utwórz kategorie</button></>}
            </p>
          )}

          <div className="cat-legend muted small">
            {mode === "practice" ? (
              <>
                <span title={`Kolejna powtórka za ${MASTERED_DAYS}+ dni`}><i className="m-dot m-mastered" />nauczone ({MASTERED_DAYS}+ dni)</span>
                <span><i className="m-dot m-violet-deep" />w Powtórce</span>
                <span><i className="m-dot m-violet" />w Nauce</span>
                <span><i className="m-dot m-new" />nowe</span>
              </>
            ) : (
              all.segments.map((s) => (
                <span key={s.cls}><i className={`m-dot ${s.cls}`} />{s.label}</span>
              ))
            )}
            {learn && tiles.length > 1 && <span className="cat-order-note hint-text">Kategorie są w kolejności nauki: najpierw wcześniejsze, w środku wg priorytetu (P1 najpierw).</span>}
          </div>
        </>
      )}

      {children}
    </div>
  );
}

export function ProgressBar({ segments }: { segments: Segment[] }) {
  const total = segments.reduce((s, x) => s + x.n, 0);
  const tip = segments.map((s) => `${s.label} ${s.n}`).join(" · ");
  return (
    <span className="cat-bar" title={tip} aria-label={tip}>
      {total > 0 && segments.map((s) => s.n > 0 && <i key={s.cls} className={s.cls} style={{ flex: s.n }} />)}
    </span>
  );
}
