import { describe, expect, it } from "vitest";
import { Store } from "./db";
import { sqlJsDriver } from "./drivers";
import { mergeCard, mergeMeta, Remote, RemoteMeta, SyncCard, syncOnce, tombstone } from "./sync";

/** Chmura w pamięci: znacznik czasu serwera = licznik (jak syncedAt w Firestore). */
function fakeCloud() {
  let clock = 1_000_000;
  const docs = new Map<string, { card: SyncCard; syncedAt: number }>();
  let meta: RemoteMeta | null = null;
  const stats = { reads: 0, writes: 0 };
  const remote: Remote = {
    async pullCards(since) {
      const out = [...docs.values()].filter((d) => since === null || d.syncedAt > since);
      stats.reads += Math.max(1, out.length);
      const cursor = out.length ? Math.max(...out.map((d) => d.syncedAt)) : null;
      return { cards: out.map((d) => structuredClone(d.card)), cursor };
    },
    async pushCards(cards) {
      for (const c of cards) {
        clock += 1000;
        docs.set(c.uid, { card: structuredClone(c), syncedAt: clock });
        stats.writes++;
      }
    },
    async getMeta() {
      stats.reads++;
      return meta && structuredClone(meta);
    },
    async putMeta(p) {
      stats.writes++;
      const m: RemoteMeta = meta ?? { settings: {}, settingsUpdatedAt: null, streakDays: [], categories: [] };
      m.streakDays = [...new Set([...m.streakDays, ...p.addDays])];
      if (p.settings) {
        m.settings = p.settings;
        m.settingsUpdatedAt = p.settingsUpdatedAt ?? null;
      }
      // Jak setDoc(merge) na mapie: nadpisane tylko wysłane kategorie.
      for (const c of p.categories ?? []) m.categories = [...m.categories.filter((x) => x.uid !== c.uid), structuredClone(c)];
      meta = m;
    },
  };
  return { remote, docs, stats, getMeta: () => meta };
}

async function device() {
  const s = new Store(await sqlJsDriver());
  await s.init();
  return s;
}

const UID = "user-1";
const byQ = async (s: Store) => Object.fromEntries((await s.listCards()).map((c) => [c.question, c]));
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("synchronizacja z chmurą", () => {
  it("pierwsze logowanie wysyła wszystko, drugie urządzenie dostaje fiszki, tagi, oceny, serię i ustawienia", async () => {
    const cloud = fakeCloud();
    const driver = await sqlJsDriver();
    const a = new Store(driver);
    await a.init();
    await a.addCards([{ question: "pies", answer: "dog", tags: ["angielski"] }, { question: "kot", answer: "cat", tags: [] }]);
    const [pies] = (await a.listCards()).filter((c) => c.question === "pies");
    await a.rateLearn(pies, 5, "2026-11-30", true);
    await a.saveSettings({ retention: 0.85, poolSize: 30 });
    await driver.execute(`INSERT INTO streak_days (day) VALUES ('2026-11-30')`);

    const r = await syncOnce(a, cloud.remote, UID);
    expect(r.firstLink).toBe(true);
    expect(r.sent).toBe(2);
    expect(cloud.getMeta()?.streakDays).toEqual(["2026-11-30"]);

    const b = await device();
    await syncOnce(b, cloud.remote, UID);
    const cards = await byQ(b);
    expect(Object.keys(cards).sort()).toEqual(["kot", "pies"]);
    expect(cards.pies.tags).toEqual(["angielski"]);
    expect(cards.pies.stage).toBe("review");
    expect(cards.pies.ratings).toBe(1);
    expect(cards.pies.stability).toBe((await byQ(a)).pies.stability);
    expect(cards.pies.dueDate).toBe("2026-12-01");
    expect(await b.studyDays()).toEqual(["2026-11-30"]);
    expect(await b.getSettings()).toMatchObject({ retention: 0.85, poolSize: 30 });
    // Nic nie czeka na wysłanie – drugie urządzenie niczego nie odsyła z powrotem.
    expect(await b.pendingChanges()).toEqual([]);
  });

  it("kolejne synchronizacje pobierają tylko zmiany", async () => {
    const cloud = fakeCloud();
    const a = await device();
    await a.addCards(Array.from({ length: 20 }, (_, i) => ({ question: `q${i}`, answer: "a", tags: [] })));
    await syncOnce(a, cloud.remote, UID);
    const b = await device();
    await syncOnce(b, cloud.remote, UID);
    // Po zakończeniu: pusta synchronizacja nic nie wysyła.
    const again = await syncOnce(b, cloud.remote, UID);
    expect(again.sent).toBe(0);
    expect(again.received).toBe(0);
  });

  it("oceny z dwóch urządzeń offline: historia sumowana, stan z późniejszej zmiany", async () => {
    const cloud = fakeCloud();
    const a = await device();
    await a.addCards([{ question: "dom", answer: "house", tags: [] }]);
    await syncOnce(a, cloud.remote, UID);
    const b = await device();
    await syncOnce(b, cloud.remote, UID);

    const [ca] = await a.listCards();
    await a.rateLearn(ca, 2, "2026-11-30");
    await tick();
    const [cb] = await b.listCards();
    await b.rateLearn(cb, 5, "2026-11-30");
    await b.rateLearn((await b.listCards())[0], 5, "2026-11-30");

    await syncOnce(a, cloud.remote, UID);
    await syncOnce(b, cloud.remote, UID);
    await syncOnce(a, cloud.remote, UID);

    const [fa] = await a.listCards();
    const [fb] = await b.listCards();
    expect(fa.ratings).toBe(3);
    expect(fb.ratings).toBe(3);
    // Później zmieniona była fiszka na B (dwie piątki) – ten stan wygrywa na obu urządzeniach.
    expect(fa.learnStreak).toBe(2);
    expect(fb.learnStreak).toBe(2);
    expect(fa.stability).toBe(fb.stability);
  });

  it("usunięcie na jednym urządzeniu usuwa fiszkę na drugim", async () => {
    const cloud = fakeCloud();
    const a = await device();
    await a.addCards([{ question: "x", answer: "1", tags: ["t"] }, { question: "y", answer: "2", tags: [] }]);
    await syncOnce(a, cloud.remote, UID);
    const b = await device();
    await syncOnce(b, cloud.remote, UID);

    const x = (await a.listCards()).find((c) => c.question === "x")!;
    await a.deleteCards([x.id]);
    await syncOnce(a, cloud.remote, UID);
    await syncOnce(b, cloud.remote, UID);
    expect((await b.listCards()).map((c) => c.question)).toEqual(["y"]);
    expect(await b.listTags()).toEqual([]);
    expect(await a.pendingChanges()).toEqual([]);
  });

  it("edycja na jednym urządzeniu (treść, tagi, uśpienie) trafia na drugie", async () => {
    const cloud = fakeCloud();
    const a = await device();
    await a.addCards([{ question: "kolor", answer: "colour", tags: [] }]);
    await syncOnce(a, cloud.remote, UID);
    const b = await device();
    await syncOnce(b, cloud.remote, UID);
    await tick();
    const [c] = await b.listCards();
    await b.updateCard(c.id, "kolor", "color", ["angielski", "us"]);
    await b.setSuspended([c.id], true);
    await syncOnce(b, cloud.remote, UID);
    await syncOnce(a, cloud.remote, UID);
    const [fa] = await a.listCards();
    expect(fa.answer).toBe("color");
    expect(fa.tags).toEqual(["angielski", "us"]);
    expect(fa.suspended).toBe(true);
  });

  it("pierwsze logowanie na komputerze z własnymi fiszkami: scalenie z chmurą, to samo pytanie = jedna fiszka", async () => {
    const cloud = fakeCloud();
    const a = await device();
    await a.addCards([{ question: "Stolica Polski?", answer: "Warszawa", tags: ["geo"] }, { question: "tylko A", answer: "a", tags: [] }]);
    const [sa] = (await a.listCards()).filter((c) => c.question === "Stolica Polski?");
    await a.rateLearn(sa, 4, "2026-11-29");
    await syncOnce(a, cloud.remote, UID);

    const b = await device();
    await b.addCards([{ question: "stolica polski? ", answer: "Warszawa", tags: [] }, { question: "tylko B", answer: "b", tags: [] }]);
    const [sb] = (await b.listCards()).filter((c) => c.question.startsWith("stolica"));
    await b.rateLearn(sb, 5, "2026-11-30");
    await syncOnce(b, cloud.remote, UID);
    await syncOnce(a, cloud.remote, UID);

    for (const s of [a, b]) {
      const qs = (await s.listCards()).map((c) => c.question.toLowerCase().trim()).sort();
      expect(qs).toEqual(["stolica polski?", "tylko a", "tylko b"]);
      const st = (await s.listCards()).find((c) => c.question.toLowerCase().startsWith("stolica"))!;
      expect(st.ratings).toBe(2);
    }
    // W chmurze zbędny duplikat został oznaczony jako usunięty.
    const live = [...cloud.docs.values()].filter((d) => !d.card.deleted);
    expect(live).toHaveLength(3);
  });

  it("zmiana zrobiona w trakcie wysyłania nie ginie", async () => {
    const cloud = fakeCloud();
    const a = await device();
    await a.addCards([{ question: "p", answer: "o", tags: [] }]);
    const sent = await a.pendingChanges();
    await tick();
    const [c] = await a.listCards();
    await a.setSuspended([c.id], true);
    await a.markSent(sent);
    expect((await a.pendingChanges()).map((x) => x.suspended)).toEqual([true]);
    void cloud;
  });
});

describe("scalanie", () => {
  const base = (over: Partial<SyncCard> = {}): SyncCard => ({
    ...tombstone("u", "2026-11-30T10:00:00.000Z"),
    deleted: false, question: "q", answer: "a", dueDate: "2026-11-30", ...over,
  });
  const rv = (uid: string) => ({ uid, stars: 4 as const, day: "2026-11-30", at: `2026-11-30T10:00:0${uid}.000Z`, mode: "learn" as const });

  it("nowsza zmiana wygrywa, oceny się sumują", () => {
    const local = base({ updatedAt: "2026-11-30T11:00:00.000Z", reviews: [rv("1"), rv("2")] });
    const remote = base({ updatedAt: "2026-11-30T12:00:00.000Z", reviews: [rv("1"), rv("3")] });
    const m = mergeCard(local, remote);
    expect(m.action).toBe("take");
    expect(m.addReviews.map((r) => r.uid)).toEqual(["3"]);
    expect(m.push).toBe(true);
    expect(mergeCard(remote, local)).toMatchObject({ action: "keep", push: true });
  });

  it("usunięcie kontra późniejsza zmiana", () => {
    const dead = tombstone("u", "2026-11-30T11:00:00.000Z");
    expect(mergeCard(base({ updatedAt: "2026-11-30T10:00:00.000Z" }), dead).action).toBe("delete");
    expect(mergeCard(base({ updatedAt: "2026-11-30T12:00:00.000Z" }), dead)).toMatchObject({ action: "keep", push: true });
  });

  it("ustawienia i seria", () => {
    const m = mergeMeta(
      { settings: { retention: "0.9" }, settingsUpdatedAt: "2026-11-30T10:00:00.000Z", streakDays: ["2026-11-28", "2026-11-30"], categories: [] },
      { settings: { retention: "0.8" }, settingsUpdatedAt: "2026-11-30T09:00:00.000Z", streakDays: ["2026-11-29", "2026-11-30"], categories: [] },
    );
    expect(m).toMatchObject({ addDays: ["2026-11-29"], pushDays: ["2026-11-28"], takeSettings: null, pushSettings: true });
    const fresh = mergeMeta({ settings: {}, settingsUpdatedAt: null, streakDays: [], categories: [] }, { settings: { retention: "0.8" }, settingsUpdatedAt: "x", streakDays: [], categories: [] });
    expect(fresh.takeSettings).toEqual({ settings: { retention: "0.8" }, settingsUpdatedAt: "x" });
  });
});
