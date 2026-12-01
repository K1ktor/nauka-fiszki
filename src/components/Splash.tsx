import { useEffect } from "react";
import { reducedMotion } from "../lib/juice";
import Mascot from "./Mascot";

/** Co aplikacja jeszcze robi przy starcie (kolejne kroki ekranu ładowania). */
export type BootStage = "db" | "account" | "sync" | "ready";

const STAGES: Record<BootStage, { label: string; progress: number }> = {
  db: { label: "Otwieram Twoje fiszki…", progress: 0.2 },
  account: { label: "Sprawdzam konto…", progress: 0.5 },
  sync: { label: "Synchronizuję z chmurą…", progress: 0.75 },
  ready: { label: "Gotowe!", progress: 1 },
};

/** Czas animacji wyjścia (musi pasować do .splash.leaving w juice.css). */
const LEAVE_MS = 550;

interface Props {
  stage: BootStage;
  /** Wszystko gotowe – ekran znika, a po animacji wywołuje `onGone`. */
  leaving: boolean;
  onGone: () => void;
}

/**
 * Ekran ładowania przy starcie: logo aplikacji (stos fiszek z gwiazdką) składa się z animacji,
 * pod spodem pasek postępu i opis bieżącego kroku. Leży nad aplikacją, aż baza, konto i pierwsza
 * synchronizacja będą gotowe. Kolory tła i tekstu biorą się z motywu; ruch – tylko w juice.css.
 */
export default function Splash({ stage, leaving, onGone }: Props) {
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onGone, reducedMotion() ? 0 : LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving, onGone]);

  const s = STAGES[stage];
  return (
    <div className={leaving ? "splash leaving" : "splash"} role="status" aria-live="polite" aria-busy={!leaving}>
      <div className="splash-glow" aria-hidden="true" />
      <div className="splash-inner">
        <svg className="splash-logo" viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <linearGradient id="splash-tile" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#6d64f5" />
              <stop offset="1" stopColor="#4338ca" />
            </linearGradient>
            <clipPath id="splash-clip">
              <rect x="4" y="4" width="112" height="112" rx="28" />
            </clipPath>
          </defs>
          <g className="splash-tile">
            <rect x="4" y="4" width="112" height="112" rx="28" fill="url(#splash-tile)" />
            <g clipPath="url(#splash-clip)">
              <rect className="splash-shine" x="-60" y="-20" width="34" height="170" fill="#fff" opacity="0.18" transform="rotate(25 0 0)" />
            </g>
          </g>
          <g className="splash-card back">
            <rect x="40" y="30" width="56" height="44" rx="7" fill="#c9c6fb" />
          </g>
          <g className="splash-card front">
            <rect x="26" y="44" width="60" height="44" rx="7" fill="#fff" />
            <path
              className="splash-star"
              d="M56 52.5l4.6 9.4 10.3 1.5-7.45 7.27 1.76 10.26L56 76.1l-9.21 4.83 1.76-10.26-7.45-7.27 10.3-1.5z"
              fill="#f5a524"
            />
          </g>
        </svg>
        <div className="splash-name">
          {"Fiszki".split("").map((ch, i) => (
            <span key={i} style={{ animationDelay: `${0.45 + i * 0.05}s` }}>
              {ch}
            </span>
          ))}
        </div>
        <div className="splash-kot" aria-hidden="true">
          <Mascot pose="peek" size={5.5} title="" />
        </div>
        <div className="splash-bar" aria-hidden="true">
          <div className="splash-bar-fill" style={{ transform: `scaleX(${s.progress})` }} />
        </div>
        <div key={stage} className="splash-label">
          {s.label}
        </div>
      </div>
    </div>
  );
}
