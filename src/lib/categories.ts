// Drzewo kategorii (0.13.0).
//
// Kategoria ma nazwę, rodzica i pozycję wśród rodzeństwa. Kolejność nauki trzymamy w drzewie, a nie w fiszkach:
// wstawienie nowej kategorii pomiędzy istniejące zmienia tylko pozycje rodzeństwa, nic w fiszkach.
// Fiszka należy do jednej kategorii (zwykle najniższego poziomu) i ma priorytet P1–P5 (P1 = najważniejszy).
// Fiszki bez kategorii (także stare, sprzed 0.13.0) są w „Bez kategorii”.

export interface Category {
  uid: string;
  name: string;
  /** Rodzic (null = najwyższy poziom). */
  parent: string | null;
  /** Kolejność wśród rodzeństwa (rosnąco). */
  position: number;
}

/** Kategoria z danymi do synchronizacji (usunięte zostają jako „nagrobki”). */
export interface CategoryRecord extends Category {
  updatedAt: string;
  deleted: boolean;
}

/** Wybór w Nauce / Powtórce: wszystko, fiszki bez kategorii albo kategoria z podkategoriami (jej uid). */
export type CatSel = string;
export const ALL: CatSel = "*";
export const UNCATEGORIZED: CatSel = "";
export const UNCATEGORIZED_NAME = "Bez kategorii";

export const MIN_PRIORITY = 1;
export const MAX_PRIORITY = 5;
export const DEFAULT_PRIORITY = 3;
export const PRIORITIES = [1, 2, 3, 4, 5] as const;

export function clampPriority(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_PRIORITY;
  return Math.min(MAX_PRIORITY, Math.max(MIN_PRIORITY, v));
}

/** Priorytety pokazywane w Nauce, zapisane jako „1,2,3”. Puste/niepoprawne → wszystkie. */
export function parsePriorities(raw: string | undefined | null): number[] {
  const set = new Set((raw ?? "").split(",").map((x) => Math.round(Number(x))).filter((n) => n >= MIN_PRIORITY && n <= MAX_PRIORITY));
  return set.size > 0 ? [...set].sort((a, b) => a - b) : [...PRIORITIES];
}

/** „P2”, „p2”, „2” → 2; puste albo niepoprawne → null. */
export function parsePriority(raw: string | undefined): number | null {
  const m = /^\s*p?\s*(\d+)\s*$/i.exec(raw ?? "");
  return m ? clampPriority(Number(m[1])) : null;
}

const bySiblingOrder = (a: Category, b: Category) => a.position - b.position || a.name.localeCompare(b.name, "pl");

export function childrenOf(cats: Category[], parent: string | null): Category[] {
  return cats.filter((c) => c.parent === parent).sort(bySiblingOrder);
}

/**
 * Kategorie z rodzicem, którego nie ma (np. rodzic usunięty na innym urządzeniu) traktujemy jak najwyższy poziom,
 * a cykle (dwa urządzenia przeniosły kategorie „w siebie”) rozcinamy – drzewo zawsze jest drzewem.
 */
export function normalizeTree<T extends Category>(cats: T[]): T[] {
  const byUid = new Map(cats.map((c) => [c.uid, c]));
  return cats.map((c) => {
    if (c.parent === null) return c;
    const seen = new Set([c.uid]);
    let p: string | null = c.parent;
    while (p !== null) {
      const parent = byUid.get(p);
      if (!parent || seen.has(p)) return { ...c, parent: null };
      seen.add(p);
      p = parent.parent;
    }
    return c;
  });
}

/** Kategoria i wszystkie jej podkategorie. */
export function descendants(cats: Category[], uid: string): Set<string> {
  const out = new Set<string>([uid]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of cats) {
      if (c.parent !== null && out.has(c.parent) && !out.has(c.uid)) {
        out.add(c.uid);
        grew = true;
      }
    }
  }
  return out;
}

/** Kolejność całego drzewa (w głąb: kategoria, potem jej podkategorie po kolei). */
export function treeOrder(cats: Category[]): Map<string, number> {
  const order = new Map<string, number>();
  const walk = (parent: string | null) => {
    for (const c of childrenOf(cats, parent)) {
      order.set(c.uid, order.size);
      walk(c.uid);
    }
  };
  walk(null);
  return order;
}

/** Drzewo spłaszczone do listy z poziomem zagnieżdżenia (do list wyboru). */
export function flatTree(cats: Category[]): { cat: Category; depth: number }[] {
  const out: { cat: Category; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const c of childrenOf(cats, parent)) {
      out.push({ cat: c, depth });
      walk(c.uid, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Ścieżka od najwyższego poziomu do kategorii (włącznie). */
export function pathOf(cats: Category[], uid: string | null): Category[] {
  const byUid = new Map(cats.map((c) => [c.uid, c]));
  const out: Category[] = [];
  const seen = new Set<string>();
  let cur = uid === null ? undefined : byUid.get(uid);
  while (cur && !seen.has(cur.uid)) {
    seen.add(cur.uid);
    out.unshift(cur);
    cur = cur.parent === null ? undefined : byUid.get(cur.parent);
  }
  return out;
}

export const PATH_SEP = "/";

export function pathString(cats: Category[], uid: string | null): string {
  return pathOf(cats, uid).map((c) => c.name).join(PATH_SEP);
}

export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

const nameKey = (s: string) => normalizeName(s).toLocaleLowerCase("pl");

/** „Matematyka / Algebra liniowa / Macierze” (albo z „>”) → nazwy kolejnych poziomów. */
export function splitPath(raw: string): string[] {
  return raw.split(/[/>\\]/).map(normalizeName).filter(Boolean);
}

/** Klucz ścieżki (bez rozróżniania wielkości liter). */
export function pathKey(names: string[]): string {
  return names.map(nameKey).join("\u0000");
}

/** Istniejąca kategoria o danej ścieżce (porównanie nazw bez wielkości liter) albo null. */
export function findPath(cats: Category[], names: string[]): string | null {
  let parent: string | null = null;
  for (const n of names) {
    const hit: Category | undefined = childrenOf(cats, parent).find((c) => nameKey(c.name) === nameKey(n));
    if (!hit) return null;
    parent = hit.uid;
  }
  return parent;
}

/** Fiszka wskazuje kategorię, której (jeszcze) nie ma lokalnie – pokazujemy ją jak „Bez kategorii”. */
export function effectiveCategory(category: string | null, known: Set<string>): string | null {
  return category !== null && known.has(category) ? category : null;
}

/** Funkcja sprawdzająca, czy kategoria fiszki należy do wyboru (kategoria z podkategoriami). */
export function selectionMatcher(cats: Category[], sel: CatSel): (category: string | null) => boolean {
  if (sel === ALL) return () => true;
  const known = new Set(cats.map((c) => c.uid));
  if (sel === UNCATEGORIZED) return (c) => effectiveCategory(c, known) === null;
  const set = descendants(cats, sel);
  return (c) => c !== null && set.has(c);
}

/**
 * Porównanie fiszek w kolejce Nauki: najpierw kolejność kategorii w drzewie (fiszki bez kategorii na końcu),
 * potem priorytet (P1 najpierw), potem kolejność dodania.
 */
export function learnOrder(cats: Category[]): (a: OrderedCard, b: OrderedCard) => number {
  const order = treeOrder(cats);
  const rank = (c: string | null) => (c !== null && order.has(c) ? order.get(c)! : Number.MAX_SAFE_INTEGER);
  return (a, b) => rank(a.category) - rank(b.category) || a.priority - b.priority || a.id - b.id;
}

export interface OrderedCard {
  id: number;
  category: string | null;
  priority: number;
}

// ───────────── Import: plan nowych kategorii ─────────────

/** Węzeł planu: istniejąca kategoria („u:uid”) albo nowa („n:klucz ścieżki”). */
export type PlanRef = string;
export const PLAN_ROOT = "root";

export interface PlanNode {
  ref: PlanRef;
  name: string;
  isNew: boolean;
  /** Ile importowanych fiszek trafia bezpośrednio do tej kategorii. */
  cards: number;
  /** Czy ścieżka z importu przechodzi przez ten węzeł (istniejące rodzeństwo pokazujemy tylko dla orientacji). */
  touched: boolean;
}

export interface ImportPlan {
  nodes: Record<PlanRef, PlanNode>;
  /** Dzieci każdego rodzica w kolejności (tylko rodzice, przez których przechodzi import). */
  children: Record<PlanRef, PlanRef[]>;
  /** Ścieżka fiszki (klucz) → węzeł planu. */
  byPath: Record<string, PlanRef>;
}

/**
 * Plan importu: istniejące kategorie zachowują miejsce, nowe dopisujemy na koniec rodzeństwa w kolejności
 * pierwszego wystąpienia w pliku (AI układa wiersze od podstaw). Kolejność nowych można potem zmienić (moveInPlan).
 */
export function planImport(cats: Category[], paths: string[][]): ImportPlan {
  const plan: ImportPlan = { nodes: {}, children: {}, byPath: {} };
  const kids = (ref: PlanRef, parentUid: string | null | undefined): PlanRef[] => {
    if (!plan.children[ref]) {
      plan.children[ref] = parentUid === undefined ? [] : childrenOf(cats, parentUid).map((c) => {
        const r = "u:" + c.uid;
        plan.nodes[r] ??= { ref: r, name: c.name, isNew: false, cards: 0, touched: false };
        return r;
      });
    }
    return plan.children[ref];
  };
  for (const names of paths) {
    if (names.length === 0) continue;
    let parentRef: PlanRef = PLAN_ROOT;
    let parentUid: string | null | undefined = null; // undefined = rodzic jest nową kategorią
    for (let i = 0; i < names.length; i++) {
      const list = kids(parentRef, parentUid);
      const key = pathKey(names.slice(0, i + 1));
      let ref = list.find((r) => nameKey(plan.nodes[r].name) === nameKey(names[i]));
      if (!ref) {
        ref = "n:" + key;
        plan.nodes[ref] = { ref, name: names[i], isNew: true, cards: 0, touched: true };
        list.push(ref);
      }
      plan.nodes[ref].touched = true;
      parentUid = ref.startsWith("u:") ? ref.slice(2) : undefined;
      parentRef = ref;
    }
    plan.nodes[parentRef].cards++;
    plan.byPath[pathKey(names)] = parentRef;
  }
  return plan;
}

export function newCategoryCount(plan: ImportPlan): number {
  return Object.values(plan.nodes).filter((n) => n.isNew).length;
}

/** Przesuwa nową kategorię o jedno miejsce wśród rodzeństwa (także przed istniejące). */
export function moveInPlan(plan: ImportPlan, ref: PlanRef, dir: -1 | 1): ImportPlan {
  for (const [parent, list] of Object.entries(plan.children)) {
    const i = list.indexOf(ref);
    if (i < 0) continue;
    const j = i + dir;
    if (j < 0 || j >= list.length) return plan;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return { ...plan, children: { ...plan.children, [parent]: next } };
  }
  return plan;
}
