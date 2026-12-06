import { describe, expect, it } from "vitest";
import { DEFAULT_REMINDER_PREFS, outOfQuiet, planReminders, plural, ReminderFacts, inQuiet, dailyText, streakText, newCardsText, weeklyText } from "./reminders";

const facts = (p: Partial<ReminderFacts> = {}): ReminderFacts => ({
  today: "2026-12-07", // poniedziałek
  reviewDue: [],
  perCard: 15,
  newCards: null,
  learnedToday: false,
  streak: 0,
  studiedToday: false,
  week: { learned: 0, ratings: 0, avg: null },
  ...p,
});
const morning = new Date(2026, 11, 7, 9, 0);
const hm = (d: Date) => `${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

describe("odmiana i teksty", () => {
  it("odmienia liczebniki", () => {
    expect([1, 2, 4, 5, 12, 13, 22, 25, 112].map((n) => plural(n, "fiszka", "fiszki", "fiszek"))).toEqual(
      ["fiszka", "fiszki", "fiszki", "fiszek", "fiszek", "fiszek", "fiszki", "fiszek", "fiszek"],
    );
  });
  it("codzienne przypomnienie z szacowanym czasem", () => {
    expect(dailyText(23, 13, true).body).toBe("Masz dziś 23 fiszki do powtórki. To zajmie około 5 minut.");
    expect(dailyText(1, 15, true).body).toBe("Masz dziś 1 fiszkę do powtórki. To zajmie około 1 minutę.");
  });
  it("seria i nowe fiszki", () => {
    expect(streakText(12, new Date(2026, 11, 7, 21, 0)).body).toBe("Twoja seria trwa już 12 dni. Nie przerywaj jej, zostały 3 godziny!");
    expect(streakText(1, new Date(2026, 11, 7, 18, 30)).body).toBe("Twoja seria trwa już 1 dzień. Nie przerywaj jej, zostało 5 godzin!");
    expect(newCardsText(10, "Angielski").body).toBe("Czeka na Ciebie 10 nowych fiszek z kategorii Angielski.");
    expect(newCardsText(3, null).body).toBe("Czekają na Ciebie 3 nowe fiszki.");
  });
  it("podsumowanie tygodnia", () => {
    expect(weeklyText({ learned: 45, ratings: 120, avg: 4.21 }).body).toBe("W tym tygodniu nauczone fiszki: 45, średnia ocen: 4,2★, 120 ocen.");
    expect(weeklyText({ learned: 0, ratings: 0, avg: null }).body).toContain("nie było nauki");
  });
});

describe("cisza nocna", () => {
  const q = [22 * 60, 8 * 60] as const;
  it("rozpoznaje ciszę przez północ", () => {
    expect(inQuiet(23 * 60, ...q)).toBe(true);
    expect(inQuiet(7 * 60, ...q)).toBe(true);
    expect(inQuiet(12 * 60, ...q)).toBe(false);
  });
  it("przesuwa w obrębie dnia: rano na koniec ciszy, wieczorem przed jej początek", () => {
    expect(outOfQuiet(6 * 60, ...q)).toBe(8 * 60);
    expect(outOfQuiet(23 * 60, ...q)).toBe(21 * 60 + 30);
    expect(outOfQuiet(18 * 60, ...q)).toBe(18 * 60);
  });
});

describe("planReminders", () => {
  it("wyłączone = nic", () => {
    expect(planReminders(facts({ reviewDue: ["2026-12-07"] }), { ...DEFAULT_REMINDER_PREFS, enabled: false }, morning)).toEqual([]);
  });

  it("codzienne: zaległości sumują się na kolejne dni, dni bez powtórek pomija", () => {
    const list = planReminders(facts({ reviewDue: ["2026-12-05", "2026-12-07", "2026-12-09"] }), { ...DEFAULT_REMINDER_PREFS, weekly: false }, morning);
    const daily = list.filter((n) => n.kind === "daily");
    expect(daily[0].body).toContain("2 fiszki");
    expect(hm(daily[0].at)).toBe("7 18:00");
    expect(daily[2].body).toContain("3 fiszki");
    expect(daily.length).toBe(14);
  });

  it("nic do powtórki dziś = brak przypomnienia dziś", () => {
    const list = planReminders(facts({ reviewDue: ["2026-12-08"] }), DEFAULT_REMINDER_PREFS, morning);
    expect(list.filter((n) => n.kind === "daily").map((n) => hm(n.at))[0]).toBe("8 18:00");
  });

  it("przypomnienie w ciszy nocnej przesuwa się przed ciszę", () => {
    const list = planReminders(facts({ reviewDue: ["2026-12-07"] }), { ...DEFAULT_REMINDER_PREFS, time: "23:15" }, morning);
    expect(hm(list.find((n) => n.kind === "daily")!.at)).toBe("7 21:30");
  });

  it("pora, która już minęła, nie jest planowana", () => {
    const evening = new Date(2026, 11, 7, 19, 0);
    const list = planReminders(facts({ reviewDue: ["2026-12-07"] }), DEFAULT_REMINDER_PREFS, evening);
    expect(hm(list.find((n) => n.kind === "daily")!.at)).toBe("8 18:00");
  });

  it("seria: dziś niezaliczone → wieczorem dziś; zaliczone → jutro", () => {
    const a = planReminders(facts({ streak: 12 }), DEFAULT_REMINDER_PREFS, morning).filter((n) => n.kind === "streak");
    expect(a.map((n) => hm(n.at))).toEqual(["7 21:00"]);
    expect(a[0].body).toContain("12 dni");
    const b = planReminders(facts({ streak: 13, studiedToday: true }), DEFAULT_REMINDER_PREFS, morning).filter((n) => n.kind === "streak");
    expect(b.map((n) => hm(n.at))).toEqual(["8 21:00"]);
    expect(planReminders(facts({ streak: 0 }), DEFAULT_REMINDER_PREFS, morning).some((n) => n.kind === "streak")).toBe(false);
  });

  it("nowe fiszki: 2 h po przypomnieniu, dziś pominięte po Nauce", () => {
    const nc = { count: 10, category: "Angielski" };
    const a = planReminders(facts({ newCards: nc }), DEFAULT_REMINDER_PREFS, morning).filter((n) => n.kind === "newCards");
    expect(hm(a[0].at)).toBe("7 20:00");
    const b = planReminders(facts({ newCards: nc, learnedToday: true }), DEFAULT_REMINDER_PREFS, morning).filter((n) => n.kind === "newCards");
    expect(hm(b[0].at)).toBe("8 20:00");
  });

  it("podsumowanie w najbliższą niedzielę, po nim – za tydzień", () => {
    const a = planReminders(facts({ week: { learned: 5, ratings: 40, avg: 4 } }), DEFAULT_REMINDER_PREFS, morning).find((n) => n.kind === "weekly")!;
    expect(hm(a.at)).toBe("13 19:00");
    expect(a.at.getDay()).toBe(0);
    expect(a.body).toContain("nauczone fiszki: 5");
    const sundayNight = new Date(2026, 11, 13, 20, 0);
    const b = planReminders(facts({ today: "2026-12-13", week: { learned: 5, ratings: 40, avg: 4 } }), DEFAULT_REMINDER_PREFS, sundayNight).find((n) => n.kind === "weekly")!;
    expect(hm(b.at)).toBe("20 19:00");
    expect(b.body).toContain("nie było nauki");
  });

  it("identyfikatory są unikalne", () => {
    const list = planReminders(
      facts({ reviewDue: ["2026-12-07"], newCards: { count: 2, category: null }, streak: 3, week: { learned: 1, ratings: 1, avg: 5 } }),
      DEFAULT_REMINDER_PREFS,
      morning,
    );
    expect(new Set(list.map((n) => n.id)).size).toBe(list.length);
  });
});
