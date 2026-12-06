import { addDays, DayString, diffDays, toDay } from "./dates";
import { ExportCard, ParsedCard, normalizeTag } from "./csv";
import {
  ALL, Category, CategoryRecord, CatSel, childrenOf, clampPriority, DEFAULT_PRIORITY, descendants, ImportPlan, learnOrder, parsePriorities, PRIORITIES,
  normalizeName, normalizeTree, pathString, PLAN_ROOT, PlanRef, selectionMatcher,
} from "./categories";
import { isMastered, type ReviewRow } from "./progress";
import { graceDay } from "./streak";
import { clampRetention, DEFAULT_RETENTION, replay, SchedulingState, Stars, initialState, review } from "./scheduler";
import { clampPoolSize, DEFAULT_POOL_SIZE, backToLearn as sendsBackToLearn, dayCompleted, GRADUATION_INTERVAL, learnStep, Stage, STREAK_NEW_MAX } from "./learn";
import { CardMerge, LocalMeta, MetaMerge, mergeCard, newUid, questionKey, sameCardState, SYNCED_SETTINGS, SyncCard, SyncReview, tombstone } from "./sync";

/** Minimalny interfejs bazy SQL – realizowany przez Tauri (SQLite na dysku) lub sql.js (przeglądarka/testy). */
export interface SqlDriver {
  execute(sql: string, params?: unknown[]): Promise<{ lastInsertId?: number }>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Card extends SchedulingState {
  id: number;
  question: string;
  answer: string;
  tags: string[];
  createdAt: string;
  /** Uśpiona fiszka nie pojawia się w sesjach nauki. */
  suspended: boolean;
  /** Średnia gwiazdek ze wszystkich ocen tej fiszki (null = jeszcze nieoceniona). */
  avgStars: number | null;
  /** Ile razy fiszka została oceniona. */
  ratings: number;
  /** „learn” = tryb Nauka, „review” = tryb Powtórka (terminy wg FSRS). */
  stage: Stage;
  /** Seria ocen ≥4★ z rzędu w Nauce (wypełnione kółka, 0–3). */
  learnStreak: number;
  /** Czy fiszka jest w aktywnej puli Nauki. */
  inPool: boolean;
  /** Kategoria (uid; null = bez kategorii). */
  category: string | null;
  /** Priorytet 1–5 (1 = najważniejszy). */
  priority: number;
}

/** Filtr nauki bez oceny: tylko fiszki ze średnią gwiazdek poniżej progu. */
export interface StarFilter {
  /** Próg (ściśle mniej niż); null = bez filtra. */
  below: number | null;
  /** Czy brać też fiszki, które nie mają jeszcze żadnej oceny. */
  includeUnrated: boolean;
}

export const NO_STAR_FILTER: StarFilter = { below: null, includeUnrated: true };

export function matchesStarFilter(card: Card, f: StarFilter): boolean {
  if (f.below === null) return true;
  if (card.avgStars === null) return f.includeUnrated;
  return card.avgStars < f.below;
}

/** Ustawienia nauki zapisywane w bazie. */
export interface Settings {
  /** Docelowa skuteczność FSRS (0.7–0.99). */
  retention: number;
  /** Czy wpisywać odpowiedź przed odsłonięciem. */
  typeAnswer: boolean;
  /** Ile fiszek naraz jest w aktywnej puli Nauki. */
  poolSize: number;
  /** Priorytety (1–5) fiszek pokazywanych w Nauce; domyślnie wszystkie. */
  learnPriorities: number[];
}

export const DEFAULT_SETTINGS: Settings = {
  retention: DEFAULT_RETENTION, typeAnswer: false, poolSize: DEFAULT_POOL_SIZE, learnPriorities: [...PRIORITIES],
};

export function isNew(card: Card): boolean {
  return card.lastReviewed === null;
}

const inTags = (c: Card, tags: string[]) => tags.length === 0 || c.tags.some((t) => tags.includes(t));

/** Filtr kategorii: czy kategoria fiszki należy do wyboru (domyślnie wszystko). */
export type CatMatch = (category: string | null) => boolean;
const anyCat: CatMatch = () => true;

/** Kolejka Powtórki: fiszki z etapu „review” z terminem na dziś lub zaległe, najstarsze terminy najpierw. */
export function reviewQueue(cards: Card[], today: DayString, tags: string[] = [], inCat: CatMatch = anyCat): Card[] {
  return cards
    .filter((c) => !c.suspended && c.stage === "review" && c.dueDate <= today && inTags(c, tags) && inCat(c.category))
    .sort((a, b) => (a.dueDate === b.dueDate ? a.id - b.id : a.dueDate < b.dueDate ? -1 : 1));
}

/** Aktywne fiszki w trybie Nauka (z wybranej kategorii i z zaznaczonymi priorytetami). */
export function learnCards(cards: Card[], inCat: CatMatch = anyCat, priorities?: readonly number[]): Card[] {
  return cards.filter((c) => !c.suspended && c.stage === "learn" && inCat(c.category) && (!priorities || priorities.includes(c.priority)));
}

/**
 * Przesuwane okno puli: fiszki już w puli (z wybranej kategorii) + kolejne fiszki z Nauki w kolejności nauki
 * (kolejność kategorii w drzewie, potem priorytet), aż pula osiągnie `size`. Zwraca identyfikatory do dopisania.
 */
export function poolAdditions(cards: Card[], cats: Category[], sel: CatSel, size: number, priorities?: readonly number[]): number[] {
  const learn = learnCards(cards, selectionMatcher(cats, sel), priorities);
  const have = learn.filter((c) => c.inPool).length;
  if (have >= size) return [];
  return learn.filter((c) => !c.inPool).sort(learnOrder(cats)).slice(0, size - have).map((c) => c.id);
}

/**
 * Podział fiszek na opanowane / w nauce / do nauki – paski postępu kategorii.
 * Ta sama definicja co na ekranie Dziś (computeProgress): opanowana = kolejna powtórka za 21+ dni,
 * w nauce = już oceniana, ale z krótszym odstępem, do nauki = jeszcze ani razu nieoceniana.
 */
export interface CatProgress {
  done: number;
  learning: number;
  todo: number;
  /** Ile z nich ma dziś Powtórkę. */
  due: number;
}

export function catProgress(cards: Card[], today: DayString): CatProgress {
  const p: CatProgress = { done: 0, learning: 0, todo: 0, due: 0 };
  for (const c of cards) {
    if (c.suspended) continue;
    if (c.stage === "review" && c.dueDate <= today) p.due++;
    if (c.lastReviewed === null) p.todo++;
    else if (isMastered(c.interval, c.lastReviewed)) p.done++;
    else p.learning++;
  }
  return p;
}

/**
 * Pasek kafelka w Powtórce: powtórzone dziś / do powtórzenia dziś (zielony i szary).
 * „Powtórzone” = fiszki ocenione dziś w Powtórce (także te, które po 1★ wróciły do Nauki).
 */
export interface ReviewTodayProgress {
  done: number;
  left: number;
}

export function reviewTodayProgress(cards: Card[], reviewedToday: Set<number>, today: DayString): ReviewTodayProgress {
  let done = 0;
  let left = 0;
  for (const c of cards) {
    if (c.suspended) continue;
    if (reviewedToday.has(c.id)) done++;
    else if (c.stage === "review" && c.dueDate <= today) left++;
  }
  return { done, left };
}

/** Pasek kafelka w Nauce: fiszki, które trafiły już do Powtórki / wszystkie fiszki (fioletowy i szary). */
export interface LearnProgress {
  inReview: number;
  total: number;
}

export function learnProgress(cards: Card[]): LearnProgress {
  let inReview = 0;
  let total = 0;
  for (const c of cards) {
    if (c.suspended) continue;
    total++;
    if (c.stage === "review") inReview++;
  }
  return { inReview, total };
}

/**
 * Pasek kafelka w trybie swobodnym, 4 kolory: nauczone (kolejna powtórka za 21+ dni, zielony),
 * w Powtórce (ciemny fiolet), w Nauce – już oceniane (fiolet), nowe – jeszcze nieoceniane (szary).
 */
export interface StageProgress {
  mastered: number;
  review: number;
  learning: number;
  fresh: number;
}

export function stageProgress(cards: Card[]): StageProgress {
  const p: StageProgress = { mastered: 0, review: 0, learning: 0, fresh: 0 };
  for (const c of cards) {
    if (c.suspended) continue;
    if (isMastered(c.interval, c.lastReviewed)) p.mastered++;
    else if (c.stage === "review") p.review++;
    else if (c.lastReviewed !== null) p.learning++;
    else p.fresh++;
  }
  return p;
}

export interface TagInfo {
  name: string;
  count: number;
  due: number;
}

export interface ImportResult {
  added: number;
  duplicates: number;
  /** Identyfikatory dodanych fiszek, w kolejności wejścia. */
  ids: number[];
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    repetitions INTEGER NOT NULL DEFAULT 0,
    interval INTEGER NOT NULL DEFAULT 0,
    ease REAL NOT NULL DEFAULT 2.5,
    due_date TEXT NOT NULL,
    last_reviewed TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(due_date)`,
  `CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  )`,
  `CREATE TABLE IF NOT EXISTS card_tags (
    card_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY (card_id, tag_id)
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL,
    stars INTEGER NOT NULL,
    review_day TEXT NOT NULL,
    reviewed_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reviews_day ON reviews(review_day)`,
  `CREATE INDEX IF NOT EXISTS idx_reviews_card ON reviews(card_id)`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS streak_days (
    day TEXT PRIMARY KEY
  )`,
  // Usunięte fiszki czekające na wysłanie do chmury (tylko gdy baza jest połączona z kontem).
  `CREATE TABLE IF NOT EXISTS sync_deleted (
    uid TEXT PRIMARY KEY,
    deleted_at TEXT NOT NULL
  )`,
  // 0.13.0: drzewo kategorii. Usunięte kategorie zostają z deleted = 1 (nagrobek do synchronizacji).
  `CREATE TABLE IF NOT EXISTS categories (
    uid TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parent TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
];

interface CardRow {
  id: number;
  question: string;
  answer: string;
  repetitions: number;
  interval: number;
  stability: number | null;
  difficulty: number | null;
  lapses: number | null;
  due_date: string;
  last_reviewed: string | null;
  created_at: string;
  suspended: number;
  tags: string | null;
  avg_stars: number | null;
  ratings: number;
  stage: string | null;
  learn_streak: number | null;
  in_pool: number | null;
  learned_day?: string | null;
  uid?: string;
  updated_at?: string | null;
  category?: string | null;
  priority?: number | null;
}

interface CategoryRow {
  uid: string;
  name: string;
  parent: string | null;
  position: number;
  updated_at: string;
  deleted: number;
}

const now = () => new Date().toISOString();

export class Store {
  /** Wywoływane po każdej lokalnej zmianie, którą trzeba wysłać do chmury. */
  onLocalChange: (() => void) | null = null;

  constructor(private db: SqlDriver) {}

  private changed(): void {
    this.onLocalChange?.();
  }

  /** Oznacza fiszki jako zmienione lokalnie (do wysłania przy synchronizacji). */
  private async touch(ids: number[]): Promise<void> {
    const t = now();
    for (const id of ids) await this.db.execute(`UPDATE cards SET updated_at = $1, dirty = 1 WHERE id = $2`, [t, id]);
    if (ids.length > 0) this.changed();
  }

  private async putSetting(k: string, v: string | null): Promise<void> {
    if (v === null) await this.db.execute(`DELETE FROM settings WHERE key = $1`, [k]);
    else await this.db.execute(`INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [k, v]);
  }

  private async getSetting(k: string): Promise<string | null> {
    const r = await this.db.select<{ value: string }>(`SELECT value FROM settings WHERE key = $1`, [k]);
    return r[0]?.value ?? null;
  }

  async init(): Promise<void> {
    for (const stmt of SCHEMA) await this.db.execute(stmt);
    // Migracje dla baz utworzonych przez starsze wersje.
    const cols = await this.db.select<{ name: string }>(`PRAGMA table_info(cards)`);
    if (!cols.some((c) => c.name === "suspended")) {
      await this.db.execute(`ALTER TABLE cards ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0`);
    }
    // 0.5.0: FSRS – stabilność, trudność i liczba zapomnień.
    if (!cols.some((c) => c.name === "stability")) {
      await this.db.execute(`ALTER TABLE cards ADD COLUMN stability REAL`);
      await this.db.execute(`ALTER TABLE cards ADD COLUMN difficulty REAL`);
      await this.db.execute(`ALTER TABLE cards ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0`);
    }
    await this.migrateToFsrs();
    // 0.9.0: tryby Nauka / Powtórka.
    if (!cols.some((c) => c.name === "stage")) await this.migrateToStages();
    // 0.11.0: synchronizacja z chmurą – stały identyfikator, czas zmiany i znacznik „do wysłania”.
    if (!cols.some((c) => c.name === "uid")) {
      await this.db.execute(`ALTER TABLE cards ADD COLUMN uid TEXT`);
      await this.db.execute(`ALTER TABLE cards ADD COLUMN updated_at TEXT`);
      await this.db.execute(`ALTER TABLE cards ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1`);
      await this.db.execute(`ALTER TABLE reviews ADD COLUMN uid TEXT`);
    }
    await this.db.execute(`UPDATE cards SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL`);
    await this.db.execute(`UPDATE cards SET updated_at = created_at WHERE updated_at IS NULL`);
    await this.db.execute(`UPDATE reviews SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL`);
    await this.db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_cards_uid ON cards(uid)`);
    await this.db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_uid ON reviews(uid)`);
    // 0.13.0: kategoria i priorytet fiszki. Dotychczasowe fiszki trafiają do „Bez kategorii” z priorytetem P3,
    // tagi zostają tagami. Dzienny limit nowych fiszek znika (zostaje tylko pula).
    if (!cols.some((c) => c.name === "category")) {
      await this.db.execute(`ALTER TABLE cards ADD COLUMN category TEXT`);
      await this.db.execute(`ALTER TABLE cards ADD COLUMN priority INTEGER NOT NULL DEFAULT ${DEFAULT_PRIORITY}`);
      await this.db.execute(`DELETE FROM settings WHERE key = 'newPerDay'`);
    }
    // 0.15.1: oceny z Nauki nie wpływają na FSRS – przeliczamy stan fiszek ocenianych wcześniej w Nauce.
    if ((await this.getSetting("fsrs_review_only")) === null) {
      await this.migrateFsrsReviewOnly();
      await this.putSetting("fsrs_review_only", "1");
    }
  }

  /**
   * Do 0.15.0 oceny z Nauki zmieniały stan FSRS, więc np. 3× 5★ w Nauce dawało pierwszą Powtórkę za ~90 dni.
   * Dla fiszek z ocenami w Nauce odtwarzamy stan FSRS tylko z ocen w Powtórce. Termin zmieniamy tylko wtedy,
   * gdy ostatnia ocena była w Powtórce (po wyjściu z Nauki termin to i tak „jutro” i zostaje).
   */
  private async migrateFsrsReviewOnly(): Promise<void> {
    const pending = await this.db.select<{ id: number; created_at: string; stage: string; due_date: string }>(
      `SELECT id, created_at, stage, due_date FROM cards
       WHERE EXISTS (SELECT 1 FROM reviews r WHERE r.card_id = cards.id AND r.mode = 'learn')`,
    );
    if (pending.length === 0) return;
    const { retention } = await this.getSettings();
    const changed: number[] = [];
    for (const c of pending) {
      const hist = await this.db.select<{ stars: number; review_day: string; mode: string | null }>(
        `SELECT stars, review_day, mode FROM reviews WHERE card_id = $1 ORDER BY reviewed_at, id`,
        [c.id],
      );
      const rev = hist.filter((h) => h.mode !== "learn");
      const st = replay(
        rev.map((h) => ({ day: h.review_day, stars: Number(h.stars) as Stars })),
        toDay(new Date(c.created_at)),
        retention,
      );
      const lastIsReview = hist.length > 0 && hist[hist.length - 1].mode !== "learn";
      if (c.stage === "review" && lastIsReview) {
        await this.db.execute(
          `UPDATE cards SET stability = $1, difficulty = $2, repetitions = $3, lapses = $4, interval = $5, due_date = $6
           WHERE id = $7`,
          [st.stability, st.difficulty, st.repetitions, st.lapses, st.interval, st.dueDate, c.id],
        );
      } else {
        await this.db.execute(
          `UPDATE cards SET stability = $1, difficulty = $2, repetitions = $3, lapses = $4 WHERE id = $5`,
          [st.stability, st.difficulty, st.repetitions, st.lapses, c.id],
        );
      }
      changed.push(c.id);
    }
    await this.touch(changed);
  }

  /**
   * Podział na Naukę i Powtórkę: fiszki, których ostatnia ocena to ≥4★, idą do Powtórki (z dotychczasowym
   * terminem FSRS), reszta do Nauki. Dotychczasowe dni nauki zostają w serii.
   */
  private async migrateToStages(): Promise<void> {
    await this.db.execute(`ALTER TABLE cards ADD COLUMN stage TEXT NOT NULL DEFAULT 'learn'`);
    await this.db.execute(`ALTER TABLE cards ADD COLUMN learn_streak INTEGER NOT NULL DEFAULT 0`);
    await this.db.execute(`ALTER TABLE cards ADD COLUMN in_pool INTEGER NOT NULL DEFAULT 0`);
    await this.db.execute(`ALTER TABLE cards ADD COLUMN learned_day TEXT`);
    const rcols = await this.db.select<{ name: string }>(`PRAGMA table_info(reviews)`);
    if (!rcols.some((c) => c.name === "mode")) await this.db.execute(`ALTER TABLE reviews ADD COLUMN mode TEXT`);
    await this.db.execute(
      `UPDATE cards SET stage = 'review' WHERE (SELECT r.stars FROM reviews r WHERE r.card_id = cards.id
         ORDER BY r.reviewed_at DESC, r.id DESC LIMIT 1) >= 4`,
    );
    await this.db.execute(`INSERT OR IGNORE INTO streak_days (day) SELECT DISTINCT review_day FROM reviews`);
  }

  /**
   * Fiszki ocenione jeszcze przez SM-2 (mają historię ocen, ale brak stabilności): odtwarzamy ich stan FSRS
   * z całej historii ocen. Termin powtórki nigdy nie jest przyspieszany – bierzemy późniejszy z obecnego
   * i wyliczonego przez FSRS. Idempotentne: dotyczy tylko fiszek bez stabilności.
   */
  private async migrateToFsrs(): Promise<void> {
    const pending = await this.db.select<{ id: number; due_date: string; created_at: string }>(
      `SELECT id, due_date, created_at FROM cards
       WHERE stability IS NULL AND EXISTS (SELECT 1 FROM reviews r WHERE r.card_id = cards.id)`,
    );
    if (pending.length === 0) return;
    const { retention } = await this.getSettings();
    for (const c of pending) {
      const hist = await this.db.select<{ stars: number; review_day: string }>(
        `SELECT stars, review_day FROM reviews WHERE card_id = $1 ORDER BY reviewed_at, id`,
        [c.id],
      );
      const st = replay(
        hist.map((h) => ({ day: h.review_day, stars: Number(h.stars) as Stars })),
        toDay(new Date(c.created_at)),
        retention,
      );
      const due = st.dueDate > c.due_date ? st.dueDate : c.due_date;
      const last = st.lastReviewed!;
      await this.db.execute(
        `UPDATE cards SET stability = $1, difficulty = $2, repetitions = $3, lapses = $4, interval = $5,
                          due_date = $6, last_reviewed = $7 WHERE id = $8`,
        [st.stability, st.difficulty, st.repetitions, st.lapses, Math.max(1, diffDays(last, due)), due, last, c.id],
      );
    }
  }

  async getSettings(): Promise<Settings> {
    const rows = await this.db.select<{ key: string; value: string }>(`SELECT key, value FROM settings`);
    const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      retention: m.retention === undefined ? DEFAULT_SETTINGS.retention : clampRetention(Number(m.retention)),
      typeAnswer: m.typeAnswer === "1",
      poolSize: m.poolSize === undefined ? DEFAULT_POOL_SIZE : clampPoolSize(Number(m.poolSize)),
      learnPriorities: parsePriorities(m.learnPriorities),
    };
  }

  async saveSettings(patch: Partial<Settings>): Promise<void> {
    const put = (k: string, v: string) => this.putSetting(k, v);
    if (patch.retention !== undefined) await put("retention", String(clampRetention(patch.retention)));
    if (patch.typeAnswer !== undefined) await put("typeAnswer", patch.typeAnswer ? "1" : "0");
    if (patch.poolSize !== undefined) await put("poolSize", String(clampPoolSize(patch.poolSize)));
    if (patch.learnPriorities !== undefined) await put("learnPriorities", parsePriorities(patch.learnPriorities.join(",")).join(","));
    await put("settings_updated_at", now());
    this.changed();
  }

  /** Czy pokazać ekran powitalny: tylko przy pierwszym uruchomieniu na pustej bazie. */
  async needsOnboarding(): Promise<boolean> {
    const done = await this.db.select<{ value: string }>(`SELECT value FROM settings WHERE key = 'onboarded'`);
    if (done.length > 0) return false;
    const n = await this.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM cards`);
    if (Number(n[0]?.n ?? 0) > 0) {
      // Dotychczasowy użytkownik z fiszkami – nie pokazujemy mu powitania.
      await this.finishOnboarding("local");
      return false;
    }
    return true;
  }

  /** Rodzaj konta: „google” po zalogowaniu (jeszcze niedostępne), inaczej „local”. */
  async getAccount(): Promise<"local" | "google"> {
    const r = await this.db.select<{ value: string }>(`SELECT value FROM settings WHERE key = 'account'`);
    return r[0]?.value === "google" ? "google" : "local";
  }

  async finishOnboarding(account: "local" | "google"): Promise<void> {
    for (const [k, v] of [["onboarded", "1"], ["account", account]]) {
      await this.db.execute(`INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [k, v]);
    }
  }

  /** Ile fiszek przeszło dziś z Nauki do Powtórki („nauczone dziś”). */
  async learnedToday(today: DayString): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM cards WHERE learned_day = $1`, [today]);
    return Number(r?.n ?? 0);
  }

  /** Ile ocen wystawiono danego dnia w Nauce (powiadomienie o nowych fiszkach znika po dzisiejszej Nauce). */
  async learnRatingsOn(day: DayString): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM reviews WHERE review_day = $1 AND mode = 'learn'`, [day]);
    return Number(r?.n ?? 0);
  }

  /** Ile fiszek przeszło z Nauki do Powtórki w dniach [from, to] (podsumowanie tygodnia). */
  async learnedBetween(from: DayString, to: DayString): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM cards WHERE learned_day >= $1 AND learned_day <= $2`, [from, to]);
    return Number(r?.n ?? 0);
  }

  /** Ile ocen wystawiono dziś w Powtórce. */
  async reviewsDoneToday(today: DayString): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM reviews WHERE review_day = $1 AND mode = 'review'`,
      [today],
    );
    return Number(r?.n ?? 0);
  }

  /** Fiszki ocenione dziś w Powtórce (paski „powtórzone dziś” w zakładce Powtórka). */
  async reviewedTodayIds(today: DayString): Promise<Set<number>> {
    const rows = await this.db.select<{ id: number }>(
      `SELECT DISTINCT card_id AS id FROM reviews WHERE review_day = $1 AND mode = 'review'`,
      [today],
    );
    return new Set(rows.map((r) => Number(r.id)));
  }

  /**
   * Zapisuje dzisiejszy dzień w serii, jeśli spełniony warunek: wszystkie powtórki na dziś zrobione
   * albo nauczone 10 nowych fiszek. Zaliczonego dnia nie cofamy. Zwraca, czy dzisiejszy dzień jest zaliczony.
   *
   * Bufor nocny: przed 3:00, gdy wczoraj nie jest zaliczone, nauka liczy się jeszcze do wczoraj
   * (wczorajsze powtórki i nauka z wczoraj oraz z tej nocy). Gdy wczoraj jest już zaliczone, liczy się normalnie
   * do dziś. Nocna praca, która uratowała wczoraj, nie liczy się drugi raz do dziś.
   */
  async markStreakDay(today: DayString, now: Date = new Date()): Promise<boolean> {
    const yesterday = addDays(today, -1);
    const marked = (await this.db.select<{ day: string }>(
      `SELECT day FROM streak_days WHERE day IN ($1, $2)`,
      [yesterday, today],
    )).map((r) => r.day);
    if (marked.includes(today)) return true;
    const target = STREAK_NEW_MAX;

    // Bufor działa tylko, gdy `today` to faktyczna data (sesja zaczęta przed północą liczy się do swojego dnia).
    const grace = toDay(now) === today ? graceDay(marked, today, now.getHours()) : null;
    if (grace) {
      const [reviewsDone, learned, reviewsLeft] = await Promise.all([
        this.countReviews([grace, today]),
        this.countLearned([grace, today]),
        this.dueLeft(grace),
      ]);
      if (dayCompleted({ reviewsDone, reviewsLeft, learned, target })) {
        await this.db.execute(`INSERT OR IGNORE INTO streak_days (day) VALUES ($1)`, [grace]);
        this.changed();
        // Zapamiętujemy, ile dzisiejszej (nocnej) pracy poszło na wczoraj, by nie liczyć jej drugi raz.
        const [r, l] = await Promise.all([this.countReviews([today]), this.countLearned([today])]);
        await this.db.execute(
          `INSERT INTO settings (key, value) VALUES ('streak_grace', $1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          [JSON.stringify({ day: today, reviews: r, learned: l })],
        );
      }
      return false;
    }

    const [reviewsDone, learned, reviewsLeft, used] = await Promise.all([
      this.countReviews([today]),
      this.countLearned([today]),
      this.dueLeft(today),
      this.graceUsed(today),
    ]);
    const ok = dayCompleted({ reviewsDone: reviewsDone - used.reviews, reviewsLeft, learned: learned - used.learned, target });
    if (ok) {
      await this.db.execute(`INSERT OR IGNORE INTO streak_days (day) VALUES ($1)`, [today]);
      this.changed();
    }
    return ok;
  }

  /** Ile pracy z danego dnia zużył bufor nocny na uratowanie poprzedniego dnia. */
  private async graceUsed(today: DayString): Promise<{ reviews: number; learned: number }> {
    const [row] = await this.db.select<{ value: string }>(`SELECT value FROM settings WHERE key = 'streak_grace'`);
    try {
      const g = row ? JSON.parse(row.value) : null;
      if (g?.day === today) return { reviews: Number(g.reviews) || 0, learned: Number(g.learned) || 0 };
    } catch {
      // uszkodzony wpis – ignorujemy
    }
    return { reviews: 0, learned: 0 };
  }

  private async countReviews(days: DayString[]): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM reviews WHERE mode = 'review' AND review_day IN (${days.map((_, i) => `$${i + 1}`).join(", ")})`,
      days,
    );
    return Number(r?.n ?? 0);
  }

  private async countLearned(days: DayString[]): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM cards WHERE learned_day IN (${days.map((_, i) => `$${i + 1}`).join(", ")})`,
      days,
    );
    return Number(r?.n ?? 0);
  }

  /** Ile powtórek zaplanowanych najpóźniej na dany dzień wciąż czeka. */
  private async dueLeft(day: DayString): Promise<number> {
    const [r] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM cards WHERE stage = 'review' AND suspended = 0 AND due_date <= $1`,
      [day],
    );
    return Number(r?.n ?? 0);
  }

  async listCards(): Promise<Card[]> {
    const rows = await this.db.select<CardRow>(
      `SELECT c.*, (SELECT group_concat(t.name, '|') FROM card_tags ct JOIN tags t ON t.id = ct.tag_id
                    WHERE ct.card_id = c.id) AS tags,
              r.avg_stars AS avg_stars, COALESCE(r.n, 0) AS ratings
       FROM cards c
       LEFT JOIN (SELECT card_id, AVG(stars) AS avg_stars, COUNT(*) AS n FROM reviews GROUP BY card_id) r
         ON r.card_id = c.id
       ORDER BY c.id DESC`,
    );
    return rows.map(rowToCard);
  }

  /** Fiszki do Powtórki na dziś (opcjonalnie tylko z wybranych tagów i kategorii). */
  async dueReviews(today: DayString, tags: string[] = [], sel: CatSel = ALL): Promise<Card[]> {
    const cats = sel === ALL ? [] : await this.listCategories();
    return reviewQueue(await this.listCards(), today, tags, selectionMatcher(cats, sel));
  }

  /**
   * Aktywna pula Nauki dla wybranej kategorii: dopełnia ją kolejnymi fiszkami z Nauki (wg kolejności kategorii
   * i priorytetu) do rozmiaru z ustawień (pula zapisuje się w bazie między sesjami) i zwraca fiszki z puli.
   */
  async learnPool(sel: CatSel = ALL): Promise<Card[]> {
    const [{ poolSize, learnPriorities }, cats] = await Promise.all([this.getSettings(), this.listCategories()]);
    let all = await this.listCards();
    // Fiszki z odznaczonym priorytetem zostają w puli, ale są ukryte i nie zajmują w niej miejsca.
    const add = poolAdditions(all, cats, sel, poolSize, learnPriorities);
    if (add.length > 0) {
      for (const id of add) await this.db.execute(`UPDATE cards SET in_pool = 1 WHERE id = $1`, [id]);
      all = await this.listCards();
    }
    return learnCards(all, selectionMatcher(cats, sel), learnPriorities).filter((c) => c.inPool);
  }

  /**
   * Dodaje fiszki. Kategoria (uid) i priorytet z fiszki albo z `defaults`. Fiszka ze stanem FSRS z eksportu
   * trafia do Powtórki z zachowanym terminem (do Nauki tylko, gdy etap w pliku to wprost „Nauka”).
   */
  async addCards(
    cards: (ParsedCard & { category?: string | null })[],
    extraTags: string[] = [],
    today = toDay(),
    defaults: { category?: string | null; priority?: number } = {},
  ): Promise<ImportResult> {
    const existing = new Set(
      (await this.db.select<{ question: string }>(`SELECT question FROM cards`)).map((r) => r.question.toLowerCase()),
    );
    let added = 0;
    let duplicates = 0;
    const ids: number[] = [];
    const init = initialState(today);
    const ease = 2.5; // kolumna po SM-2, nieużywana
    for (const c of cards) {
      const key = c.question.trim().toLowerCase();
      if (existing.has(key)) {
        duplicates++;
        continue;
      }
      existing.add(key);
      const t = now();
      const category = c.category !== undefined ? c.category : defaults.category ?? null;
      const priority = clampPriority(c.priority ?? defaults.priority ?? DEFAULT_PRIORITY);
      const res = await this.db.execute(
        `INSERT INTO cards (question, answer, repetitions, interval, ease, due_date, created_at, uid, updated_at, dirty, category, priority)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11)`,
        [c.question.trim(), c.answer.trim(), init.repetitions, init.interval, ease, init.dueDate, t, newUid(), t, category, priority],
      );
      const id = res.lastInsertId ?? (await this.lastId());
      if (c.state) await this.writeImportedState(id, c.state, today);
      await this.setTags(id, [...c.tags, ...extraTags]);
      ids.push(id);
      added++;
    }
    if (added > 0) this.changed();
    return { added, duplicates, ids };
  }

  /** Stan nauki z importowanego pliku (eksport z aplikacji). */
  private async writeImportedState(id: number, st: NonNullable<ParsedCard["state"]>, today: DayString): Promise<void> {
    const last = st.lastReviewed;
    const hasFsrs = st.dueDate !== null || st.stability !== null || last !== null;
    if (!hasFsrs) {
      await this.db.execute(`UPDATE cards SET learn_streak = $1 WHERE id = $2`, [st.learnStreak, id]);
      return;
    }
    // Brakujące pola uzupełniamy rozsądnie: termin z ostatniej powtórki i stabilności, stabilność z odstępu.
    const ivFromDue = last !== null && st.dueDate !== null ? Math.max(1, diffDays(last, st.dueDate)) : null;
    const stability = st.stability ?? Math.max(1, ivFromDue ?? 1);
    const lastReviewed = last ?? (st.dueDate !== null ? addDays(st.dueDate, -Math.max(1, Math.round(stability))) : today);
    const dueDate = st.dueDate ?? addDays(lastReviewed, Math.max(1, Math.round(stability)));
    const interval = Math.max(1, diffDays(lastReviewed, dueDate));
    const stage: Stage = st.stage === "learn" ? "learn" : "review";
    // Fiszka bez stanu FSRS (w Nauce albo tuż po wyjściu z niej, przed 1. Powtórką) zostaje „świeża” dla FSRS.
    const freshFsrs = st.stability === null && st.difficulty === null &&
      (stage === "learn" || (st.repetitions === 0 && last !== null && st.dueDate !== null && diffDays(last, st.dueDate) <= 1));
    await this.db.execute(
      `UPDATE cards SET repetitions = $1, interval = $2, stability = $3, difficulty = $4, lapses = $5, due_date = $6,
                        last_reviewed = $7, stage = $8, learn_streak = $9 WHERE id = $10`,
      [st.repetitions, stage === "learn" ? 0 : interval, freshFsrs ? null : stability, freshFsrs ? null : st.difficulty ?? 5, st.lapses, stage === "learn" ? today : dueDate,
        lastReviewed, stage, stage === "learn" ? st.learnStreak : 0, id],
    );
  }

  /** Aktywne (nieuśpione) fiszki z wybranych tagów i kategorii – do nauki bez oceny, opcjonalnie tylko te ze słabą średnią. */
  async practiceCards(tags: string[] = [], stars: StarFilter = NO_STAR_FILTER, sel: CatSel = ALL): Promise<Card[]> {
    const all = await this.listCards();
    const inCat = selectionMatcher(sel === ALL ? [] : await this.listCategories(), sel);
    return all.filter(
      (c) => !c.suspended && (tags.length === 0 || c.tags.some((t) => tags.includes(t))) && matchesStarFilter(c, stars) && inCat(c.category),
    );
  }

  async setSuspended(ids: number[], suspended: boolean): Promise<void> {
    for (const id of ids) {
      await this.db.execute(`UPDATE cards SET suspended = $1 WHERE id = $2`, [suspended ? 1 : 0, id]);
    }
    await this.touch(ids);
  }

  async deleteCards(ids: number[]): Promise<void> {
    const linked = (await this.getSetting("sync_uid")) !== null;
    const t = now();
    for (const id of ids) {
      if (linked) {
        await this.db.execute(
          `INSERT OR REPLACE INTO sync_deleted (uid, deleted_at) SELECT uid, $1 FROM cards WHERE id = $2 AND uid IS NOT NULL`,
          [t, id],
        );
      }
      await this.db.execute(`DELETE FROM card_tags WHERE card_id = $1`, [id]);
      await this.db.execute(`DELETE FROM reviews WHERE card_id = $1`, [id]);
      await this.db.execute(`DELETE FROM cards WHERE id = $1`, [id]);
    }
    await this.pruneTags();
    if (ids.length > 0 && linked) this.changed();
  }

  /** Średnia ocen (gwiazdek) w przedziale dni [from, to] włącznie. */
  async averageStars(from: DayString, to: DayString): Promise<{ avg: number | null; count: number }> {
    const [r] = await this.db.select<{ avg: number | null; n: number }>(
      `SELECT AVG(stars) AS avg, COUNT(*) AS n FROM reviews WHERE review_day >= $1 AND review_day <= $2`,
      [from, to],
    );
    return { avg: r?.avg == null ? null : Number(r.avg), count: Number(r?.n ?? 0) };
  }

  async updateCard(
    id: number,
    question: string,
    answer: string,
    tags: string[],
    extra: { category?: string | null; priority?: number } = {},
  ): Promise<void> {
    await this.db.execute(`UPDATE cards SET question = $1, answer = $2 WHERE id = $3`, [question.trim(), answer.trim(), id]);
    if (extra.category !== undefined) await this.db.execute(`UPDATE cards SET category = $1 WHERE id = $2`, [extra.category, id]);
    if (extra.priority !== undefined) await this.db.execute(`UPDATE cards SET priority = $1 WHERE id = $2`, [clampPriority(extra.priority), id]);
    await this.setTags(id, tags);
    await this.touch([id]);
  }

  /** Hurtowe przeniesienie fiszek do kategorii (null = bez kategorii). */
  async setCardsCategory(ids: number[], category: string | null): Promise<void> {
    for (const id of ids) await this.db.execute(`UPDATE cards SET category = $1 WHERE id = $2`, [category, id]);
    await this.touch(ids);
  }

  /** Hurtowe ustawienie priorytetu. */
  async setCardsPriority(ids: number[], priority: number): Promise<void> {
    for (const id of ids) await this.db.execute(`UPDATE cards SET priority = $1 WHERE id = $2`, [clampPriority(priority), id]);
    await this.touch(ids);
  }

  async deleteCard(id: number): Promise<void> {
    await this.deleteCards([id]);
  }

  private async saveRating(card: Card, stars: Stars, today: DayString, mode: Stage): Promise<void> {
    await this.db.execute(
      `INSERT INTO reviews (card_id, stars, review_day, reviewed_at, mode, uid) VALUES ($1, $2, $3, $4, $5, $6)`,
      [card.id, stars, today, now(), mode, newUid()],
    );
    await this.touch([card.id]);
  }

  /**
   * Ocena w Powtórce: FSRS wyznacza kolejny dzień (2★ = jutro, 3★ = krótszy odstęp). Przy 1★ fiszka wraca do Nauki
   * z wyzerowaną serią (od razu do aktywnej puli).
   */
  async rateReview(card: Card, stars: Stars, today = toDay()): Promise<SchedulingState & { backToLearn: boolean }> {
    const { retention } = await this.getSettings();
    const next = review(card, stars, today, retention);
    const backToLearn = sendsBackToLearn(stars);
    await this.db.execute(
      `UPDATE cards SET repetitions = $1, interval = $2, stability = $3, difficulty = $4, lapses = $5,
                        due_date = $6, last_reviewed = $7, stage = $8, learn_streak = 0, in_pool = $9 WHERE id = $10`,
      [next.repetitions, backToLearn ? 0 : next.interval, next.stability, next.difficulty, next.lapses,
        backToLearn ? today : next.dueDate, today, backToLearn ? "learn" : "review", backToLearn ? 1 : 0, card.id],
    );
    await this.saveRating(card, stars, today, "review");
    return { ...next, backToLearn };
  }

  /**
   * Ocena w Nauce: aktualizuje tylko serię kółek. Stan FSRS (stabilność, trudność, liczba powtórek) zostaje
   * nietknięty – oceny z Nauki nie wpływają na odstępy w Powtórce (od 0.15.1). Nowa fiszka wchodzi więc do Powtórki
   * jak świeża karta FSRS, a fiszka wracająca po 1★ – ze stanem z ostatniej Powtórki. Po 3 ocenach ≥4★ z rzędu
   * (albo `knowIt`) fiszka przechodzi do Powtórki – pierwsza powtórka zawsze następnego dnia.
   */
  async rateLearn(card: Card, stars: Stars, today = toDay(), knowIt = false): Promise<{ streak: number; graduated: boolean }> {
    const step = knowIt ? { streak: 3, graduated: true } : learnStep(card.learnStreak, stars);
    if (step.graduated) {
      const iv = GRADUATION_INTERVAL;
      await this.db.execute(
        `UPDATE cards SET interval = $1, due_date = $2, last_reviewed = $3, stage = 'review', learn_streak = 0, in_pool = 0,
                          learned_day = $4 WHERE id = $5`,
        [iv, addDays(today, iv), today, today, card.id],
      );
    } else {
      await this.db.execute(
        `UPDATE cards SET interval = 0, due_date = $1, last_reviewed = $2, learn_streak = $3, in_pool = 1 WHERE id = $4`,
        [today, today, step.streak, card.id],
      );
    }
    await this.saveRating(card, stars, today, "learn");
    return step;
  }

  async listTags(today = toDay()): Promise<TagInfo[]> {
    return this.db.select<TagInfo>(
      `SELECT t.name AS name, COUNT(c.id) AS count,
              SUM(CASE WHEN c.stage = 'review' AND c.due_date <= $1 AND c.suspended = 0 THEN 1 ELSE 0 END) AS due
       FROM tags t JOIN card_tags ct ON ct.tag_id = t.id JOIN cards c ON c.id = ct.card_id
       GROUP BY t.id ORDER BY t.name`,
      [today],
    );
  }

  /** Dni zaliczone do serii (wszystkie powtórki albo dość nowych fiszek). */
  async studyDays(): Promise<DayString[]> {
    const rows = await this.db.select<{ d: string }>(`SELECT day AS d FROM streak_days ORDER BY d`);
    return rows.map((r) => r.d);
  }

  /** Liczba powtórek w każdym dniu (do kalendarza aktywności). */
  async reviewsPerDay(): Promise<Record<DayString, number>> {
    const rows = await this.db.select<{ d: string; n: number }>(
      `SELECT review_day AS d, COUNT(*) AS n FROM reviews GROUP BY review_day`,
    );
    return Object.fromEntries(rows.map((r) => [r.d, Number(r.n)]));
  }

  /** Oceny z Powtórki (do odtworzenia postępu sprzed tygodnia; oceny z Nauki nie wpływają na FSRS). */
  async reviewHistory(): Promise<ReviewRow[]> {
    const rows = await this.db.select<{ card_id: number; review_day: string; stars: number }>(
      `SELECT card_id, review_day, stars FROM reviews WHERE mode IS NULL OR mode <> 'learn' ORDER BY reviewed_at, id`,
    );
    return rows.map((r) => ({ cardId: Number(r.card_id), day: r.review_day, stars: Number(r.stars) as Stars }));
  }

  /** Znaczniki czasu ostatnich ocen (do oszacowania tempa nauki). */
  async recentReviewTimes(limit = 500): Promise<string[]> {
    const rows = await this.db.select<{ t: string }>(
      `SELECT reviewed_at AS t FROM reviews ORDER BY reviewed_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => r.t);
  }

  /** Ile powtórek przypada na kolejne dni (prognoza). Nowe fiszki z Nauki liczone dziś: tyle, ile brakuje do serii dnia. */
  async forecast(today: DayString): Promise<Record<DayString, number>> {
    const rows = await this.db.select<{ d: string; n: number }>(
      `SELECT due_date AS d, COUNT(*) AS n FROM cards WHERE suspended = 0 AND stage = 'review' GROUP BY due_date`,
    );
    const out: Record<DayString, number> = {};
    for (const r of rows) {
      const d = r.d < today ? today : r.d;
      out[d] = (out[d] ?? 0) + Number(r.n);
    }
    const [fresh] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM cards WHERE suspended = 0 AND stage = 'learn'`,
    );
    const remaining = Math.max(0, STREAK_NEW_MAX - (await this.learnedToday(today)));
    const n = Math.min(remaining, Number(fresh?.n ?? 0));
    if (n > 0) out[today] = (out[today] ?? 0) + n;
    return out;
  }

  // ───────────── Kategorie ─────────────

  /** Drzewo kategorii (bez usuniętych). */
  async listCategories(): Promise<Category[]> {
    const rows = await this.db.select<CategoryRow>(`SELECT * FROM categories WHERE deleted = 0`);
    return normalizeTree(rows.map(rowToCategory));
  }

  /** Wszystkie kategorie razem z nagrobkami usuniętych (do synchronizacji). */
  private async categoryRecords(): Promise<CategoryRecord[]> {
    const rows = await this.db.select<CategoryRow>(`SELECT * FROM categories`);
    return rows.map((r) => ({ ...rowToCategory(r), updatedAt: r.updated_at, deleted: Number(r.deleted) === 1 }));
  }

  private async upsertCategory(c: CategoryRecord): Promise<void> {
    await this.db.execute(
      `INSERT INTO categories (uid, name, parent, position, updated_at, deleted) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT(uid) DO UPDATE SET name = excluded.name, parent = excluded.parent, position = excluded.position,
         updated_at = excluded.updated_at, deleted = excluded.deleted`,
      [c.uid, c.name, c.parent, c.position, c.updatedAt, c.deleted ? 1 : 0],
    );
  }

  /** Ustawia kolejność rodzeństwa (i rodzica) – zmienia tylko te kategorie, których pozycja się zmieniła. */
  private async placeSiblings(parent: string | null, uids: string[]): Promise<void> {
    const rows = await this.db.select<CategoryRow>(`SELECT * FROM categories`);
    const byUid = new Map(rows.map((r) => [r.uid, r]));
    const t = now();
    for (let i = 0; i < uids.length; i++) {
      const r = byUid.get(uids[i]);
      if (!r || (r.parent === parent && Number(r.position) === i && Number(r.deleted) === 0)) continue;
      await this.db.execute(`UPDATE categories SET parent = $1, position = $2, updated_at = $3, deleted = 0 WHERE uid = $4`, [parent, i, t, uids[i]]);
    }
  }

  /** Nowa kategoria na końcu rodzeństwa (albo na pozycji `index`). Zwraca jej uid. */
  async createCategory(name: string, parent: string | null = null, index?: number): Promise<string> {
    const uid = newUid();
    const siblings = childrenOf(await this.listCategories(), parent).map((c) => c.uid);
    await this.upsertCategory({ uid, name: normalizeName(name) || "Nowa kategoria", parent, position: siblings.length, updatedAt: now(), deleted: false });
    if (index !== undefined && index < siblings.length) {
      siblings.splice(Math.max(0, index), 0, uid);
      await this.placeSiblings(parent, siblings);
    }
    this.changed();
    return uid;
  }

  async renameCategory(uid: string, name: string): Promise<void> {
    const n = normalizeName(name);
    if (!n) return;
    await this.db.execute(`UPDATE categories SET name = $1, updated_at = $2 WHERE uid = $3`, [n, now(), uid]);
    this.changed();
  }

  /**
   * Przenosi kategorię pod `parent` na pozycję `index` (kolejność i zagnieżdżenie). Nie da się przenieść
   * kategorii do jej własnej podkategorii. Zwraca, czy coś się zmieniło.
   */
  async moveCategory(uid: string, parent: string | null, index: number): Promise<boolean> {
    const cats = await this.listCategories();
    if (parent !== null && descendants(cats, uid).has(parent)) return false;
    const siblings = childrenOf(cats, parent).map((c) => c.uid).filter((u) => u !== uid);
    siblings.splice(Math.min(Math.max(0, index), siblings.length), 0, uid);
    const before = cats.find((c) => c.uid === uid);
    await this.placeSiblings(parent, siblings);
    if (before && before.parent !== parent) {
      // Dawne rodzeństwo – bez dziury w numeracji.
      await this.placeSiblings(before.parent, childrenOf(cats, before.parent).map((c) => c.uid).filter((u) => u !== uid));
    }
    this.changed();
    return true;
  }

  /** Usuwa kategorię: jej fiszki i podkategorie przechodzą do rodzica (na miejsce usuniętej). */
  async deleteCategory(uid: string): Promise<void> {
    const cats = await this.listCategories();
    const cat = cats.find((c) => c.uid === uid);
    if (!cat) return;
    const siblings = childrenOf(cats, cat.parent).map((c) => c.uid);
    const kids = childrenOf(cats, uid).map((c) => c.uid);
    const at = siblings.indexOf(uid);
    siblings.splice(at, 1, ...kids);
    await this.db.execute(`UPDATE categories SET deleted = 1, updated_at = $1 WHERE uid = $2`, [now(), uid]);
    await this.placeSiblings(cat.parent, siblings);
    const moved = await this.db.select<{ id: number }>(`SELECT id FROM cards WHERE category = $1`, [uid]);
    await this.db.execute(`UPDATE cards SET category = $1 WHERE category = $2`, [cat.parent, uid]);
    await this.touch(moved.map((r) => Number(r.id)));
    this.changed();
  }

  /**
   * Tworzy nowe kategorie z planu importu (w ustalonej kolejności, także pomiędzy istniejącymi).
   * Zwraca mapę: klucz ścieżki → uid kategorii.
   */
  async applyImportPlan(plan: ImportPlan): Promise<Record<string, string>> {
    const resolved: Record<PlanRef, string> = {};
    const uidOf = (ref: PlanRef) => (ref.startsWith("u:") ? ref.slice(2) : resolved[ref]);
    const queue: PlanRef[] = [PLAN_ROOT];
    let created = 0;
    while (queue.length > 0) {
      const parentRef = queue.shift()!;
      const list = plan.children[parentRef] ?? [];
      const parentUid = parentRef === PLAN_ROOT ? null : uidOf(parentRef);
      let hasNew = false;
      for (const ref of list) {
        if (!plan.nodes[ref].isNew) continue;
        hasNew = true;
        resolved[ref] = newUid();
        await this.upsertCategory({ uid: resolved[ref], name: plan.nodes[ref].name, parent: parentUid, position: 0, updatedAt: now(), deleted: false });
        created++;
      }
      if (hasNew) await this.placeSiblings(parentUid, list.map(uidOf));
      for (const ref of list) if (plan.children[ref]) queue.push(ref);
    }
    if (created > 0) this.changed();
    const out: Record<string, string> = {};
    for (const [key, ref] of Object.entries(plan.byPath)) out[key] = uidOf(ref);
    return out;
  }

  // ───────────── Synchronizacja z chmurą ─────────────

  /** Konto, z którym połączona jest ta baza, i znacznik czasu ostatnio pobranych zmian (ms czasu serwera). */
  async syncState(): Promise<{ uid: string | null; cursor: number | null }> {
    const [uid, cursor] = await Promise.all([this.getSetting("sync_uid"), this.getSetting("sync_cursor")]);
    return { uid, cursor: cursor === null ? null : Number(cursor) };
  }

  /**
   * Łączy bazę z kontem (pierwsze logowanie na tym komputerze albo inne konto): wszystkie lokalne fiszki
   * trafią do chmury, a z chmury pobierzemy wszystko od początku.
   */
  async linkAccount(uid: string): Promise<void> {
    await this.putSetting("sync_uid", uid);
    await this.putSetting("sync_cursor", null);
    await this.db.execute(`UPDATE cards SET dirty = 1`);
    await this.db.execute(`DELETE FROM sync_deleted`);
  }

  async setSyncCursor(cursor: number | null): Promise<void> {
    await this.putSetting("sync_cursor", cursor === null ? null : String(cursor));
  }

  private async syncCards(where: string, params: unknown[] = []): Promise<SyncCard[]> {
    const rows = await this.db.select<CardRow>(
      `SELECT c.*, (SELECT group_concat(t.name, '|') FROM card_tags ct JOIN tags t ON t.id = ct.tag_id
                    WHERE ct.card_id = c.id) AS tags, NULL AS avg_stars, 0 AS ratings
       FROM cards c WHERE ${where} ORDER BY c.id`,
      params,
    );
    if (rows.length === 0) return [];
    const revs = await this.db.select<{ card_id: number; uid: string; stars: number; review_day: string; reviewed_at: string; mode: string | null }>(
      `SELECT r.card_id, r.uid, r.stars, r.review_day, r.reviewed_at, r.mode FROM reviews r
       JOIN cards c ON c.id = r.card_id WHERE ${where} ORDER BY r.reviewed_at, r.id`,
      params,
    );
    const byCard = new Map<number, SyncReview[]>();
    for (const r of revs) {
      const list = byCard.get(Number(r.card_id)) ?? [];
      list.push({ uid: r.uid, stars: Number(r.stars) as Stars, day: r.review_day, at: r.reviewed_at, mode: r.mode === "review" ? "review" : r.mode === "learn" ? "learn" : null });
      byCard.set(Number(r.card_id), list);
    }
    return rows.map((r) => rowToSyncCard(r, byCard.get(Number(r.id)) ?? []));
  }

  /** Fiszki zmienione lokalnie od ostatniej synchronizacji oraz usunięte (jako „nagrobki”). */
  async pendingChanges(): Promise<SyncCard[]> {
    const cards = await this.syncCards(`c.dirty = 1`);
    const dead = await this.db.select<{ uid: string; deleted_at: string }>(`SELECT uid, deleted_at FROM sync_deleted`);
    return [...cards, ...dead.map((d) => tombstone(d.uid, d.deleted_at))];
  }

  /** Po wysłaniu: zdejmuje znacznik „do wysłania”, chyba że fiszka zmieniła się w międzyczasie. */
  async markSent(sent: SyncCard[]): Promise<void> {
    for (const c of sent) {
      if (c.deleted) await this.db.execute(`DELETE FROM sync_deleted WHERE uid = $1 AND deleted_at = $2`, [c.uid, c.updatedAt]);
      else await this.db.execute(`UPDATE cards SET dirty = 0 WHERE uid = $1 AND updated_at = $2`, [c.uid, c.updatedAt]);
    }
  }

  /**
   * Wprowadza zmiany z chmury. Ta sama fiszka (ten sam identyfikator albo to samo pytanie) jest scalana:
   * historia ocen = suma z obu stron, reszta (treść, stan FSRS, tagi) – nowsza wersja wygrywa.
   * Zwraca liczbę fiszek zmienionych lokalnie.
   */
  async applyRemote(remote: SyncCard[]): Promise<number> {
    if (remote.length === 0) return 0;
    const linked = (await this.getSetting("sync_uid")) !== null;
    const index = await this.db.select<{ id: number; uid: string; question: string }>(`SELECT id, uid, question FROM cards`);
    const byUid = new Map(index.map((r) => [r.uid, Number(r.id)]));
    const byQuestion = new Map(index.map((r) => [questionKey(r.question), r]));
    const remoteUids = new Set(remote.map((r) => r.uid));
    let changed = 0;
    for (const r of remote) {
      let id = byUid.get(r.uid);
      if (id === undefined && !r.deleted) {
        // To samo pytanie dodane osobno na dwóch urządzeniach – łączymy w jedną fiszkę pod identyfikatorem z chmury.
        const twin = byQuestion.get(questionKey(r.question));
        if (twin && !remoteUids.has(twin.uid) && byUid.get(twin.uid) === Number(twin.id)) {
          id = Number(twin.id);
          if (linked) {
            await this.db.execute(`INSERT OR REPLACE INTO sync_deleted (uid, deleted_at) VALUES ($1, $2)`, [twin.uid, now()]);
          }
          await this.db.execute(`UPDATE cards SET uid = $1 WHERE id = $2`, [r.uid, id]);
          byUid.delete(twin.uid);
          byUid.set(r.uid, id);
        }
      }
      if (id === undefined) {
        if (r.deleted) continue;
        const newId = await this.insertSyncCard(r);
        byUid.set(r.uid, newId);
        byQuestion.set(questionKey(r.question), { id: newId, uid: r.uid, question: r.question });
        changed++;
        continue;
      }
      const [local] = await this.syncCards(`c.id = $1`, [id]);
      const m = mergeCard(local, r);
      if (await this.applyMerge(id, local, r, m)) changed++;
    }
    await this.pruneTags();
    return changed;
  }

  private async applyMerge(id: number, local: SyncCard, remote: SyncCard, m: CardMerge): Promise<boolean> {
    if (m.action === "delete") {
      await this.db.execute(`DELETE FROM card_tags WHERE card_id = $1`, [id]);
      await this.db.execute(`DELETE FROM reviews WHERE card_id = $1`, [id]);
      await this.db.execute(`DELETE FROM cards WHERE id = $1`, [id]);
      return true;
    }
    for (const rv of m.addReviews) await this.insertReview(id, rv);
    const differs = m.action === "take" && !sameCardState(local, remote);
    if (differs) await this.writeCardState(id, remote);
    if (m.action === "take") {
      await this.db.execute(`UPDATE cards SET updated_at = $1, dirty = $2 WHERE id = $3`, [remote.updatedAt, m.push ? 1 : 0, id]);
    } else if (m.push) {
      await this.db.execute(`UPDATE cards SET dirty = 1 WHERE id = $1`, [id]);
    }
    return differs || m.addReviews.length > 0;
  }

  private async insertSyncCard(r: SyncCard): Promise<number> {
    const res = await this.db.execute(
      `INSERT INTO cards (question, answer, repetitions, interval, ease, due_date, created_at, uid, updated_at, dirty)
       VALUES ($1, $2, 0, 0, 2.5, $3, $4, $5, $6, 0)`,
      [r.question, r.answer, r.dueDate, r.createdAt, r.uid, r.updatedAt],
    );
    const id = res.lastInsertId ?? (await this.lastId());
    await this.writeCardState(id, r);
    for (const rv of r.reviews) await this.insertReview(id, rv);
    return id;
  }

  private async writeCardState(id: number, r: SyncCard): Promise<void> {
    await this.db.execute(
      `UPDATE cards SET question = $1, answer = $2, repetitions = $3, interval = $4, stability = $5, difficulty = $6,
                        lapses = $7, due_date = $8, last_reviewed = $9, created_at = $10, suspended = $11, stage = $12,
                        learn_streak = $13, in_pool = $14, learned_day = $15 WHERE id = $16`,
      [r.question, r.answer, r.repetitions, r.interval, r.stability, r.difficulty, r.lapses, r.dueDate, r.lastReviewed,
        r.createdAt, r.suspended ? 1 : 0, r.stage, r.learnStreak, r.inPool ? 1 : 0, r.learnedDay, id],
    );
    // Starsza wersja aplikacji (przed 0.13.0) nie wysyła kategorii ani priorytetu – wtedy zostają lokalne.
    if (r.category !== undefined) await this.db.execute(`UPDATE cards SET category = $1 WHERE id = $2`, [r.category, id]);
    if (r.priority !== undefined) await this.db.execute(`UPDATE cards SET priority = $1 WHERE id = $2`, [clampPriority(r.priority), id]);
    await this.setTags(id, r.tags, false);
  }

  private async insertReview(cardId: number, rv: SyncReview): Promise<void> {
    await this.db.execute(
      `INSERT OR IGNORE INTO reviews (card_id, stars, review_day, reviewed_at, mode, uid) VALUES ($1, $2, $3, $4, $5, $6)`,
      [cardId, rv.stars, rv.day, rv.at, rv.mode, rv.uid],
    );
  }

  /** Ustawienia nauki i dni serii – wspólne dla wszystkich urządzeń. */
  async localMeta(): Promise<LocalMeta> {
    const rows = await this.db.select<{ key: string; value: string }>(`SELECT key, value FROM settings`);
    const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const settings: Record<string, string> = {};
    for (const k of SYNCED_SETTINGS) if (m[k] !== undefined) settings[k] = m[k];
    return {
      settings,
      settingsUpdatedAt: m.settings_updated_at ?? null,
      streakDays: await this.studyDays(),
      categories: await this.categoryRecords(),
    };
  }

  async applyMeta(m: MetaMerge): Promise<void> {
    for (const d of m.addDays) await this.db.execute(`INSERT OR IGNORE INTO streak_days (day) VALUES ($1)`, [d]);
    if (m.takeSettings) {
      for (const k of SYNCED_SETTINGS) await this.putSetting(k, m.takeSettings.settings[k] ?? null);
      await this.putSetting("settings_updated_at", m.takeSettings.settingsUpdatedAt);
    }
    if (m.takeCategories.length > 0) await this.applyRemoteCategories(m.takeCategories, new Set(m.remoteCategoryUids));
  }

  /**
   * Kategorie z chmury. Ta sama kategoria utworzona osobno na dwóch urządzeniach (ta sama nazwa pod tym samym
   * rodzicem) jest łączona: lokalna przechodzi pod identyfikator z chmury razem z fiszkami i podkategoriami.
   */
  private async applyRemoteCategories(take: CategoryRecord[], remoteUids: Set<string>): Promise<void> {
    const local = await this.categoryRecords();
    const localUids = new Set(local.map((c) => c.uid));
    const remap = new Map<string, string>();
    const parentOf = (p: string | null) => (p === null ? null : remap.get(p) ?? p);
    const key = (s: string) => normalizeName(s).toLocaleLowerCase("pl");
    // Rodzice przed dziećmi, żeby łączenie działało na kolejnych poziomach.
    const depth = new Map<string, number>();
    const byUid = new Map(take.map((c) => [c.uid, c]));
    const depthOf = (c: CategoryRecord, guard = 0): number => {
      if (depth.has(c.uid)) return depth.get(c.uid)!;
      const p = c.parent === null ? undefined : byUid.get(c.parent);
      const d = p && guard < 50 ? depthOf(p, guard + 1) + 1 : 0;
      depth.set(c.uid, d);
      return d;
    };
    const ordered = [...take].sort((a, b) => depthOf(a) - depthOf(b));
    for (const r of ordered) {
      if (!localUids.has(r.uid) && !r.deleted) {
        const twin = local.find(
          (l) => !l.deleted && !remoteUids.has(l.uid) && !remap.has(l.uid) && parentOf(l.parent) === r.parent && key(l.name) === key(r.name),
        );
        if (twin) {
          const t = now();
          remap.set(twin.uid, r.uid);
          const moved = await this.db.select<{ id: number }>(`SELECT id FROM cards WHERE category = $1`, [twin.uid]);
          await this.db.execute(`UPDATE cards SET category = $1 WHERE category = $2`, [r.uid, twin.uid]);
          await this.touch(moved.map((x) => Number(x.id)));
          await this.db.execute(`UPDATE categories SET parent = $1, updated_at = $2 WHERE parent = $3`, [r.uid, t, twin.uid]);
          await this.db.execute(`UPDATE categories SET deleted = 1, updated_at = $1 WHERE uid = $2`, [t, twin.uid]);
          this.changed();
        }
      }
      await this.upsertCategory(r);
    }
  }

  private async setTags(cardId: number, tags: string[], prune = true): Promise<void> {
    const names = [...new Set(tags.map(normalizeTag).filter(Boolean))];
    await this.db.execute(`DELETE FROM card_tags WHERE card_id = $1`, [cardId]);
    for (const name of names) {
      await this.db.execute(`INSERT OR IGNORE INTO tags (name) VALUES ($1)`, [name]);
      const [tag] = await this.db.select<{ id: number }>(`SELECT id FROM tags WHERE name = $1`, [name]);
      await this.db.execute(`INSERT OR IGNORE INTO card_tags (card_id, tag_id) VALUES ($1, $2)`, [cardId, tag.id]);
    }
    if (prune) await this.pruneTags();
  }

  private async pruneTags(): Promise<void> {
    await this.db.execute(`DELETE FROM tags WHERE id NOT IN (SELECT DISTINCT tag_id FROM card_tags)`);
  }

  private async lastId(): Promise<number> {
    const [r] = await this.db.select<{ id: number }>(`SELECT MAX(id) AS id FROM cards`);
    return r.id;
  }
}

function rowToCard(r: CardRow): Card {
  return {
    id: r.id,
    question: r.question,
    answer: r.answer,
    repetitions: Number(r.repetitions),
    interval: Number(r.interval),
    stability: r.stability == null ? null : Number(r.stability),
    difficulty: r.difficulty == null ? null : Number(r.difficulty),
    lapses: Number(r.lapses ?? 0),
    dueDate: r.due_date,
    lastReviewed: r.last_reviewed,
    createdAt: r.created_at,
    suspended: Number(r.suspended ?? 0) === 1,
    tags: r.tags ? r.tags.split("|").sort() : [],
    avgStars: r.avg_stars == null ? null : Number(r.avg_stars),
    ratings: Number(r.ratings ?? 0),
    stage: r.stage === "review" ? "review" : "learn",
    learnStreak: Number(r.learn_streak ?? 0),
    inPool: Number(r.in_pool ?? 0) === 1,
    category: r.category ?? null,
    priority: r.priority == null ? DEFAULT_PRIORITY : clampPriority(r.priority),
  };
}

function rowToCategory(r: CategoryRow): Category {
  return { uid: r.uid, name: r.name, parent: r.parent ?? null, position: Number(r.position) };
}

/** Fiszki do eksportu CSV: w kolejności nauki (kategorie, priorytet), z pełną ścieżką kategorii. */
export function toExportCards(cards: Card[], cats: Category[]): ExportCard[] {
  return [...cards].sort(learnOrder(cats)).map((c) => ({ ...c, path: pathString(cats, c.category) }));
}

function rowToSyncCard(r: CardRow, reviews: SyncReview[]): SyncCard {
  const c = rowToCard(r);
  return {
    uid: r.uid!,
    updatedAt: r.updated_at ?? c.createdAt,
    deleted: false,
    question: c.question,
    answer: c.answer,
    tags: c.tags,
    suspended: c.suspended,
    repetitions: c.repetitions,
    interval: c.interval,
    stability: c.stability,
    difficulty: c.difficulty,
    lapses: c.lapses,
    dueDate: c.dueDate,
    lastReviewed: c.lastReviewed,
    createdAt: c.createdAt,
    stage: c.stage,
    learnStreak: c.learnStreak,
    inPool: c.inPool,
    learnedDay: r.learned_day ?? null,
    category: c.category,
    priority: c.priority,
    reviews,
  };
}
