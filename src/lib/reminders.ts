/**
 * Powiadomienia o nauce (tylko Android). Ten plik nic nie wysyła – na podstawie stanu fiszek i ustawień
 * wylicza listę powiadomień na najbliższe dni. Aplikacja planuje je w systemie (notify.ts) przy starcie,
 * po każdej zmianie i przy przejściu w tło, więc treść („23 fiszki do powtórki”) jest zawsze aktualna,
 * a przypomnienia o rzeczach już zrobionych dziś (powtórki, seria, Nauka) po prostu znikają.
 *
 * Rodzaje:
 *  - codzienne przypomnienie o wybranej godzinie z liczbą powtórek na ten dzień,
 *  - ratowanie serii wieczorem, jeśli dzień nie jest jeszcze zaliczony,
 *  - nowe fiszki w Nauce (2 godziny po przypomnieniu, jeśli tego dnia nie było jeszcze Nauki),
 *  - podsumowanie tygodnia w niedzielę.
 * Cisza nocna: powiadomienie, które wypadłoby w ciszy, przesuwa się na jej koniec (rano)
 * albo na pół godziny przed jej początkiem (wieczorem) – zawsze w tym samym dniu.
 */
import { addDays, DayString, parseDay } from "./dates";

export type ReminderKind = "daily" | "streak" | "newCards" | "weekly";

export interface ReminderPrefs {
  /** Główny przełącznik. */
  enabled: boolean;
  /** Godzina codziennego przypomnienia „HH:MM”. */
  time: string;
  daily: boolean;
  streak: boolean;
  newCards: boolean;
  weekly: boolean;
  /** Cisza nocna „HH:MM”–„HH:MM” (może przechodzić przez północ). */
  quietFrom: string;
  quietTo: string;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  enabled: true,
  time: "18:00",
  daily: true,
  streak: true,
  newCards: true,
  weekly: true,
  quietFrom: "22:00",
  quietTo: "08:00",
};

/** Ratowanie serii – stała pora wieczorem. */
export const STREAK_TIME = "21:00";
/** Podsumowanie tygodnia – niedziela o tej porze. */
export const WEEKLY_TIME = "19:00";
/** Nowe fiszki – tyle godzin po codziennym przypomnieniu. */
export const NEW_CARDS_OFFSET_H = 2;
/** Na ile dni naprzód planujemy (jeśli aplikacja długo nie będzie otwierana). */
export const HORIZON_DAYS = 14;

const BASE: Record<ReminderKind, number> = { daily: 1000, newCards: 2000, streak: 3000, weekly: 4000 };
/** Wszystkie identyfikatory, jakich używamy – do odwołania starych przed zaplanowaniem nowych. */
export const ALL_REMINDER_IDS: number[] = [
  ...Array.from({ length: HORIZON_DAYS }, (_, d) => BASE.daily + d),
  ...Array.from({ length: HORIZON_DAYS }, (_, d) => BASE.newCards + d),
  BASE.streak, BASE.streak + 1,
  BASE.weekly, BASE.weekly + 1,
];

/** Stan potrzebny do wyliczenia powiadomień (zbierany z bazy w notify.ts). */
export interface ReminderFacts {
  today: DayString;
  /** Terminy aktywnych fiszek w Powtórce. */
  reviewDue: DayString[];
  /** Średni czas na fiszkę (s). */
  perCard: number;
  /** Nowe (jeszcze nieoceniane) fiszki w Nauce w pierwszej kategorii z kolejki nauki. */
  newCards: { count: number; category: string | null } | null;
  /** Czy dziś była już Nauka (choć jedna ocena). */
  learnedToday: boolean;
  /** Seria: dni z rzędu (do dziś albo do wczoraj) i czy dzisiejszy dzień jest zaliczony. */
  streak: number;
  studiedToday: boolean;
  /** Bieżący tydzień (od poniedziałku): nauczone fiszki, liczba ocen i ich średnia. */
  week: { learned: number; ratings: number; avg: number | null };
}

export interface PlannedReminder {
  id: number;
  kind: ReminderKind;
  at: Date;
  title: string;
  body: string;
}

// ───────────── Pomocnicze ─────────────

/** „HH:MM” → minuty od północy (błędny zapis → null). */
export function parseTime(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

function at(day: DayString, minutes: number): Date {
  const d = parseDay(day);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
}

/** Czy minuta doby wypada w ciszy nocnej [from, to). */
export function inQuiet(min: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? min >= from && min < to : min >= from || min < to;
}

/**
 * Przesuwa porę poza ciszę nocną w obrębie tego samego dnia: rano na koniec ciszy,
 * wieczorem na 30 min przed jej początkiem.
 */
export function outOfQuiet(min: number, from: number, to: number): number {
  if (!inQuiet(min, from, to)) return min;
  // Cisza przez północ (np. 22–8): przed północą → przed 22:00, po północy → 8:00.
  if (from > to) return min >= from ? Math.max(0, from - 30) : to;
  // Cisza w środku doby (np. 13–15): bliżej końca → koniec, inaczej przed początkiem.
  return to < 24 * 60 && to - min <= min - from ? to : Math.max(0, from - 30);
}

/** Polska odmiana liczebników: 1 fiszka, 2–4 fiszki, 5+ fiszek (12–14 też „fiszek”). */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const t = n % 10;
  const h = n % 100;
  return t >= 2 && t <= 4 && (h < 12 || h > 14) ? few : many;
}

function duration(n: number, perCard: number): string {
  const min = Math.max(1, Math.round((n * perCard) / 60));
  if (min < 60) return `${min} ${plural(min, "minutę", "minuty", "minut")}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} ${plural(h, "godzinę", "godziny", "godzin")}`;
}

function hoursLeft(t: Date): string {
  const h = Math.floor((24 * 60 - minutesOf(t)) / 60);
  if (h < 1) return "została niecała godzina";
  if (h === 1) return "została 1 godzina";
  return `${plural(h, "", "zostały", "zostało")} ${h} ${plural(h, "godzina", "godziny", "godzin")}`;
}

const fmtAvg = (a: number) => a.toFixed(1).replace(".", ",");

// ───────────── Teksty ─────────────

export function dailyText(n: number, perCard: number, isToday: boolean): { title: string; body: string } {
  const when = isToday ? "dziś " : "";
  return {
    title: "Czas na powtórkę",
    body: `Masz ${when}${n} ${plural(n, "fiszkę", "fiszki", "fiszek")} do powtórki. To zajmie około ${duration(n, perCard)}.`,
  };
}

export function newCardsText(n: number, category: string | null): { title: string; body: string } {
  const verb = plural(n, "Czeka", "Czekają", "Czeka");
  const what = plural(n, "nowa fiszka", "nowe fiszki", "nowych fiszek");
  return { title: "Nowe fiszki w Nauce", body: `${verb} na Ciebie ${n} ${what}${category ? ` z kategorii ${category}` : ""}.` };
}

export function streakText(days: number, t: Date): { title: string; body: string } {
  return {
    title: "Ratuj serię 🔥",
    body: `Twoja seria trwa już ${days} ${plural(days, "dzień", "dni", "dni")}. Nie przerywaj jej, ${hoursLeft(t)}!`,
  };
}

export function weeklyText(w: ReminderFacts["week"]): { title: string; body: string } {
  if (w.ratings === 0 && w.learned === 0) {
    return { title: "Podsumowanie tygodnia", body: "W tym tygodniu nie było nauki. Nowy tydzień, nowy start!" };
  }
  const parts = [`nauczone fiszki: ${w.learned}`];
  if (w.avg !== null) parts.push(`średnia ocen: ${fmtAvg(w.avg)}★`);
  parts.push(`${w.ratings} ${plural(w.ratings, "ocena", "oceny", "ocen")}`);
  return { title: "Podsumowanie tygodnia", body: `W tym tygodniu ${parts.join(", ")}.` };
}

// ───────────── Plan ─────────────

/** Powiadomienia do zaplanowania (posortowane wg czasu), tylko z przyszłości. */
export function planReminders(f: ReminderFacts, prefs: ReminderPrefs, now: Date = new Date()): PlannedReminder[] {
  if (!prefs.enabled) return [];
  const out: PlannedReminder[] = [];
  const qFrom = parseTime(prefs.quietFrom) ?? 0;
  const qTo = parseTime(prefs.quietTo) ?? 0;
  const base = parseTime(prefs.time) ?? parseTime(DEFAULT_REMINDER_PREFS.time)!;
  const when = (day: DayString, min: number) => at(day, outOfQuiet(min, qFrom, qTo));
  // Bez powiadomień „na już” – co najmniej minuta zapasu.
  const future = (t: Date) => t.getTime() > now.getTime() + 60_000;
  const push = (kind: ReminderKind, id: number, t: Date, text: { title: string; body: string }) => {
    if (future(t)) out.push({ id, kind, at: t, ...text });
  };
  const today = f.today;

  for (let d = 0; d < HORIZON_DAYS; d++) {
    const day = addDays(today, d);
    if (prefs.daily) {
      // Bez nauki do tego dnia zaległości się sumują: wszystko z terminem najpóźniej tego dnia.
      const n = f.reviewDue.filter((x) => x <= day).length;
      if (n > 0) push("daily", BASE.daily + d, when(day, base), dailyText(n, f.perCard, true));
    }
    if (prefs.newCards && f.newCards && f.newCards.count > 0 && !(d === 0 && f.learnedToday)) {
      const min = Math.min(base + NEW_CARDS_OFFSET_H * 60, 23 * 60 + 30);
      push("newCards", BASE.newCards + d, when(day, min), newCardsText(f.newCards.count, f.newCards.category));
    }
  }

  if (prefs.streak) {
    const st = parseTime(STREAK_TIME)!;
    if (!f.studiedToday && f.streak > 0) {
      const t = when(today, st);
      push("streak", BASE.streak, t, streakText(f.streak, t));
    } else if (f.studiedToday && f.streak > 0) {
      // Jutro seria przetrwa tylko z jutrzejszą nauką; nauka jutro i tak przeplanuje powiadomienia.
      const t = when(addDays(today, 1), st);
      push("streak", BASE.streak + 1, t, streakText(f.streak, t));
    }
  }

  if (prefs.weekly) {
    const dow = parseDay(today).getDay(); // 0 = niedziela
    const sunday = addDays(today, (7 - dow) % 7);
    const wt = parseTime(WEEKLY_TIME)!;
    let t = when(sunday, wt);
    let week = f.week;
    let id = BASE.weekly;
    if (!future(t)) {
      // Niedziela już po podsumowaniu – następne za tydzień, za nowy (na razie pusty) tydzień.
      t = when(addDays(sunday, 7), wt);
      week = { learned: 0, ratings: 0, avg: null };
      id = BASE.weekly + 1;
    }
    push("weekly", id, t, weeklyText(week));
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

// ───────────── Ustawienia (na tym urządzeniu) ─────────────

const KEY = "fiszki-powiadomienia";

export function loadReminderPrefs(): ReminderPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_REMINDER_PREFS, ...JSON.parse(raw) };
  } catch {
    /* brak localStorage albo uszkodzony wpis */
  }
  return { ...DEFAULT_REMINDER_PREFS };
}

export function saveReminderPrefs(p: ReminderPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignorujemy */
  }
}
