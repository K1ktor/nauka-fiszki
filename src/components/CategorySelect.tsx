import { Category, flatTree, PRIORITIES, UNCATEGORIZED_NAME } from "../lib/categories";

/** Lista wyboru kategorii fiszki (drzewo z wcięciami). Wartość "" = bez kategorii. */
export function CategorySelect({ cats, value, onChange, label = "Kategoria", placeholder }: {
  cats: Category[];
  value: string | null;
  onChange: (uid: string | null) => void;
  label?: string;
  /** Pierwsza, pusta pozycja (np. „Przenieś do…”), zamiast „Bez kategorii” jako domyślnej. */
  placeholder?: string;
}) {
  return (
    <select
      value={placeholder !== undefined && value === null ? "__placeholder" : value ?? ""}
      onChange={(e) => e.target.value !== "__placeholder" && onChange(e.target.value === "" ? null : e.target.value)}
      aria-label={label}
    >
      {placeholder !== undefined && <option value="__placeholder" disabled>{placeholder}</option>}
      <option value="">{UNCATEGORIZED_NAME}</option>
      {flatTree(cats).map(({ cat, depth }) => (
        <option key={cat.uid} value={cat.uid}>{"   ".repeat(depth)}{cat.name}</option>
      ))}
    </select>
  );
}

export const PRIORITY_HINT: Record<number, string> = { 1: "najważniejsze", 2: "ważne", 3: "zwykłe", 4: "mniej ważne", 5: "na końcu" };

export function PrioritySelect({ value, onChange, placeholder }: { value: number | null; onChange: (p: number) => void; placeholder?: string }) {
  return (
    <select value={value ?? "__placeholder"} onChange={(e) => e.target.value !== "__placeholder" && onChange(Number(e.target.value))} aria-label="Priorytet">
      {placeholder !== undefined && <option value="__placeholder" disabled>{placeholder}</option>}
      {PRIORITIES.map((p) => (
        <option key={p} value={p}>P{p} – {PRIORITY_HINT[p]}</option>
      ))}
    </select>
  );
}
