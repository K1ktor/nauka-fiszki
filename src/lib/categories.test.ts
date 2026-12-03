import { describe, expect, it } from "vitest";
import { Store, toExportCards } from "./db";
import { sqlJsDriver } from "./drivers";
import { parseCsv, toCsv } from "./csv";
import { addDays } from "./dates";
import {
  ALL, childrenOf, flatTree, moveInPlan, newCategoryCount, parsePriority, pathKey, pathString, PLAN_ROOT, planImport,
  selectionMatcher, splitPath, treeOrder, UNCATEGORIZED,
} from "./categories";
import { mergeCard, Remote, RemoteMeta, SyncCard, syncOnce } from "./sync";

const T = "2026-12-01";

async function device() {
  const s = new Store(await sqlJsDriver());
  await s.init();
  return s;
}

const names = async (s: Store) => flatTree(await s.listCategories()).map(({ cat, depth }) => "  ".repeat(depth) + cat.name);

describe("drzewo kategorii", () => {
  it("tworzenie, kolejność, zagnieżdżanie, zmiana nazwy, ochrona przed cyklem", async () => {
    const s = await device();
    const mat = await s.createCategory("Matematyka");
    const ang = await s.createCategory("Angielski");
    const log = await s.createCategory("Logarytmy", mat);
    const ulam = await s.createCategory("Ułamki", mat, 0); // wstawione przed Logarytmy
    const pot = await s.createCategory("Potęgi", mat, 1); // pomiędzy – bez zmian w fiszkach
    expect(await names(s)).toEqual(["Matematyka", "  Ułamki", "  Potęgi", "  Logarytmy", "Angielski"]);

    await s.moveCategory(ang, null, 0);
    await s.renameCategory(log, "  Logarytmy   i   wykładnicze ");
    expect(await names(s)).toEqual(["Angielski", "Matematyka", "  Ułamki", "  Potęgi", "  Logarytmy i wykładnicze"]);

    // Nie da się przenieść kategorii do jej własnej podkategorii.
    expect(await s.moveCategory(mat, ulam, 0)).toBe(false);
    // Zagnieżdżenie: Potęgi pod Ułamki, potem z powrotem.
    await s.moveCategory(pot, ulam, 0);
    expect(await names(s)).toEqual(["Angielski", "Matematyka", "  Ułamki", "    Potęgi", "  Logarytmy i wykładnicze"]);
    await s.moveCategory(pot, mat, 1);
    const cats = await s.listCategories();
    expect(childrenOf(cats, mat).map((c) => c.position)).toEqual([0, 1, 2]);
    expect([...treeOrder(cats).keys()]).toEqual([ang, mat, ulam, pot, log]);
    expect(pathString(cats, log)).toBe("Matematyka/Logarytmy i wykładnicze");
  });

  it("usunięcie: fiszki i podkategorie idą do rodzica, na miejsce usuniętej", async () => {
    const s = await device();
    const mat = await s.createCategory("Matematyka");
    const alg = await s.createCategory("Algebra", mat);
    await s.createCategory("Macierze", alg);
    await s.createCategory("Zespolone", alg);
    const stat = await s.createCategory("Statystyka", mat);
    await s.addCards([{ question: "q1", answer: "a", tags: [] }], [], T, { category: alg });
    await s.deleteCategory(alg);
    expect(await names(s)).toEqual(["Matematyka", "  Macierze", "  Zespolone", "  Statystyka"]);
    expect((await s.listCards())[0].category).toBe(mat);
    await s.deleteCategory(mat);
    expect(await names(s)).toEqual(["Macierze", "Zespolone", "Statystyka"]);
    expect((await s.listCards())[0].category).toBeNull();
    expect((await s.listCategories()).some((c) => c.uid === stat)).toBe(true);
  });

  it("wybór kategorii obejmuje podkategorie; „Bez kategorii” też fiszki z nieznaną kategorią", async () => {
    const s = await device();
    const mat = await s.createCategory("Matematyka");
    const alg = await s.createCategory("Algebra", mat);
    const cats = await s.listCategories();
    const inMat = selectionMatcher(cats, mat);
    expect([inMat(mat), inMat(alg), inMat(null), inMat("x")]).toEqual([true, true, false, false]);
    const none = selectionMatcher(cats, UNCATEGORIZED);
    expect([none(null), none("nieznana"), none(alg)]).toEqual([true, true, false]);
    expect(selectionMatcher(cats, ALL)(null)).toBe(true);
  });

  it("migracja starej bazy: fiszki bez kategorii z P3, tagi zostają, znika dzienny limit", async () => {
    const driver = await sqlJsDriver();
    const s = new Store(driver);
    await s.init();
    await s.addCards([{ question: "q", answer: "a", tags: ["matma"] }], [], T);
    // Symulacja bazy z 0.12: bez kolumn kategorii, z ustawionym limitem.
    await driver.execute(`ALTER TABLE cards DROP COLUMN category`);
    await driver.execute(`ALTER TABLE cards DROP COLUMN priority`);
    await driver.execute(`INSERT INTO settings (key, value) VALUES ('newPerDay', '20')`);
    const again = new Store(driver);
    await again.init();
    const [c] = await again.listCards();
    expect(c).toMatchObject({ category: null, priority: 3, tags: ["matma"] });
    expect(await driver.select(`SELECT * FROM settings WHERE key = 'newPerDay'`)).toEqual([]);
  });
});

describe("import z kategoriami, priorytetem i stanem FSRS", () => {
  const AI = `pytanie,odpowiedź,ścieżka,priorytet,tagi
"1/2+1/3?","5/6","Matematyka/Ułamki","P1",""
"2^3?","8","Matematyka/Potęgi","P2","wzór"
"log 100?","2","Matematyka / Logarytmy","3",""
"dog?","pies","Angielski","",""
`;

  it("parsowanie nagłówka z AI: ścieżka, priorytet, tagi", () => {
    const r = parseCsv(AI);
    expect(r.skipped).toEqual([]);
    expect(r.cards.map((c) => [c.path, c.priority ?? null, c.tags])).toEqual([
      [["Matematyka", "Ułamki"], 1, []],
      [["Matematyka", "Potęgi"], 2, ["wzór"]],
      [["Matematyka", "Logarytmy"], 3, []],
      [["Angielski"], null, []],
    ]);
    expect(splitPath(" A /B> C\\D ")).toEqual(["A", "B", "C", "D"]);
    expect([parsePriority("p4"), parsePriority("9"), parsePriority(""), parsePriority("x")]).toEqual([4, 5, null, null]);
  });

  it("plan: nowe kategorie w kolejności z pliku, istniejące zostają na miejscu, nowe można przesunąć", async () => {
    const s = await device();
    const mat = await s.createCategory("matematyka");
    await s.createCategory("Ułamki", mat);
    await s.createCategory("Statystyka", mat);
    const cards = parseCsv(AI).cards;
    let plan = planImport(await s.listCategories(), cards.map((c) => c.path!));
    expect(newCategoryCount(plan)).toBe(3); // Potęgi, Logarytmy, Angielski
    const kids = (ref: string) => plan.children[ref].map((r) => plan.nodes[r].name);
    const matRef = "u:" + mat;
    expect(kids(PLAN_ROOT)).toEqual(["matematyka", "Angielski"]);
    expect(kids(matRef)).toEqual(["Ułamki", "Statystyka", "Potęgi", "Logarytmy"]);
    // Użytkownik przesuwa „Potęgi” przed „Statystykę”.
    const pot = plan.children[matRef][2];
    plan = moveInPlan(plan, pot, -1);
    expect(kids(matRef)).toEqual(["Ułamki", "Potęgi", "Statystyka", "Logarytmy"]);

    const byPath = await s.applyImportPlan(plan);
    await s.addCards(cards.map((c) => ({ ...c, category: byPath[pathKey(c.path!)] })), [], T);
    expect(await names(s)).toEqual(["matematyka", "  Ułamki", "  Potęgi", "  Statystyka", "  Logarytmy", "Angielski"]);
    const cats = await s.listCategories();
    const got = Object.fromEntries((await s.listCards()).map((c) => [c.question, [pathString(cats, c.category), c.priority, c.stage]]));
    expect(got).toEqual({
      "1/2+1/3?": ["matematyka/Ułamki", 1, "learn"],
      "2^3?": ["matematyka/Potęgi", 2, "learn"],
      "log 100?": ["matematyka/Logarytmy", 3, "learn"],
      "dog?": ["Angielski", 3, "learn"],
    });
    // Drugi import tej samej kategorii nie tworzy jej drugi raz.
    expect(newCategoryCount(planImport(cats, [["Matematyka", "ułamki", "Skracanie"]]))).toBe(1);
  });

  it("stan FSRS z pliku: fiszka idzie do Powtórki z zachowanym terminem (także przy pustym etapie)", async () => {
    const csv = `pytanie,odpowiedź,ścieżka,priorytet,tagi,termin,stabilność,trudność,ostatnia_powtórka,powtórki,pomyłki,etap
"A","1","X","P2","","2026-12-20","19.5","4.2","2026-12-01","3","1","Powtórka"
"B","2","X","","","2026-12-10","8","","2026-12-02","2","0",""
"C","3","X","","","2026-12-02","2.1","6","2026-12-01","1","0","Nauka 2/3"
"D","4","X","","","","","","","","",""
"E","5","X","","","15.12.2026","","","","","",""
`;
    const parsed = parseCsv(csv);
    const s = await device();
    const plan = planImport([], parsed.cards.map((c) => c.path!));
    const byPath = await s.applyImportPlan(plan);
    await s.addCards(parsed.cards.map((c) => ({ ...c, category: byPath[pathKey(c.path!)] })), [], T);
    const c = Object.fromEntries((await s.listCards()).map((k) => [k.question, k]));
    expect(c.A).toMatchObject({ stage: "review", dueDate: "2026-12-20", stability: 19.5, difficulty: 4.2, lastReviewed: "2026-12-01", repetitions: 3, lapses: 1, priority: 2, inPool: false });
    expect(c.B).toMatchObject({ stage: "review", dueDate: "2026-12-10", stability: 8, difficulty: 5, lastReviewed: "2026-12-02" });
    expect(c.C).toMatchObject({ stage: "learn", learnStreak: 2, stability: 2.1, lastReviewed: "2026-12-01" });
    expect(c.D).toMatchObject({ stage: "learn", lastReviewed: null, stability: null, learnStreak: 0 });
    // Sam termin (np. ręcznie wpisany, data po polsku) też wystarcza, żeby nie trafić do Nauki.
    expect(c.E).toMatchObject({ stage: "review", dueDate: "2026-12-15" });
    expect(c.E.stability).toBeGreaterThan(0);
    expect(await s.dueReviews("2026-12-20")).toHaveLength(3);
    // Do Nauki trafiają tylko C i D.
    expect((await s.learnPool()).map((k) => k.question).sort()).toEqual(["C", "D"]);
  });

  it("eksport → import zachowuje kategorie, kolejność, priorytet i stan nauki", async () => {
    const a = await device();
    const mat = await a.createCategory("Matematyka");
    const potegi = await a.createCategory("Potęgi", mat);
    const ulamki = await a.createCategory("Ułamki", mat, 0);
    await a.addCards([{ question: "2^3", answer: "8", tags: ["wzór"] }], [], T, { category: potegi, priority: 1 });
    await a.addCards([{ question: "1/2+1/2", answer: "1", tags: [] }], [], T, { category: ulamki, priority: 4 });
    await a.addCards([{ question: "bez", answer: "kategorii", tags: [] }], [], T);
    const [k] = (await a.listCards()).filter((c) => c.question === "2^3");
    await a.rateLearn(k, 5, T, true); // → Powtórka, jutro (bez stanu FSRS – oceny z Nauki go nie zmieniają)
    const [u] = (await a.listCards()).filter((c) => c.question === "1/2+1/2");
    await a.rateLearn(u, 4, T); // w Nauce, 1 kółko

    const csv = toCsv(toExportCards(await a.listCards(), await a.listCategories()));
    const lines = csv.split("\r\n");
    expect(lines[1]).toMatch(/^1\/2\+1\/2,1,Matematyka\/Ułamki,P4,,2026-12-01,,,2026-12-01,0,0,Nauka 1\/3$/);
    expect(lines[2]).toMatch(/^2\^3,8,Matematyka\/Potęgi,P1,wzór,2026-12-02,,,2026-12-01,0,0,Powtórka$/);
    expect(lines[3]).toBe("bez,kategorii,,P3,,,,,,,,");

    const b = await device();
    const parsed = parseCsv(csv);
    const byPath = await b.applyImportPlan(planImport([], parsed.cards.flatMap((c) => (c.path ? [c.path] : []))));
    await b.addCards(parsed.cards.map((c) => ({ ...c, category: c.path ? byPath[pathKey(c.path)] : null })), [], T);
    expect(await names(b)).toEqual(["Matematyka", "  Ułamki", "  Potęgi"]);
    const strip = async (s: Store) => {
      const cats = await s.listCategories();
      return (await s.listCards())
        .map((c) => ({ q: c.question, path: pathString(cats, c.category), p: c.priority, stage: c.stage, streak: c.learnStreak, due: c.dueDate, st: c.stability, d: c.difficulty, last: c.lastReviewed, reps: c.repetitions, tags: c.tags }))
        .sort((x, y) => x.q.localeCompare(y.q));
    };
    const before = await strip(a);
    const after = await strip(b);
    // Stabilność i trudność zaokrąglone w pliku do 4 miejsc.
    for (const x of [...before, ...after]) {
      x.st = x.st === null ? null : Number(x.st.toFixed(4));
      x.d = x.d === null ? null : Number(x.d.toFixed(4));
    }
    expect(after).toEqual(before);
    expect(after.find((x) => x.q === "2^3")?.due).toBe(addDays(T, 1));
  });
});

/** Chmura w pamięci (jak w sync.test.ts), z mapą kategorii w dokumencie użytkownika. */
function fakeCloud() {
  let clock = 1;
  const docs = new Map<string, { card: SyncCard; syncedAt: number }>();
  let meta: RemoteMeta | null = null;
  const remote: Remote = {
    async pullCards(since) {
      const out = [...docs.values()].filter((d) => since === null || d.syncedAt > since);
      return { cards: out.map((d) => structuredClone(d.card)), cursor: out.length ? Math.max(...out.map((d) => d.syncedAt)) : null };
    },
    async pushCards(cards) {
      for (const c of cards) docs.set(c.uid, { card: structuredClone(c), syncedAt: (clock += 1000) });
    },
    async getMeta() {
      return meta && structuredClone(meta);
    },
    async putMeta(p) {
      const m: RemoteMeta = meta ?? { settings: {}, settingsUpdatedAt: null, streakDays: [], categories: [] };
      m.streakDays = [...new Set([...m.streakDays, ...p.addDays])];
      if (p.settings) {
        m.settings = p.settings;
        m.settingsUpdatedAt = p.settingsUpdatedAt ?? null;
      }
      for (const c of p.categories ?? []) m.categories = [...m.categories.filter((x) => x.uid !== c.uid), structuredClone(c)];
      meta = m;
    },
  };
  return { remote, docs, getMeta: () => meta };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("synchronizacja kategorii", () => {
  it("drzewo, kolejność, kategoria i priorytet fiszek trafiają na drugie urządzenie; usunięcie też", async () => {
    const cloud = fakeCloud();
    const a = await device();
    const mat = await a.createCategory("Matematyka");
    const alg = await a.createCategory("Algebra", mat);
    await a.createCategory("Analiza", mat, 0);
    await a.addCards([{ question: "det?", answer: "wyznacznik", tags: [] }], [], T, { category: alg, priority: 1 });
    await syncOnce(a, cloud.remote, "u");
    expect(cloud.getMeta()?.categories).toHaveLength(3);

    const b = await device();
    await syncOnce(b, cloud.remote, "u");
    expect(await names(b)).toEqual(["Matematyka", "  Analiza", "  Algebra"]);
    const [card] = await b.listCards();
    expect(card).toMatchObject({ category: alg, priority: 1 });
    expect(await b.pendingChanges()).toEqual([]);

    // Zmiana kolejności na B → A.
    await tick();
    await b.moveCategory(alg, mat, 0);
    await syncOnce(b, cloud.remote, "u");
    await syncOnce(a, cloud.remote, "u");
    expect(await names(a)).toEqual(["Matematyka", "  Algebra", "  Analiza"]);

    // Usunięcie na A: fiszka przechodzi do rodzica, B dostaje to samo.
    await tick();
    await a.deleteCategory(alg);
    await syncOnce(a, cloud.remote, "u");
    await syncOnce(b, cloud.remote, "u");
    expect(await names(b)).toEqual(["Matematyka", "  Analiza"]);
    expect((await b.listCards())[0].category).toBe(mat);
  });

  it("ta sama kategoria utworzona osobno na dwóch urządzeniach = jedna kategoria", async () => {
    const cloud = fakeCloud();
    const a = await device();
    const matA = await a.createCategory("Matematyka");
    await a.createCategory("Ułamki", matA);
    await syncOnce(a, cloud.remote, "u");

    const b = await device();
    const matB = await b.createCategory("matematyka");
    const ulB = await b.createCategory("Ułamki", matB);
    await b.createCategory("Potęgi", matB);
    await b.addCards([{ question: "1/2?", answer: "pół", tags: [] }], [], T, { category: ulB });
    await syncOnce(b, cloud.remote, "u");
    expect(await names(b)).toEqual(["Matematyka", "  Ułamki", "  Potęgi"]);
    const catsB = await b.listCategories();
    const [card] = await b.listCards();
    expect(pathString(catsB, card.category)).toBe("Matematyka/Ułamki");

    await syncOnce(a, cloud.remote, "u");
    expect(await names(a)).toEqual(["Matematyka", "  Ułamki", "  Potęgi"]);
    const [onA] = await a.listCards();
    expect(onA.category).toBe(card.category);
  });

  it("zapis ze starszej wersji aplikacji (bez kategorii) nie kasuje kategorii fiszki", () => {
    const local = {
      uid: "x", updatedAt: "2026-12-01T10:00:00.000Z", deleted: false, question: "q", answer: "a", tags: [], suspended: false,
      repetitions: 0, interval: 0, stability: null, difficulty: null, lapses: 0, dueDate: T, lastReviewed: null, createdAt: T,
      stage: "learn" as const, learnStreak: 0, inPool: false, learnedDay: null, category: "kat", priority: 1, reviews: [],
    };
    const old = { ...local, updatedAt: "2026-12-01T11:00:00.000Z", category: undefined, priority: undefined, learnStreak: 1 };
    expect(mergeCard(local, old)).toMatchObject({ action: "take", push: true });
  });
});

describe("pasek postępu kategorii", () => {
  const T = "2026-12-01";
  const base = { suspended: false, inPool: false, learnStreak: 0, dueDate: T, stage: "learn" } as const;
  const c = (o: Partial<import("./db").Card>) => ({ ...base, interval: 0, lastReviewed: null, ...o }) as import("./db").Card;

  it("zielone = opanowane (odstęp 21+ dni), tak jak na ekranie Dziś", async () => {
    const { catProgress } = await import("./db");
    const p = catProgress(
      [
        c({ stage: "review", interval: 30, lastReviewed: "2026-11-01", dueDate: "2026-12-01" }), // opanowana, dziś Powtórka
        c({ stage: "review", interval: 21, lastReviewed: "2026-11-20", dueDate: "2026-12-11" }), // opanowana (granica)
        c({ stage: "review", interval: 5, lastReviewed: "2026-11-28", dueDate: "2026-12-03" }), // w Powtórce, krótki odstęp → w nauce
        c({ stage: "learn", lastReviewed: "2026-11-30", learnStreak: 1 }), // w nauce
        c({ inPool: true }), // jeszcze nieoceniana → do nauki
        c({}), // do nauki
        c({ suspended: true, stage: "review", interval: 40, lastReviewed: "2026-11-01" }), // wstrzymana – pomijana
      ],
      T,
    );
    expect(p).toEqual({ done: 2, learning: 2, todo: 2, due: 1 });
  });
});

describe("paski kafelków w Nauce, Powtórce i trybie swobodnym", () => {
  const T = "2026-12-01";
  const base = { suspended: false, inPool: false, learnStreak: 0, dueDate: T, stage: "learn" } as const;
  let id = 0;
  const c = (o: Partial<import("./db").Card>) => ({ ...base, id: ++id, interval: 0, lastReviewed: null, ...o }) as import("./db").Card;

  it("Powtórka: powtórzone dziś / do powtórzenia dziś", async () => {
    const { reviewTodayProgress } = await import("./db");
    const a = c({ stage: "review", dueDate: "2026-12-04", lastReviewed: T }); // powtórzona dziś
    const b = c({ stage: "learn", lastReviewed: T }); // dziś 1★ w Powtórce → wróciła do Nauki, też powtórzona
    const due = c({ stage: "review", dueDate: "2026-11-30", lastReviewed: "2026-11-20" });
    const later = c({ stage: "review", dueDate: "2026-12-05", lastReviewed: "2026-11-28" });
    const off = c({ stage: "review", dueDate: T, suspended: true });
    expect(reviewTodayProgress([a, b, due, later, off], new Set([a.id, b.id]), T)).toEqual({ done: 2, left: 1 });
  });

  it("Nauka: w Powtórce / wszystkie", async () => {
    const { learnProgress } = await import("./db");
    expect(learnProgress([c({ stage: "review" }), c({}), c({ inPool: true }), c({ stage: "review", suspended: true })])).toEqual({ inReview: 1, total: 3 });
  });

  it("Tryb swobodny: nauczone / w Powtórce / w Nauce / nowe", async () => {
    const { stageProgress } = await import("./db");
    const p = stageProgress([
      c({ stage: "review", interval: 30, lastReviewed: "2026-11-01" }),
      c({ stage: "review", interval: 5, lastReviewed: "2026-11-28" }),
      c({ stage: "learn", lastReviewed: "2026-11-30" }),
      c({}),
      c({}),
    ]);
    expect(p).toEqual({ mastered: 1, review: 1, learning: 1, fresh: 2 });
  });
});
