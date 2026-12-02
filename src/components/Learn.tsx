import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";
import { Card, DEFAULT_SETTINGS, Settings, Store } from "../lib/db";
import { toDay } from "../lib/dates";
import { insertRandom, LEARN_TARGET, learnStep, requeue, shuffle } from "../lib/learn";
import { ALL, Category, CatSel, pathString, selectionMatcher, UNCATEGORIZED, UNCATEGORIZED_NAME } from "../lib/categories";
import { STAR_LABELS, Stars } from "../lib/scheduler";
import TypedAnswer from "./TypedAnswer";
import Burst from "./Burst";
import { settle } from "../lib/juice";
import { sfx, sfxForStars } from "../lib/sounds";
import RichText from "./RichText";

interface Props {
  store: Store;
  /** Wybrana kategoria (z podkategoriami) albo wszystko. */
  sel: CatSel;
  onChange: () => void;
  onDone: () => void;
  onBack: () => void;
}

/** Ile ms fiszka zostaje na ekranie po ocenie, żeby było widać wypełnione kółko. */
const SETTLE_MS = 450;
/** Dłużej, gdy fiszka przechodzi do Powtórki – żeby wybrzmiała animacja. */
const GRADUATE_MS = 750;

type Fx = "gain" | "lose" | "grad" | null;

/** Polska odmiana: 1 fiszka, 2–4 fiszki, 5+ fiszek. */
function fiszek(n: number): string {
  if (n === 1) return "fiszkę";
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? "fiszki" : "fiszek";
}

function hint(card: Card, stars: Stars): string {
  const step = learnStep(card.learnStreak, stars);
  if (step.graduated) {
    return "przechodzi do Powtórki · pierwsza powtórka jutro";
  }
  if (stars <= 2) return card.learnStreak > 0 ? "kółka od nowa · wraca za chwilę" : "wraca za chwilę";
  if (stars === 3) return "kółka bez zmian · wraca trochę później";
  return "+1 kółko · wraca najpóźniej";
}

/** Tryb Nauka: aktywna pula fiszek, każda potrzebuje 3 ocen ≥4★ z rzędu, żeby przejść do Powtórki. */
export default function Learn({ store, sel, onChange, onDone, onBack }: Props) {
  const today = toDay();
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [hover, setHover] = useState<Stars | null>(null);
  const [busy, setBusy] = useState(false);
  const [learned, setLearned] = useState(0);
  const [cats, setCats] = useState<Category[]>([]);
  // Postęp wybranej kategorii: nauczone / wszystkie (pasek u góry).
  const [scope, setScope] = useState({ done: 0, total: 0 });
  const [sessionLearned, setSessionLearned] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number>();
  // Animacje: efekt na fiszce po ocenie, kliknięta gwiazdka, licznik wejść fiszek i nauczonych (konfetti).
  const [fx, setFx] = useState<Fx>(null);
  const [picked, setPicked] = useState(0);
  const [turn, setTurn] = useState(0);
  const [grads, setGrads] = useState(0);

  useEffect(() => {
    (async () => {
      const [s, pool, n, all, k] = await Promise.all([
        store.getSettings(), store.learnPool(sel), store.learnedToday(today), store.listCards(), store.listCategories(),
      ]);
      const inSel = selectionMatcher(k, sel);
      const mine = all.filter((c) => !c.suspended && inSel(c.category));
      setSettings(s);
      setCats(k);
      setScope({ done: mine.filter((c) => c.stage === "review").length, total: mine.length });
      setQueue(shuffle(pool));
      setLearned(n);
    })();
  }, [store, sel, today]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const card = queue?.[0];

  // Dźwięk końca sesji (odkrycie odpowiedzi jest bez dźwięku).
  const finished = !!queue && !card && sessionLearned > 0;
  useEffect(() => {
    if (finished) sfx("koniec_sesji");
  }, [finished]);

  const flash = (text: string) => {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  };

  const rate = useCallback(
    async (stars: Stars, knowIt = false) => {
      if (!card || !queue || busy) return;
      if (!knowIt && !revealed) return;
      setBusy(true);
      setPicked(knowIt ? 0 : stars);
      const res = await store.rateLearn(card, stars, today, knowIt);
      const effect: Fx = res.graduated ? "grad" : res.streak > card.learnStreak ? "gain" : res.streak < card.learnStreak ? "lose" : null;
      setFx(effect);
      // Dźwięk razem z animacją kółek/gwiazdek, a nie po pauzie.
      if (res.graduated) sfx("nauczona");
      else sfxForStars(stars);
      if (res.graduated) setGrads((g) => g + 1);
      // Pokaż wypełnione kółka na tej samej fiszce, zanim przejdziemy dalej.
      setQueue((q) => (q ? [{ ...q[0], learnStreak: res.streak }, ...q.slice(1)] : q));
      setRevealed(true);
      await settle(res.graduated ? GRADUATE_MS : SETTLE_MS);

      let next: Card[];
      if (res.graduated) {
        // Przesuwane okno: na miejsce nauczonej fiszki wchodzi kolejna (w losowe miejsce kolejki).
        next = queue.slice(1);
        const pool = await store.learnPool(sel);
        const known = new Set(queue.map((c) => c.id));
        for (const c of pool) if (!known.has(c.id)) next = insertRandom(next, c);
        setLearned((n) => n + 1);
        setScope((p) => ({ ...p, done: p.done + 1 }));
        setSessionLearned((x) => x + 1);
        flash("Nauczona! Pierwsza powtórka jutro.");
        await store.markStreakDay(today);
      } else {
        next = requeue([{ ...card, learnStreak: res.streak }, ...queue.slice(1)], stars);
      }
      setQueue(next);
      setRevealed(false);
      setTyped("");
      setHover(null);
      setFx(null);
      setPicked(0);
      setTurn((t) => t + 1);
      setBusy(false);
      onChange();
    },
    [card, queue, busy, revealed, store, today, sel, onChange],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onBack();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.key === " " || e.key === "Enter") && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && !busy && ["1", "2", "3", "4", "5"].includes(e.key)) {
        rate(Number(e.key) as Stars);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealed, busy, rate, onBack]);

  if (!queue) return null;

  const selName = sel === ALL ? "" : sel === UNCATEGORIZED ? UNCATEGORIZED_NAME : pathString(cats, sel).replace(/\//g, " › ");
  const tagNote = selName ? ` w kategorii „${selName}”` : "";

  if (!card) {
    return (
      <div className="empty">
        {sessionLearned > 0 ? (
          <>
            <Burst burstKey="done" />
            <h1>Wszystko nauczone!</h1>
            <p className="muted">W tej sesji do Powtórki przeszło {sessionLearned} {fiszek(sessionLearned)}{tagNote}. Nie ma już nowych fiszek w Nauce.</p>
          </>
        ) : (
          <>
            <h1>Brak fiszek do nauki</h1>
            <p className="muted">Wszystkie fiszki{tagNote} są już w Powtórce. Dodaj nowe albo wybierz inne tagi.</p>
          </>
        )}
        <div className="start-row">
          <button className="primary" onClick={onDone}>Wróć do panelu</button>
          <button onClick={onBack}>Wybierz inną kategorię</button>
        </div>
      </div>
    );
  }

  const shown = hover ?? 0;
  const cardPath = card.category ? pathString(cats, card.category).replace(/\//g, " › ") : "";

  return (
    <div className="study">
      <div className="study-top">
        <button className="cat-up study-back" onClick={onBack} title="Wróć do wyboru kategorii (Esc)" aria-label="Wróć do wyboru kategorii"><Icon name="back" /></button>
        <div className="progress" title={`Nauczone ${scope.done} z ${scope.total}${tagNote}`}>
          <div className="progress-bar learn" style={{ width: `${scope.total ? Math.min(100, (scope.done / scope.total) * 100) : 0}%` }} />
        </div>
        <span className="study-count" title="Fiszki w Powtórce / wszystkie">{scope.done}/{scope.total}</span>
      </div>
      <div className="study-meta muted">
        <span className="meta-extra">Nauka · w puli {queue.length}</span>
        <span className="meta-path">{cardPath || selName}{card.priority !== 3 ? ` · P${card.priority}` : ""}<span className="meta-tags"> {card.tags.map((t) => "#" + t).join(" ")}</span></span>
        <span className="meta-extra">nauczone dziś {learned}</span>
      </div>

      <div key={turn} className={`flashcard learn-card${revealed ? " revealed" : ""}${fx ? ` fx-${fx}` : ""}`}>
        <div className={fx === "lose" ? "circles shake" : "circles"} title={`${card.learnStreak} z ${LEARN_TARGET} – trzy oceny ≥4★ z rzędu przenoszą fiszkę do Powtórki`} aria-label={`Seria ${card.learnStreak} z ${LEARN_TARGET}`}>
          {Array.from({ length: LEARN_TARGET }, (_, i) => (
            <span
              key={i}
              className={`circle${i < card.learnStreak ? " on" : ""}${(fx === "gain" && i === card.learnStreak - 1) || fx === "grad" ? " pop" : ""}`}
              style={{ "--i": i } as React.CSSProperties}
            />
          ))}
        </div>
        <div className="side-label">Pytanie</div>
        <div className="q"><RichText text={card.question} /></div>
        {settings.typeAnswer && !revealed && (
          <input
            key={card.id}
            className="type-answer"
            autoFocus
            placeholder="Wpisz odpowiedź i naciśnij Enter"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setRevealed(true);
              }
            }}
          />
        )}
        {revealed && (
          <>
            <hr />
            {settings.typeAnswer && <TypedAnswer typed={typed} answer={card.answer} />}
            <div className="side-label">Odpowiedź</div>
            <div className="a"><RichText text={card.answer} /></div>
          </>
        )}
      </div>

      {!revealed ? (
        <button className="primary big reveal" onClick={() => setRevealed(true)}>
          Pokaż odpowiedź <kbd>{settings.typeAnswer ? "Enter" : "Spacja"}</kbd>
        </button>
      ) : (
        <div className="rating">
          <div className="rating-q">Jak dobrze znasz odpowiedź?</div>
          <div className={picked ? "stars picked" : "stars"} onMouseLeave={() => setHover(null)}>
            {([1, 2, 3, 4, 5] as Stars[]).map((s) => (
              <button
                key={s}
                className={`star ${s <= (picked || shown) ? "on" : ""}${s <= picked ? " hit" : ""}`}
                style={{ "--i": s } as React.CSSProperties}
                onMouseEnter={() => setHover(s)}
                onFocus={() => setHover(s)}
                onClick={() => rate(s)}
                disabled={busy}
                aria-label={`${s} gwiazdek: ${STAR_LABELS[s]}`}
              >
                ★
              </button>
            ))}
          </div>
          <div className="rating-hint">
            {hover ? (
              <>
                <b>{STAR_LABELS[hover]}</b> · {hint(card, hover)}
              </>
            ) : (
              <span className="muted hint-text">Kliknij gwiazdkę<span className="keys-only"> lub naciśnij 1–5</span> · 4–5★ wypełnia kółko</span>
            )}
          </div>
        </div>
      )}
      <div className="know-row">
        <button className="link" onClick={() => rate(5, true)} disabled={busy}>
          <Icon name="check" /> To już umiem
        </button>
        <span className="muted small hint-text">od razu do Powtórki (pierwsza jutro)</span>
      </div>

      {/* Portal: rodzic ekranu ma animację (transform), która psułaby position: fixed. */}
      {grads > 0 && <Burst burstKey={grads} size="small" y={30} count={18} />}
      {toast && createPortal(<div className="toast">{toast}</div>, document.body)}

    </div>
  );
}
