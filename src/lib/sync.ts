// Synchronizacja fiszek z chmurą (Firestore) dla zalogowanego użytkownika.
//
// Lokalna baza SQLite zostaje głównym miejscem pracy – aplikacja działa bez internetu i bez konta.
// W chmurze każda fiszka to jeden dokument users/{uid}/cards/{cardUid} z treścią, tagami, stanem FSRS
// i całą historią ocen; ustawienia nauki i dni serii są w dokumencie users/{uid}.
//
// Scalanie (także przy kilku urządzeniach, np. komputer + Android):
// - historia ocen: suma z obu stron (każda ocena ma własny identyfikator, nic nie ginie),
// - treść, tagi, stan FSRS, uśpienie: wygrywa wersja zmieniona później (updatedAt),
// - usunięcie: „nagrobek” z czasem usunięcia – też porównywany z czasem ostatniej zmiany,
// - to samo pytanie dodane osobno na dwóch urządzeniach: łączone w jedną fiszkę,
// - dni serii: suma; ustawienia nauki: nowsze wygrywają.
import type { Stars } from "./scheduler";
import type { Stage } from "./learn";

export interface SyncReview {
  uid: string;
  stars: Stars;
  day: string;
  /** Czas oceny (ISO). */
  at: string;
  mode: Stage | null;
}

export interface SyncCard {
  uid: string;
  /** Czas ostatniej zmiany (ISO) – przy konflikcie wygrywa nowsza wersja. */
  updatedAt: string;
  /** Fiszka usunięta (pozostałe pola bez znaczenia). */
  deleted: boolean;
  question: string;
  answer: string;
  tags: string[];
  suspended: boolean;
  repetitions: number;
  interval: number;
  stability: number | null;
  difficulty: number | null;
  lapses: number;
  dueDate: string;
  lastReviewed: string | null;
  createdAt: string;
  stage: Stage;
  learnStreak: number;
  inPool: boolean;
  learnedDay: string | null;
  reviews: SyncReview[];
}

/** Ustawienia nauki synchronizowane między urządzeniami (motyw i dźwięki zostają lokalne). */
export const SYNCED_SETTINGS = ["retention", "newPerDay", "typeAnswer", "poolSize"] as const;

export interface LocalMeta {
  settings: Record<string, string>;
  settingsUpdatedAt: string | null;
  streakDays: string[];
}

export type RemoteMeta = LocalMeta;

export interface MetaMerge {
  /** Dni serii z chmury, których nie ma lokalnie. */
  addDays: string[];
  /** Dni serii do wysłania. */
  pushDays: string[];
  /** Nowsze ustawienia z chmury do przyjęcia lokalnie. */
  takeSettings: { settings: Record<string, string>; settingsUpdatedAt: string } | null;
  /** Czy wysłać lokalne ustawienia. */
  pushSettings: boolean;
}

/** Zdalny magazyn – Firestore w aplikacji, w testach atrapa w pamięci. */
export interface Remote {
  /** Fiszki zmienione w chmurze po `since` (ms czasu serwera; null = wszystkie) i nowy znacznik. */
  pullCards(since: number | null): Promise<{ cards: SyncCard[]; cursor: number | null }>;
  pushCards(cards: SyncCard[]): Promise<void>;
  getMeta(): Promise<RemoteMeta | null>;
  putMeta(patch: { addDays: string[]; settings?: Record<string, string>; settingsUpdatedAt?: string }): Promise<void>;
}

export function newUid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replace(/-/g, "");
  let s = "";
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

export const questionKey = (q: string) => q.trim().toLowerCase();

export function tombstone(uid: string, deletedAt: string): SyncCard {
  return {
    uid, updatedAt: deletedAt, deleted: true, question: "", answer: "", tags: [], suspended: false, repetitions: 0,
    interval: 0, stability: null, difficulty: null, lapses: 0, dueDate: "", lastReviewed: null, createdAt: deletedAt,
    stage: "learn", learnStreak: 0, inPool: false, learnedDay: null, reviews: [],
  };
}

/** Czy dwie wersje fiszki mają ten sam stan (bez historii ocen i czasu zmiany). */
export function sameCardState(a: SyncCard, b: SyncCard): boolean {
  const keys: (keyof SyncCard)[] = [
    "deleted", "question", "answer", "suspended", "repetitions", "interval", "stability", "difficulty", "lapses",
    "dueDate", "lastReviewed", "createdAt", "stage", "learnStreak", "inPool", "learnedDay",
  ];
  return keys.every((k) => a[k] === b[k]) && [...a.tags].sort().join("|") === [...b.tags].sort().join("|");
}

export interface CardMerge {
  /** keep = zostaje wersja lokalna, take = przyjmujemy stan z chmury, delete = usuwamy lokalnie. */
  action: "keep" | "take" | "delete";
  /** Oceny z chmury, których nie ma lokalnie. */
  addReviews: SyncReview[];
  /** Czy po scaleniu trzeba wysłać fiszkę (lokalnie jest coś, czego nie ma w chmurze). */
  push: boolean;
}

/** Scalanie jednej fiszki: lokalna wersja z tą z chmury. */
export function mergeCard(local: SyncCard, remote: SyncCard): CardMerge {
  const remoteWins = remote.updatedAt >= local.updatedAt;
  if (remote.deleted) {
    return remoteWins ? { action: "delete", addReviews: [], push: false } : { action: "keep", addReviews: [], push: true };
  }
  const localIds = new Set(local.reviews.map((r) => r.uid));
  const remoteIds = new Set(remote.reviews.map((r) => r.uid));
  const addReviews = remote.reviews.filter((r) => !localIds.has(r.uid));
  const localOnly = local.reviews.some((r) => !remoteIds.has(r.uid));
  if (remoteWins) return { action: "take", addReviews, push: localOnly };
  return { action: "keep", addReviews, push: true };
}

export function mergeMeta(local: LocalMeta, remote: RemoteMeta | null): MetaMerge {
  const rDays = new Set(remote?.streakDays ?? []);
  const lDays = new Set(local.streakDays);
  const addDays = [...rDays].filter((d) => !lDays.has(d)).sort();
  const pushDays = [...lDays].filter((d) => !rDays.has(d)).sort();
  const r = remote?.settingsUpdatedAt ?? null;
  const l = local.settingsUpdatedAt;
  const takeSettings = r !== null && (l === null || r > l) ? { settings: remote!.settings, settingsUpdatedAt: r } : null;
  const pushSettings = l !== null && (r === null || l > r);
  return { addDays, pushDays, takeSettings, pushSettings };
}

/** Część magazynu (Store) potrzebna synchronizacji. */
export interface SyncStore {
  syncState(): Promise<{ uid: string | null; cursor: number | null }>;
  linkAccount(uid: string): Promise<void>;
  setSyncCursor(cursor: number | null): Promise<void>;
  pendingChanges(): Promise<SyncCard[]>;
  markSent(sent: SyncCard[]): Promise<void>;
  applyRemote(remote: SyncCard[]): Promise<number>;
  localMeta(): Promise<LocalMeta>;
  applyMeta(m: MetaMerge): Promise<void>;
}

/**
 * Zapas przy pobieraniu zmian: zapisy z kilku urządzeń mogą dostać znaczniki czasu serwera nie po kolei,
 * więc pobieramy też zmiany z ostatnich minut przed znacznikiem (scalanie jest idempotentne).
 */
export const PULL_OVERLAP_MS = 2 * 60 * 1000;

export interface SyncResult {
  /** Ile fiszek zmieniło się lokalnie po pobraniu z chmury (+ czy zmieniły się ustawienia/seria). */
  received: number;
  /** Ile fiszek wysłano. */
  sent: number;
  /** Pierwsze połączenie tej bazy z kontem. */
  firstLink: boolean;
}

/** Jedna pełna synchronizacja: pobierz zmiany z chmury, scal, wyślij lokalne zmiany. */
export async function syncOnce(store: SyncStore, remote: Remote, uid: string): Promise<SyncResult> {
  const state = await store.syncState();
  const firstLink = state.uid !== uid;
  if (firstLink) await store.linkAccount(uid);
  const since = firstLink ? null : state.cursor;

  const pulled = await remote.pullCards(since === null ? null : since - PULL_OVERLAP_MS);
  let received = await store.applyRemote(pulled.cards);

  const meta = mergeMeta(await store.localMeta(), await remote.getMeta());
  if (meta.addDays.length > 0 || meta.takeSettings) {
    await store.applyMeta(meta);
    received++;
  }
  if (meta.pushDays.length > 0 || meta.pushSettings) {
    const local = await store.localMeta();
    await remote.putMeta({
      addDays: meta.pushDays,
      ...(meta.pushSettings ? { settings: local.settings, settingsUpdatedAt: local.settingsUpdatedAt! } : {}),
    });
  }

  const pending = await store.pendingChanges();
  if (pending.length > 0) {
    await remote.pushCards(pending);
    await store.markSent(pending);
  }
  const cursor = pulled.cursor === null ? since : since === null ? pulled.cursor : Math.max(since, pulled.cursor);
  await store.setSyncCursor(cursor);
  return { received, sent: pending.length, firstLink };
}
