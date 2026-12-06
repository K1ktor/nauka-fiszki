/**
 * Planowanie powiadomień w Androidzie (tauri-plugin-notification). Treść liczy reminders.ts,
 * tu tylko zbieramy dane z bazy i przekazujemy listę do systemu. Zaplanowane powiadomienia
 * działają przy zamkniętej aplikacji i po restarcie telefonu.
 */
import { invoke } from "@tauri-apps/api/core";
import { Card, isNew, learnCards, Store } from "./db";
import { effectiveCategory, learnOrder } from "./categories";
import { computeStreak } from "./streak";
import { lastWeeks, secondsPerCard } from "./progress";
import { toDay } from "./dates";
import { isAndroid, isTauri } from "./drivers";
import { ALL_REMINDER_IDS, loadReminderPrefs, PlannedReminder, planReminders, ReminderFacts } from "./reminders";

const CHANNEL = "nauka";
/** Ikona na pasku stanu: res/drawable/ic_stat_fiszki.xml w projekcie Androida. */
const ICON = "ic_stat_fiszki";
const ASKED_KEY = "fiszki-powiadomienia-zapytano";

/** Powiadomienia są tylko w aplikacji na Androida. */
export function remindersSupported(): boolean {
  return isTauri() && isAndroid();
}

/** Czy system pozwala wysyłać powiadomienia (null = jeszcze nie pytano). */
export async function notificationsAllowed(): Promise<boolean | null> {
  return invoke<boolean | null>("plugin:notification|is_permission_granted");
}

/** Pyta o zgodę (Android 13+). Zwraca, czy jest zgoda. */
export async function askNotificationPermission(): Promise<boolean> {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    /* ignorujemy */
  }
  const r = await invoke<string>("plugin:notification|request_permission");
  return r === "granted";
}

function askedBefore(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return true;
  }
}

/** Zbiera z bazy wszystko, czego potrzebuje planReminders. */
export async function reminderFacts(store: Store, now: Date = new Date()): Promise<ReminderFacts> {
  const today = toDay(now);
  const [cards, settings, cats, days, times, learnToday] = await Promise.all([
    store.listCards(),
    store.getSettings(),
    store.listCategories(),
    store.studyDays(),
    store.recentReviewTimes(),
    store.learnRatingsOn(today),
  ]);
  const week = lastWeeks(today, 1)[0];
  const [learned, stars] = await Promise.all([
    store.learnedBetween(week[0], week[6]),
    store.averageStars(week[0], week[6]),
  ]);
  const streak = computeStreak(days, today);
  return {
    today,
    reviewDue: cards.filter((c) => !c.suspended && c.stage === "review").map((c) => c.dueDate),
    perCard: secondsPerCard(times),
    newCards: nextNewCards(cards, cats, settings.learnPriorities),
    learnedToday: learnToday > 0,
    streak: streak.current,
    studiedToday: streak.studiedToday,
    week: { learned, ratings: stars.count, avg: stars.avg },
  };
}

/** Nowe fiszki z kategorii, która jest pierwsza w kolejce Nauki (wg kolejności kategorii i priorytetu). */
function nextNewCards(cards: Card[], cats: Awaited<ReturnType<Store["listCategories"]>>, priorities: number[]): ReminderFacts["newCards"] {
  const known = new Set(cats.map((c) => c.uid));
  const fresh = learnCards(cards, undefined, priorities)
    .filter(isNew)
    .map((c) => ({ ...c, category: effectiveCategory(c.category, known) }))
    .sort(learnOrder(cats));
  if (fresh.length === 0) return null;
  const cat = fresh[0].category;
  return {
    count: fresh.filter((c) => c.category === cat).length,
    category: cat === null ? null : cats.find((c) => c.uid === cat)?.name ?? null,
  };
}

let channelReady = false;

async function ensureChannel(): Promise<void> {
  if (channelReady) return;
  await invoke("plugin:notification|create_channel", {
    id: CHANNEL,
    name: "Przypomnienia o nauce",
    description: "Powtórki na dziś, ratowanie serii, nowe fiszki i podsumowanie tygodnia",
    importance: 3, // domyślna: dźwięk i ikona na pasku
    visibility: 1, // treść widoczna na ekranie blokady
    vibration: true,
    lights: false,
  });
  channelReady = true;
}

/** Zastępuje wszystkie zaplanowane powiadomienia aplikacji nową listą. */
async function replaceScheduled(list: PlannedReminder[]): Promise<void> {
  await invoke("plugin:notification|cancel", { notifications: ALL_REMINDER_IDS });
  if (list.length === 0) return;
  await ensureChannel();
  await invoke("plugin:notification|batch", {
    notifications: list.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      channelId: CHANNEL,
      icon: ICON,
      autoCancel: true,
      schedule: { at: { date: n.at, repeating: false, allowWhileIdle: true } },
    })),
  });
}

let running: Promise<void> | null = null;
let again = false;

/**
 * Przelicza i planuje powiadomienia od nowa (bezpieczne do częstego wołania – wywołania w trakcie
 * zostają złączone w jedno kolejne). Przy pierwszym razie, gdy powiadomienia są włączone, pyta o zgodę.
 */
export function rescheduleReminders(store: Store): Promise<void> {
  if (!remindersSupported()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      try {
        const prefs = loadReminderPrefs();
        let allowed = prefs.enabled ? await notificationsAllowed() : false;
        if (prefs.enabled && allowed !== true && !askedBefore()) allowed = await askNotificationPermission();
        const list = allowed ? planReminders(await reminderFacts(store), prefs) : [];
        await replaceScheduled(list);
      } catch (e) {
        console.warn("Nie udało się zaplanować powiadomień:", e);
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Sygnał z ustawień: przeplanuj powiadomienia (nasłuchuje go App). */
export const REMINDERS_CHANGED = "fiszki-powiadomienia";
export function remindersChanged(): void {
  window.dispatchEvent(new Event(REMINDERS_CHANGED));
}
