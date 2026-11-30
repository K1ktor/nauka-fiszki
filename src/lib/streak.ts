import { addDays, DayString } from "./dates";

export interface StreakInfo {
  /** Bieżąca seria dni z rzędu (dziś lub wczoraj musi być dniem nauki). */
  current: number;
  /** Najdłuższa seria w historii. */
  best: number;
  /** Czy dziś już była nauka. */
  studiedToday: boolean;
}

/** Oblicza serię na podstawie listy dni, w których była co najmniej jedna powtórka. */
export function computeStreak(studyDays: DayString[], today: DayString): StreakInfo {
  const days = new Set(studyDays);
  const studiedToday = days.has(today);

  let current = 0;
  let cursor = studiedToday ? today : addDays(today, -1);
  while (days.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  let best = 0;
  for (const d of days) {
    if (days.has(addDays(d, -1))) continue; // nie jest początkiem serii
    let len = 0;
    let c = d;
    while (days.has(c)) {
      len++;
      c = addDays(c, 1);
    }
    best = Math.max(best, len);
  }
  return { current, best, studiedToday };
}

/** Do której godziny (wyłącznie) nocna nauka może jeszcze zaliczyć poprzedni dzień serii. */
export const GRACE_HOUR = 3;

/**
 * Bufor nocny: jeśli jest przed 3:00, a wczorajszy dzień nie jest zaliczony, zwraca wczorajszą datę –
 * nauka do 3:00 liczy się jeszcze do wczoraj. W przeciwnym razie null (liczymy normalnie, do dziś).
 */
export function graceDay(studyDays: Iterable<DayString>, today: DayString, hour: number): DayString | null {
  if (hour >= GRACE_HOUR) return null;
  const yesterday = addDays(today, -1);
  for (const d of studyDays) if (d === yesterday) return null;
  return yesterday;
}

/**
 * Seria widoczna na ekranie Dziś. W buforze nocnym (przed 3:00, wczoraj niezaliczone) liczymy ją tak,
 * jakby wciąż było wczoraj, więc seria nie wygląda na przerwaną. `graceFor` = dzień, który można jeszcze uratować.
 */
export function streakAt(studyDays: DayString[], today: DayString, hour: number): StreakInfo & { graceFor: DayString | null } {
  const grace = graceDay(studyDays, today, hour);
  return { ...computeStreak(studyDays, grace ?? today), graceFor: grace };
}
