import { describe, expect, it } from "vitest";
import { aiPrompt, promptTree } from "./ImportView";
import { Category } from "../lib/categories";

/** Buduje kategorie z listy pełnych ścieżek (kolejność = kolejność w drzewie). */
function fromPaths(paths: string[]): Category[] {
  const cats: Category[] = [];
  const byPath = new Map<string, string>();
  for (const p of paths) {
    const parts = p.split("/");
    const parentPath = parts.slice(0, -1).join("/");
    const parent = parentPath ? byPath.get(parentPath)! : null;
    const uid = `c${cats.length}`;
    cats.push({ uid, name: parts[parts.length - 1], parent, position: cats.filter((c) => c.parent === parent).length });
    byPath.set(p, uid);
  }
  return cats;
}

describe("aiPrompt", () => {
  const cats = fromPaths(["Matematyka", "Matematyka/Algebra", "Matematyka/Algebra/Macierze", "Matematyka/Analiza", "AI", "AI/NLP"]);

  it("wypisuje drzewo kategorii wcięciami, w kolejności nauki", () => {
    expect(promptTree(cats)).toBe("Matematyka\n  Algebra\n    Macierze\n  Analiza\nAI\n  NLP");
  });

  it("zawiera wszystkie zasady i nagłówek CSV", () => {
    const p = aiPrompt(cats);
    expect(p).toContain("pytanie,odpowiedź,ścieżka,priorytet,tagi");
    for (const s of ['""', "/", "P1–P5", "|", "LaTeX", "a/b", "języku materiałów", "kolejność nauki"]) expect(p).toContain(s);
    expect(p.trimEnd().endsWith("Materiały:")).toBe(true);
  });

  it("bez kategorii nie dodaje sekcji drzewa", () => {
    expect(aiPrompt([])).not.toContain("Moje kategorie");
  });
});
