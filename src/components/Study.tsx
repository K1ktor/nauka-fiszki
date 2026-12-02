import { ALL, CatSel } from "../lib/categories";
import Icon from "./Icon";
import { useCallback, useEffect, useState } from "react";
import { Card, DEFAULT_SETTINGS, Settings, Store } from "../lib/db";
import { formatInterval, toDay } from "../lib/dates";
import { backToLearn as sendsBackToLearn } from "../lib/learn";
import { previewIntervals, STAR_LABELS, Stars } from "../lib/scheduler";
import TypedAnswer from "./TypedAnswer";
import { sfx, sfxForStars } from "../lib/sounds";
import Burst from "./Burst";
import { settle } from "../lib/juice";
import RichText from "./RichText";

/** Krótka chwila na „wyrzucenie” ocenionej fiszki, zanim wjedzie następna. */
const LEAVE_MS = 260;

interface Props {
  store: Store;
  tags: string[];
  /** Filtr kategorii (z podkategoriami); domyślnie wszystko. */
  sel?: CatSel;
  onChange: () => void;
  onDone: () => void;
}

export default function Study({ store, tags, sel = ALL, onChange, onDone }: Props) {
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [hover, setHover] = useState<Stars | null>(null);
  const [ratings, setRatings] = useState<Stars[]>([]);
  const [backToLearn, setBackToLearn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [typed, setTyped] = useState("");
  // Animacja: oceniona fiszka wylatuje (w prawo przy 2–5★, w dół przy 1★ – wraca do Nauki).
  const [leaving, setLeaving] = useState<Stars | null>(null);
  const today = toDay();

  useEffect(() => {
    store.getSettings().then(setSettings);
    store.dueReviews(today, tags, sel).then((c) => setQueue(c));
  }, [store, today, tags, sel]);

  const card = queue?.[index];

  const finished = !!queue && queue.length > 0 && !card;
  useEffect(() => {
    if (finished) sfx("koniec_sesji");
  }, [finished]);

  const rate = useCallback(
    async (stars: Stars) => {
      if (!card || !revealed || busy) return;
      setBusy(true);
      setLeaving(stars);
      sfxForStars(stars);
      const [res] = await Promise.all([
        store.rateReview(card, stars, today).then(async (r) => {
          await store.markStreakDay(today);
          return r;
        }),
        settle(LEAVE_MS),
      ]);
      setRatings((r) => [...r, stars]);
      if (res.backToLearn) setBackToLearn((n) => n + 1);
      setRevealed(false);
      setTyped("");
      setHover(null);
      setLeaving(null);
      setIndex((i) => i + 1);
      setBusy(false);
      onChange();
    },
    [card, revealed, busy, store, today, onChange],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDone();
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
  }, [revealed, busy, rate, onDone]);

  if (!queue) return null;

  if (queue.length === 0) {
    return (
      <div className="empty">
        <h1>Brak powtórek na dziś</h1>
        <p className="muted">Wszystko powtórzone{tags.length ? ` w tagach: ${tags.map((t) => "#" + t).join(", ")}` : sel !== ALL ? " w tej kategorii" : ""}. Nowe fiszki czekają w Nauce.</p>
        <button className="primary" onClick={onDone}>Wróć</button>
      </div>
    );
  }

  if (!card) {
    const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    return (
      <div className="empty">
        <Burst burstKey="done" />
        <h1>Powtórka zakończona!</h1>
        <p>Powtórzone fiszki: <b>{ratings.length}</b> · średnia ocena: <b>{avg.toFixed(1)} ★</b></p>
        {backToLearn > 0 && (
          <p className="muted">{backToLearn} {backToLearn === 1 ? "fiszka wróciła" : "fiszek wróciło"} do Nauki (ocena 1★).</p>
        )}
        <div className="dist">
          {([5, 4, 3, 2, 1] as Stars[]).map((s) => (
            <div key={s}>
              {"★".repeat(s)} <span className="muted">× {ratings.filter((r) => r === s).length}</span>
            </div>
          ))}
        </div>
        <button className="primary" onClick={onDone}>Wróć do panelu</button>
      </div>
    );
  }

  const preview = previewIntervals(card, today, settings.retention);
  const shown = hover ?? 0;

  return (
    <div className="study">
      <div className="study-top">
        <button className="cat-up study-back" onClick={onDone} title="Wróć (Esc)" aria-label="Wróć"><Icon name="back" /></button>
        <div className="progress">
          <div className="progress-bar" style={{ width: `${(index / queue.length) * 100}%` }} />
        </div>
        <span className="study-count">{index + 1}/{queue.length}</span>
      </div>
      <div className="study-meta muted">
        <span className="meta-extra">Powtórka</span>
        <span className="meta-tags">{card.tags.map((t) => "#" + t).join(" ")}</span>
        <span className="meta-extra">{card.lastReviewed ? `ostatnio: ${card.lastReviewed}` : ""}</span>
      </div>

      <div key={index} className={`flashcard${revealed ? " revealed" : ""}${leaving ? (sendsBackToLearn(leaving) ? " leave-down" : " leave-right") : ""}`}>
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
          <div className={leaving ? "stars picked" : "stars"} onMouseLeave={() => setHover(null)}>
            {([1, 2, 3, 4, 5] as Stars[]).map((s) => (
              <button
                key={s}
                className={`star ${s <= (leaving || shown) ? "on" : ""}${leaving && s <= leaving ? " hit" : ""}`}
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
                <b>{STAR_LABELS[hover]}</b> · {sendsBackToLearn(hover) ? <>wraca do <b>Nauki</b></> : <>następna powtórka <b>{formatInterval(preview[hover])}</b></>}
              </>
            ) : (
              <span className="muted hint-text">Kliknij gwiazdkę<span className="keys-only"> lub naciśnij 1–5</span></span>
            )}
          </div>
          <div className="rating-legend muted">
            {([1, 2, 3, 4, 5] as Stars[]).map((s) => (
              <span key={s}>{s}★ {sendsBackToLearn(s) ? "do Nauki" : formatInterval(preview[s])}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
