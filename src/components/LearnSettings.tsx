import { IconText } from "./Icon";
import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, Settings, Store } from "../lib/db";
import { MAX_RETENTION, MIN_RETENTION } from "../lib/scheduler";
import { clampPoolSize, MAX_POOL_SIZE, MIN_POOL_SIZE, STREAK_NEW_MAX } from "../lib/learn";

/** Ustawienia nauki (zwinięte pod kafelkami w zakładce Nauka): pula, wpisywanie odpowiedzi, skuteczność FSRS. */
export default function LearnSettings({ store }: { store: Store }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [poolText, setPoolText] = useState("");

  useEffect(() => {
    store.getSettings().then((s) => {
      setSettings(s);
      setPoolText(String(s.poolSize));
    });
  }, [store]);

  if (!settings) return null;

  const save = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...(s ?? DEFAULT_SETTINGS), ...patch }));
    store.saveSettings(patch);
  };
  const retentionPct = Math.round(settings.retention * 100);

  return (
    <details className="panel learn-settings settings-fold">
      <summary><IconText icon="settings">Ustawienia nauki</IconText></summary>
      <div className="retention pool-size">
        <span>Fiszek naraz w puli</span>
        <input
          type="number"
          className="new-limit-input"
          min={MIN_POOL_SIZE}
          max={MAX_POOL_SIZE}
          value={poolText}
          aria-label="Wielkość puli Nauki"
          onChange={(e) => setPoolText(e.target.value)}
          onBlur={() => {
            const n = clampPoolSize(Number(poolText));
            setPoolText(String(n));
            save({ poolSize: n });
          }}
        />
      </div>
      <p className="muted small">
        Ile fiszek ćwiczysz jednocześnie w Nauce ({MIN_POOL_SIZE}–{MAX_POOL_SIZE}, domyślnie 20). Gdy fiszka zbierze 3 oceny ≥4★ z rzędu,
        przechodzi do Powtórki, a na jej miejsce wchodzi następna z kolejki. Bez dziennego limitu – dzień do serii zalicza
        komplet powtórek albo {STREAK_NEW_MAX} nauczonych fiszek.
      </p>

      <label className="check normal">
        <input type="checkbox" checked={settings.typeAnswer} onChange={(e) => save({ typeAnswer: e.target.checked })} />
        Wpisuj odpowiedź przed odsłonięciem
      </label>
      <p className="muted small">Po odsłonięciu zobaczysz swoją odpowiedź obok poprawnej. Ocenę gwiazdkami nadal wybierasz sam.</p>

      <div className="retention">
        <span>Docelowa skuteczność</span>
        <input
          type="range"
          min={Math.round(MIN_RETENTION * 100)}
          max={Math.round(MAX_RETENTION * 100)}
          step={1}
          value={retentionPct}
          aria-label="Docelowa skuteczność"
          onChange={(e) => save({ retention: Number(e.target.value) / 100 })}
        />
        <b>{retentionPct}%</b>
        <button
          className="link"
          style={{ visibility: retentionPct === 90 ? "hidden" : "visible" }}
          aria-hidden={retentionPct === 90}
          tabIndex={retentionPct === 90 ? -1 : 0}
          onClick={() => save({ retention: 0.9 })}
        >
          przywróć 90%
        </button>
      </div>
      <p className="muted small">
        FSRS planuje powtórkę na moment, gdy szansa, że jeszcze pamiętasz fiszkę, spadnie do {retentionPct}%.
        Wyżej = krótsze odstępy i więcej powtórek, niżej = mniej pracy, ale częściej zapomnisz. Zmiana działa od następnej oceny.
      </p>
    </details>
  );
}
