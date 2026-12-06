import { useEffect, useState } from "react";
import Icon from "./Icon";
import { loadReminderPrefs, ReminderPrefs, saveReminderPrefs, STREAK_TIME, WEEKLY_TIME, NEW_CARDS_OFFSET_H, parseTime } from "../lib/reminders";
import { askNotificationPermission, notificationsAllowed, remindersChanged } from "../lib/notify";

const TYPES: { key: "daily" | "streak" | "newCards" | "weekly"; label: string; hint: (p: ReminderPrefs) => string }[] = [
  { key: "daily", label: "Powtórki na dziś", hint: (p) => `o ${p.time}, z liczbą fiszek` },
  { key: "streak", label: "Ratowanie serii", hint: () => `o ${STREAK_TIME}, jeśli dzień nie jest zaliczony` },
  { key: "newCards", label: "Nowe fiszki w Nauce", hint: (p) => `o ${plusHours(p.time, NEW_CARDS_OFFSET_H)}, jeśli nie było Nauki` },
  { key: "weekly", label: "Podsumowanie tygodnia", hint: () => `w niedzielę o ${WEEKLY_TIME}` },
];

function plusHours(time: string, h: number): string {
  const m = Math.min((parseTime(time) ?? 18 * 60) + h * 60, 23 * 60 + 30);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Ustawienia powiadomień w menu (tylko Android): przełącznik, godzina, rodzaje i cisza nocna. */
export default function ReminderSettings() {
  const [prefs, setPrefs] = useState<ReminderPrefs>(loadReminderPrefs);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    notificationsAllowed().then(setAllowed).catch(() => setAllowed(null));
  }, []);

  const save = (patch: Partial<ReminderPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveReminderPrefs(next);
    remindersChanged();
  };

  const toggle = async () => {
    if (prefs.enabled) return save({ enabled: false });
    let ok = allowed === true;
    if (!ok) {
      ok = await askNotificationPermission().catch(() => false);
      setAllowed(ok);
    }
    save({ enabled: true });
    if (ok) setOpen(true);
  };

  const on = prefs.enabled;
  const blocked = on && allowed === false;

  return (
    <div className="reminders">
      <label className="sound-switch" title={on ? "Powiadomienia włączone" : "Powiadomienia wyłączone"}>
        <span className="ic-text"><Icon name="bell" /> Powiadomienia</span>
        <input type="checkbox" role="switch" checked={on} onChange={toggle} aria-label="Powiadomienia" />
        <span className={on ? "switch-track on" : "switch-track"} aria-hidden="true"><span className="switch-knob" /></span>
      </label>
      {blocked && (
        <p className="reminders-warn">Telefon blokuje powiadomienia Fiszek. Zezwól na nie w Ustawieniach Androida → Aplikacje → Fiszki.</p>
      )}
      {on && (
        <details className="reminders-more" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary>Ustawienia powiadomień</summary>
          <label className="reminders-row">
            <span>Przypomnienie o</span>
            <input type="time" value={prefs.time} onChange={(e) => e.target.value && save({ time: e.target.value })} aria-label="Godzina przypomnienia" />
          </label>
          {TYPES.map((t) => (
            <label key={t.key} className="check normal reminders-type">
              <input type="checkbox" checked={prefs[t.key]} onChange={(e) => save({ [t.key]: e.target.checked })} />
              <span>
                {t.label}
                <small className="muted">{t.hint(prefs)}</small>
              </span>
            </label>
          ))}
          <div className="reminders-row">
            <span>Cisza nocna</span>
            <span className="reminders-quiet">
              <input type="time" value={prefs.quietFrom} onChange={(e) => e.target.value && save({ quietFrom: e.target.value })} aria-label="Cisza nocna od" />
              –
              <input type="time" value={prefs.quietTo} onChange={(e) => e.target.value && save({ quietTo: e.target.value })} aria-label="Cisza nocna do" />
            </span>
          </div>
        </details>
      )}
    </div>
  );
}
