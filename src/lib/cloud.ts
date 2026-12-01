// Firestore (wersja „lite”: zwykłe zapytania REST, bez nasłuchu na żywo i bez własnej pamięci podręcznej –
// lokalną kopią jest SQLite). Struktura danych i zasady scalania: src/lib/sync.ts.
//
// Koszty (plan Spark, bezpłatny): 50 tys. odczytów i 20 tys. zapisów dziennie. Synchronizacja pobiera tylko
// fiszki zmienione od ostatniego razu (zapytanie po syncedAt), a ocena fiszki to jeden zapis.
import {
  arrayUnion,
  collection,
  doc,
  DocumentData,
  Firestore,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from "firebase/firestore/lite";
import { firebaseApp, getAuthInstance } from "./auth";
import type { Remote, RemoteMeta, SyncCard, SyncReview } from "./sync";
import { tombstone } from "./sync";
import type { CategoryRecord } from "./categories";

/** Limit Firestore to 500 operacji w jednej paczce. */
const BATCH = 400;

let db: Firestore | null = null;

function firestore(): Firestore {
  getAuthInstance();
  if (!db) db = getFirestore(firebaseApp());
  return db;
}

function encode(c: SyncCard): DocumentData {
  if (c.deleted) return { deleted: true, updatedAt: c.updatedAt, syncedAt: serverTimestamp() };
  const { uid: _uid, ...rest } = c;
  return { ...rest, reviews: c.reviews.map((r) => ({ ...r })), syncedAt: serverTimestamp() };
}

function decode(uid: string, d: DocumentData): SyncCard {
  if (d.deleted) return tombstone(uid, String(d.updatedAt ?? ""));
  const num = (v: unknown, def = 0) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const strOrNull = (v: unknown) => (typeof v === "string" ? v : null);
  const reviews: SyncReview[] = Array.isArray(d.reviews)
    ? d.reviews
        .filter((r: DocumentData) => r && typeof r.uid === "string" && typeof r.stars === "number")
        .map((r: DocumentData) => ({
          uid: r.uid,
          stars: Math.min(5, Math.max(1, Math.round(r.stars))) as SyncReview["stars"],
          day: String(r.day ?? ""),
          at: String(r.at ?? ""),
          mode: r.mode === "review" || r.mode === "learn" ? r.mode : null,
        }))
    : [];
  return {
    uid,
    updatedAt: String(d.updatedAt ?? ""),
    deleted: false,
    question: String(d.question ?? ""),
    answer: String(d.answer ?? ""),
    tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
    suspended: d.suspended === true,
    repetitions: num(d.repetitions),
    interval: num(d.interval),
    stability: numOrNull(d.stability),
    difficulty: numOrNull(d.difficulty),
    lapses: num(d.lapses),
    dueDate: String(d.dueDate ?? ""),
    lastReviewed: strOrNull(d.lastReviewed),
    createdAt: String(d.createdAt ?? ""),
    stage: d.stage === "review" ? "review" : "learn",
    learnStreak: num(d.learnStreak),
    inPool: d.inPool === true,
    learnedDay: strOrNull(d.learnedDay),
    // Brak pola = fiszka zapisana przez wersję sprzed 0.13.0 (zostaje lokalna kategoria i priorytet).
    category: "category" in d ? (typeof d.category === "string" ? d.category : null) : undefined,
    priority: typeof d.priority === "number" && Number.isFinite(d.priority) ? d.priority : undefined,
    reviews,
  };
}

function decodeCategories(raw: unknown): CategoryRecord[] {
  if (!raw || typeof raw !== "object") return [];
  const out: CategoryRecord[] = [];
  for (const [uid, v] of Object.entries(raw as Record<string, DocumentData>)) {
    if (!v || typeof v !== "object") continue;
    out.push({
      uid,
      name: String(v.name ?? ""),
      parent: typeof v.parent === "string" ? v.parent : null,
      position: typeof v.position === "number" ? v.position : 0,
      updatedAt: String(v.updatedAt ?? ""),
      deleted: v.deleted === true,
    });
  }
  return out;
}

export function firestoreRemote(uid: string): Remote {
  const fs = firestore();
  const userDoc = doc(fs, "users", uid);
  const cards = collection(fs, "users", uid, "cards");
  return {
    async pullCards(since) {
      const q = since === null ? query(cards) : query(cards, where("syncedAt", ">", Timestamp.fromMillis(Math.max(0, since))));
      const snap = await getDocs(q);
      let cursor: number | null = null;
      const out: SyncCard[] = [];
      for (const d of snap.docs) {
        const data = d.data();
        const t = data.syncedAt instanceof Timestamp ? data.syncedAt.toMillis() : null;
        if (t !== null && (cursor === null || t > cursor)) cursor = t;
        out.push(decode(d.id, data));
      }
      return { cards: out, cursor };
    },
    async pushCards(list) {
      for (let i = 0; i < list.length; i += BATCH) {
        const b = writeBatch(fs);
        for (const c of list.slice(i, i + BATCH)) b.set(doc(cards, c.uid), encode(c));
        await b.commit();
      }
    },
    async getMeta(): Promise<RemoteMeta | null> {
      const snap = await getDoc(userDoc);
      if (!snap.exists()) return null;
      const d = snap.data();
      const settings: Record<string, string> = {};
      if (d.settings && typeof d.settings === "object") for (const [k, v] of Object.entries(d.settings)) settings[k] = String(v);
      return {
        settings,
        settingsUpdatedAt: typeof d.settingsUpdatedAt === "string" ? d.settingsUpdatedAt : null,
        streakDays: Array.isArray(d.streakDays) ? d.streakDays.map(String) : [],
        categories: decodeCategories(d.categories),
      };
    },
    async putMeta(p) {
      const data: DocumentData = {};
      if (p.addDays.length > 0) data.streakDays = arrayUnion(...p.addDays);
      if (p.settings) {
        data.settings = p.settings;
        data.settingsUpdatedAt = p.settingsUpdatedAt;
      }
      if (p.categories && p.categories.length > 0) {
        // merge: true łączy mapę – nadpisujemy tylko wysyłane kategorie.
        data.categories = Object.fromEntries(
          p.categories.map((c) => [c.uid, { name: c.name, parent: c.parent, position: c.position, updatedAt: c.updatedAt, deleted: c.deleted }]),
        );
      }
      await setDoc(userDoc, data, { merge: true });
    },
  };
}

/** Zrozumiały komunikat błędu synchronizacji. */
export function syncErrorMessage(e: unknown): string {
  const code = String((e as { code?: string })?.code ?? "");
  if (code === "unavailable" || code === "deadline-exceeded" || /network|fetch/i.test(String(e))) return "Brak połączenia z internetem.";
  if (code === "permission-denied") return "Brak dostępu do chmury (reguły bezpieczeństwa Firestore).";
  if (code === "not-found" || code === "failed-precondition") return "Baza w chmurze nie jest jeszcze utworzona.";
  if (code === "unauthenticated") return "Zaloguj się ponownie.";
  if (code === "resource-exhausted") return "Wyczerpany dzienny limit chmury – spróbujemy jutro.";
  return e instanceof Error ? e.message : String(e);
}
