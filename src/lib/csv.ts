import { parsePriority, splitPath } from "./categories";
import type { Stage } from "./learn";

/** Stan FSRS i etap zapisany w CSV (eksport z aplikacji). */
export interface ImportedState {
  dueDate: string | null;
  stability: number | null;
  difficulty: number | null;
  lastReviewed: string | null;
  repetitions: number;
  lapses: number;
  /** Etap z kolumny „etap” (null = nie podano). */
  stage: Stage | null;
  /** Kółka w Nauce (0–3). */
  learnStreak: number;
}

export interface ParsedCard {
  question: string;
  answer: string;
  tags: string[];
  /** Ścieżka kategorii, np. ["Matematyka", "Algebra liniowa"] (brak = bez kategorii). */
  path?: string[];
  /** Priorytet 1–5 (brak = domyślny). */
  priority?: number | null;
  /** Stan nauki z eksportu (brak = nowa fiszka). */
  state?: ImportedState | null;
}

export interface CsvParseResult {
  cards: ParsedCard[];
  /** Numery wierszy (od 1), które pominięto, z powodem. */
  skipped: { line: number; reason: string }[];
  delimiter: string;
}

type Column = "q" | "a" | "tags" | "path" | "priority" | "due" | "stability" | "difficulty" | "last" | "reps" | "lapses" | "stage";

/** Nazwy kolumn w nagłówku (bez polskich znaków, małymi literami, spacje i myślniki jako „_”). */
const COLUMN_NAMES: Record<string, Column> = {
  pytanie: "q", question: "q", przod: "q", front: "q",
  odpowiedz: "a", answer: "a", tyl: "a", back: "a",
  tagi: "tags", tags: "tags", tag: "tags",
  sciezka: "path", kategoria: "path", path: "path", category: "path",
  priorytet: "priority", priority: "priority",
  termin: "due", due: "due", due_date: "due",
  stabilnosc: "stability", stability: "stability",
  trudnosc: "difficulty", difficulty: "difficulty",
  ostatnia_powtorka: "last", last_review: "last", last_reviewed: "last",
  powtorki: "reps", repetitions: "reps", reps: "reps",
  pomylki: "lapses", lapses: "lapses",
  etap: "stage", stage: "stage",
};

export function columnKey(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s-]+/g, "_");
}

/** Kolumny eksportu (i nagłówek, którego oczekuje prompt AI – pierwsze cztery/pięć). */
export const CSV_HEADER = ["pytanie", "odpowiedź", "ścieżka", "priorytet", "tagi", "termin", "stabilność", "trudność", "ostatnia_powtórka", "powtórki", "pomyłki", "etap"];

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_PL_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

function parseDayField(raw: string | undefined): string | null {
  const s = (raw ?? "").trim().slice(0, 10);
  if (DAY_RE.test(s)) return s;
  const m = DAY_PL_RE.exec((raw ?? "").trim());
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function parseNum(raw: string | undefined): number | null {
  const s = (raw ?? "").trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** „Nauka 2/3”, „Nauka ●●○”, „Powtórka” → etap i kółka. */
export function parseStage(raw: string | undefined): { stage: Stage | null; streak: number } {
  const s = columnKey(raw ?? "");
  if (s.startsWith("powt") || s === "review") return { stage: "review", streak: 0 };
  if (s.startsWith("nauk") || s === "learn") {
    const m = /(\d)\s*\/\s*\d/.exec(raw ?? "");
    const dots = ((raw ?? "").match(/●/g) ?? []).length;
    return { stage: "learn", streak: Math.min(3, Math.max(0, m ? Number(m[1]) : dots)) };
  }
  return { stage: null, streak: 0 };
}

/**
 * Stan nauki z wiersza. Puste pola FSRS = nowa fiszka (null). Fiszka z wypełnionym stanem FSRS idzie do Powtórki
 * z zachowanym terminem (także przy pustym „etap”) – do Nauki tylko, gdy „etap” mówi wprost „Nauka”.
 */
function parseState(get: (c: Column) => string | undefined): ImportedState | null {
  const dueDate = parseDayField(get("due"));
  const stability = parseNum(get("stability"));
  const lastReviewed = parseDayField(get("last"));
  const { stage, streak } = parseStage(get("stage"));
  const hasFsrs = dueDate !== null || stability !== null || lastReviewed !== null;
  if (!hasFsrs) return stage === "learn" && streak > 0 ? emptyLearnState(streak) : null;
  const difficulty = parseNum(get("difficulty"));
  return {
    dueDate,
    stability: stability !== null && stability > 0 ? stability : null,
    difficulty: difficulty !== null ? Math.min(10, Math.max(1, difficulty)) : null,
    lastReviewed,
    repetitions: Math.max(0, Math.floor(parseNum(get("reps")) ?? 0)),
    lapses: Math.max(0, Math.floor(parseNum(get("lapses")) ?? 0)),
    stage: stage === "learn" ? "learn" : "review",
    learnStreak: stage === "learn" ? streak : 0,
  };
}

const emptyLearnState = (streak: number): ImportedState => ({
  dueDate: null, stability: null, difficulty: null, lastReviewed: null, repetitions: 0, lapses: 0, stage: "learn", learnStreak: streak,
});

/**
 * Parsuje CSV. Bez nagłówka: pytanie,odpowiedź[,tagi]. Z nagłówkiem (pierwsza kolumna „pytanie”) kolumny są
 * rozpoznawane po nazwach: pytanie, odpowiedź, ścieżka, priorytet, tagi oraz stan FSRS z eksportu
 * (termin, stabilność, trudność, ostatnia_powtórka, powtórki, pomyłki, etap).
 * - separator wykrywany automatycznie: przecinek, średnik lub tabulator
 * - pola mogą być w cudzysłowach ("a, b" lub "a ""cytat"" b"), także wieloliniowe
 * - tagi rozdzielone znakiem | (np. "biologia|komórka"), ścieżka kategorii znakiem / (np. "Matematyka/Ułamki")
 */
export function parseCsv(text: string): CsvParseResult {
  // BOM oraz linie ``` – czat AI czasem i tak opakowuje odpowiedź w blok kodu.
  const clean = text.replace(/^﻿/, "").replace(/^[ \t]*```[^\n]*\n?/gm, "");
  const delimiter = detectDelimiter(clean);
  const rows = splitRows(clean, delimiter);
  const cards: ParsedCard[] = [];
  const skipped: CsvParseResult["skipped"] = [];

  let columns: (Column | null)[] | null = null;
  let first = true;
  rows.forEach(({ fields, line }) => {
    if (fields.every((f) => f.trim() === "")) return;
    if (first) {
      first = false;
      if (COLUMN_NAMES[columnKey(fields[0])] === "q") {
        columns = fields.map((f) => COLUMN_NAMES[columnKey(f)] ?? null);
        return;
      }
    }
    const cols: (Column | null)[] | null = columns;
    const get = (c: Column): string | undefined => {
      if (!cols) return c === "q" ? fields[0] : c === "a" ? fields[1] : c === "tags" ? fields.slice(2).join("|") : undefined;
      const parts = cols.flatMap((name, i) => (name === c && fields[i] !== undefined ? [fields[i]] : []));
      return parts.length === 0 ? undefined : parts.join(c === "tags" ? "|" : " ");
    };
    const question = (get("q") ?? "").trim();
    const answer = (get("a") ?? "").trim();
    if (!question || !answer) {
      skipped.push({ line, reason: !question ? "brak pytania" : "brak odpowiedzi" });
      return;
    }
    const card: ParsedCard = { question, answer, tags: parseTags(get("tags") ?? "") };
    if (cols) {
      const path = splitPath(get("path") ?? "");
      if (path.length > 0) card.path = path;
      const p = parsePriority(get("priority"));
      if (p !== null) card.priority = p;
      const st = parseState(get);
      if (st) card.state = st;
    }
    cards.push(card);
  });

  return { cards, skipped, delimiter };
}

export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw.split(/[|,;]/)) {
    const name = normalizeTag(t);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

export function normalizeTag(t: string): string {
  return t.trim().replace(/^#/, "").replace(/\s+/g, " ").toLowerCase();
}

function detectDelimiter(text: string): string {
  // Liczymy separatory poza cudzysłowami w pierwszej linii.
  let inQuotes = false;
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  if (counts["\t"] > 0 && counts["\t"] >= counts[","]) return "\t";
  if (counts[";"] > counts[","]) return ";";
  return ",";
}

function splitRows(text: string, delim: string): { fields: string[]; line: number }[] {
  const rows: { fields: string[]; line: number }[] = [];
  let field = "";
  let fields: string[] = [];
  let inQuotes = false;
  let line = 1;
  let rowStart = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
    } else if (ch === delim) {
      fields.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      fields.push(field);
      rows.push({ fields, line: rowStart });
      fields = [];
      field = "";
      line++;
      rowStart = line;
    } else field += ch;
  }
  if (field !== "" || fields.length > 0) {
    fields.push(field);
    rows.push({ fields, line: rowStart });
  }
  return rows;
}

function csvField(s: string): string {
  return /[",\r\n;\t]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface ExportCard {
  question: string;
  answer: string;
  tags: string[];
  /** Ścieżka kategorii („Matematyka/Ułamki”, pusta = bez kategorii). */
  path: string;
  priority: number;
  stage: Stage;
  learnStreak: number;
  stability: number | null;
  difficulty: number | null;
  dueDate: string;
  lastReviewed: string | null;
  repetitions: number;
  lapses: number;
}

const num = (n: number | null, digits: number) => (n === null ? "" : String(Number(n.toFixed(digits))));

/**
 * Eksport do CSV zgodnego z importem: kategoria, priorytet i stan FSRS (termin, stabilność, trudność, ostatnia
 * powtórka, liczba powtórek i pomyłek) oraz etap. Nowa fiszka (jeszcze nieoceniana) ma te pola puste.
 * Z BOM, żeby Excel poprawnie pokazał polskie znaki.
 */
export function toCsv(cards: ExportCard[]): string {
  const lines = [CSV_HEADER.join(",")];
  for (const c of cards) {
    const fresh = c.lastReviewed === null;
    const stage = c.stage === "review" ? "Powtórka" : fresh && c.learnStreak === 0 ? "" : `Nauka ${c.learnStreak}/3`;
    lines.push(
      [
        c.question, c.answer, c.path, `P${c.priority}`, c.tags.join("|"),
        fresh && c.stage === "learn" ? "" : c.dueDate,
        num(c.stability, 4), num(c.difficulty, 4), c.lastReviewed ?? "",
        fresh ? "" : String(c.repetitions), fresh ? "" : String(c.lapses), stage,
      ].map(csvField).join(","),
    );
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
