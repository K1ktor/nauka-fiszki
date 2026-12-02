import { ALL, CatSel } from "../lib/categories";
import Icon from "./Icon";
import { useEffect, useState } from "react";
import { Card, StarFilter, Store } from "../lib/db";
import TypedAnswer from "./TypedAnswer";
import Burst from "./Burst";
import { sfx } from "../lib/sounds";
import RichText from "./RichText";

interface Props {
  store: Store;
  tags: string[];
  /** Kategoria (z podkategoriami) albo wszystko. */
  sel?: CatSel;
  shuffle: boolean;
  stars: StarFilter;
  onBack: () => void;
}

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Nauka bez oceny: przeglądanie fiszek bez wpływu na terminy powtórek i statystyki. */
export default function Practice({ store, tags, sel = ALL, shuffle, stars, onBack }: Props) {
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [round, setRound] = useState(0);
  const [typeAnswer, setTypeAnswer] = useState(false);
  const [typed, setTyped] = useState("");
  // Kierunek animacji: „Poprzednia” wjeżdża z lewej.
  const [back, setBack] = useState(false);

  useEffect(() => {
    store.getSettings().then((s) => setTypeAnswer(s.typeAnswer));
  }, [store]);

  useEffect(() => {
    store.practiceCards(tags, stars, sel).then((c) => {
      setQueue(shuffle ? shuffled(c) : c);
      setIndex(0);
      setRevealed(false);
    });
  }, [store, tags, sel, shuffle, stars, round]);

  const card = queue?.[index];

  const finished = !!queue && queue.length > 0 && !card;
  useEffect(() => {
    if (finished) sfx("koniec_sesji");
  }, [finished]);
  const next = () => {
    setRevealed(false);
    setTyped("");
    setBack(false);
    setIndex((i) => i + 1);
  };
  const prev = () => {
    setRevealed(false);
    setTyped("");
    setBack(true);
    setIndex((i) => Math.max(0, i - 1));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!revealed) setRevealed(true);
        else next();
      } else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, revealed]);

  if (!queue) return null;

  if (!card) {
    return (
      <div className="empty">
        <Burst burstKey={`done-${round}`} />
        <h1>Przejrzano wszystkie fiszki</h1>
        <p className="muted">
          {queue.length} fiszek{tags.length ? ` z tagów ${tags.map((t) => "#" + t).join(", ")}` : ""}
          {stars.below !== null ? ` ze średnią poniżej ${stars.below.toLocaleString("pl-PL")}★` : ""}. Bez wpływu na terminy powtórek.
        </p>
        <div className="start-row">
          <button className="primary" onClick={() => setRound((r) => r + 1)}>Jeszcze raz</button>
          <button onClick={onBack}>Wybierz inne tagi</button>
        </div>
      </div>
    );
  }

  return (
    <div className="study">
      <div className="study-top">
        <button className="cat-up study-back" onClick={onBack} title="Zakończ" aria-label="Zakończ"><Icon name="back" /></button>
        <div className="progress">
          <div className="progress-bar free" style={{ width: `${(index / queue.length) * 100}%` }} />
        </div>
        <span className="study-count">{index + 1}/{queue.length}</span>
      </div>
      <div className="study-meta muted">
        <span className="meta-extra">Tryb swobodny</span>
        <span className="meta-tags">{card.tags.map((t) => "#" + t).join(" ")}</span>
        <span>{card.avgStars !== null ? `śr. ${card.avgStars.toLocaleString("pl-PL", { maximumFractionDigits: 1 })}★` : ""}</span>
      </div>

      <div key={`${round}-${index}`} className={`flashcard${revealed ? " revealed" : ""}${back ? " from-left" : ""}`}>
        <div className="side-label">Pytanie</div>
        <div className="q"><RichText text={card.question} /></div>
        {typeAnswer && !revealed && (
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
            {typeAnswer && <TypedAnswer typed={typed} answer={card.answer} />}
            <div className="side-label">Odpowiedź</div>
            <div className="a"><RichText text={card.answer} /></div>
          </>
        )}
      </div>

      <div className="practice-nav">
        <button className="nav-step" onClick={prev} disabled={index === 0} aria-label="Poprzednia"><Icon name="back" /><span className="step-label">Poprzednia</span></button>
        {!revealed ? (
          <button className="primary big" onClick={() => setRevealed(true)}>
            Pokaż odpowiedź <kbd>Spacja</kbd>
          </button>
        ) : (
          <button className="primary big" onClick={next}>
            Następna <kbd>Spacja</kbd>
          </button>
        )}
        <button className="nav-step" onClick={next} aria-label="Pomiń"><span className="step-label">Pomiń</span><Icon name="forward" /></button>
      </div>
    </div>
  );
}
