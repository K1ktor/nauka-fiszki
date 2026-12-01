import { useEffect, useMemo, useState } from "react";
import { Store } from "../lib/db";
import { parseCsv, parseTags } from "../lib/csv";
import { Category, flatTree, ImportPlan, moveInPlan, newCategoryCount, pathKey, PATH_SEP, PLAN_ROOT, PlanRef, planImport } from "../lib/categories";
import { toDay } from "../lib/dates";
import { CategorySelect } from "./CategorySelect";
import { CHATGPT_URL, CLAUDE_URL, copyText, openExternal } from "../lib/external";
import { CLAUDE_COLOR, CLAUDE_PATH, OPENAI_PATH } from "../lib/logos";
import { sfx } from "../lib/sounds";
import RichText from "./RichText";

interface Props {
  store: Store;
  onImported: () => void;
}

/** Ile istniejących kategorii najwyżej wklejamy do promptu (żeby nie był ogromny). */
const PROMPT_MAX_CATEGORIES = 200;

/**
 * Prompt dla czatu AI: AI ustawia ścieżkę kategorii (kolejność kategorii = kolejność wierszy, od podstaw)
 * i priorytet każdej fiszki. Dostaje listę istniejących kategorii, żeby dopasować nowe fiszki do drzewa.
 */
export function aiPrompt(cats: Category[]): string {
  const paths = flatTree(cats).map(({ cat }) => cat).map((c) => {
    const names: string[] = [];
    let cur: Category | undefined = c;
    while (cur) {
      names.unshift(cur.name);
      cur = cur.parent === null ? undefined : cats.find((x) => x.uid === cur!.parent);
    }
    return names.join(PATH_SEP);
  });
  const existing = paths.length === 0 ? "" : `
Moje istniejące kategorie (w kolejności nauki). Jeśli materiał pasuje do którejś, użyj dokładnie tej ścieżki; nowe kategorie dopisz w odpowiednim miejscu drzewa:
${paths.slice(0, PROMPT_MAX_CATEGORIES).map((p) => `- ${p}`).join("\n")}${paths.length > PROMPT_MAX_CATEGORIES ? "\n- …" : ""}
`;
  return `Z materiałów, które wkleję poniżej, utwórz fiszki do nauki.
Zwróć wyłącznie dane CSV – bez komentarzy i bloku kodu. Pierwszy wiersz to dokładnie ten nagłówek:
pytanie,odpowiedź,ścieżka,priorytet,tagi
Każdy kolejny wiersz to jedna fiszka, np.:
"Ile to $1/2 + 1/3$?","$5/6$","Matematyka/Ułamki/Dodawanie ułamków","P1",""
Zasady:
- każde pole ujmij w cudzysłów, a cudzysłów wewnątrz pola zapisz podwójnie ("")
- ścieżka to kategoria fiszki od ogólnej do szczegółowej, poziomy oddzielone znakiem / (np. "Matematyka/Algebra liniowa/Macierze"); fiszkę przypisz do najniższego poziomu
- kolejność kategorii = kolejność nauki: ułóż wiersze tak, żeby kategorie, które trzeba znać wcześniej (podstawy), były w pliku przed tymi, które z nich korzystają
- priorytet od P1 do P5: P1 = najważniejsze, podstawowe rzeczy, bez których nie da się iść dalej; P3 = zwykłe; P5 = szczegóły i ciekawostki
- tagi są opcjonalne (przekrojowe, np. "definicja|wzór"); kilka tagów oddziel znakiem |
- jedno pytanie sprawdza jedną rzecz, odpowiedź jest krótka i konkretna
- pisz w języku materiałów
- wzory i działania matematyczne zapisuj w LaTeX między znakami dolara, np. "$1/2 + 1/3 = 5/6$", "$x^2$", "$\\sqrt{2}$"; ułamek pisz jako a/b, np. "$(a+b)/c$"; zwykły tekst zostaw bez dolarów
${existing}
Materiały:
`;
}

function Logo({ path, color }: { path: string; color?: string }) {
  return (
    <svg className="ai-logo" viewBox="0 0 24 24" aria-hidden="true" style={color ? { color } : undefined}>
      <path d={path} fill="currentColor" />
    </svg>
  );
}

export default function ImportView({ store, onImported }: Props) {
  const [cats, setCats] = useState<Category[]>([]);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [defaultCat, setDefaultCat] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [extraTags, setExtraTags] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  useEffect(() => {
    store.listCategories().then(setCats);
  }, [store]);
  const prompt = useMemo(() => aiPrompt(cats), [cats]);

  const copyPrompt = async () => {
    const ok = await copyText(prompt);
    setAiNote(ok ? "Prompt skopiowany – wklej go w czacie (Ctrl+V), a pod nim swoje notatki." : "Nie udało się skopiować – zaznacz prompt i skopiuj ręcznie.");
  };

  const openChat = async (url: string) => {
    await copyPrompt();
    try {
      await openExternal(url);
    } catch (e) {
      setAiNote(`Nie udało się otworzyć przeglądarki: ${e}`);
    }
  };

  const parsed = useMemo(() => (text.trim() ? parseCsv(text) : null), [text]);
  // Plan kategorii: liczony od nowa po zmianie danych (przesunięcia nowych kategorii robi użytkownik w podglądzie).
  useEffect(() => {
    const paths = parsed?.cards.flatMap((c) => (c.path ? [c.path] : [])) ?? [];
    setPlan(paths.length > 0 ? planImport(cats, paths) : null);
  }, [parsed, cats]);
  const withState = parsed?.cards.filter((c) => c.state && c.state.stage === "review").length ?? 0;
  const noPath = parsed?.cards.filter((c) => !c.path).length ?? 0;

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    setResult(null);
    setText(await f.text());
    // Domyślny tag z nazwy pliku, np. "biologia.csv" → biologia
    if (!extraTags) setExtraTags(f.name.replace(/\.[^.]+$/, ""));
  };

  const doImport = async () => {
    if (!parsed) return;
    setBusy(true);
    const created = plan ? newCategoryCount(plan) : 0;
    const byPath = plan ? await store.applyImportPlan(plan) : {};
    const cards = parsed.cards.map((c) => ({ ...c, category: c.path ? byPath[pathKey(c.path)] ?? defaultCat : defaultCat }));
    const r = await store.addCards(cards, parseTags(extraTags), toDay());
    setBusy(false);
    setCats(await store.listCategories());
    setResult(
      `Dodano ${r.added} fiszek${r.duplicates ? `, pominięto ${r.duplicates} duplikatów` : ""}` +
        `${created ? `, nowe kategorie: ${created}` : ""}${withState ? `, do Powtórki z zachowanym terminem: ${withState}` : ""}.`,
    );
    setText("");
    setFileName("");
    if (r.added > 0) {
      sfx("dodano");
      setTimeout(onImported, 900);
    }
  };

  return (
    <div>
      <section className="panel ai-hint">
        <div className="ai-hint-head">
          <div>
            <h2>✨ Nie masz pliku? Wygeneruj go z AI</h2>
            <p className="muted">
              Masz notatki, rozdział podręcznika albo listę pojęć? Wklej je do ChatGPT lub Claude razem z promptem poniżej –
              dostaniesz gotowe dane CSV, które wkleisz tutaj w pole importu.
            </p>
          </div>
          <div className="ai-buttons">
            <button className="ai-btn" onClick={() => openChat(CHATGPT_URL)} title="Kopiuje prompt i otwiera chatgpt.com w przeglądarce">
              <Logo path={OPENAI_PATH} /> ChatGPT
            </button>
            <button className="ai-btn" onClick={() => openChat(CLAUDE_URL)} title="Kopiuje prompt i otwiera claude.ai w przeglądarce">
              <Logo path={CLAUDE_PATH} color={CLAUDE_COLOR} /> Claude
            </button>
          </div>
        </div>
        <pre className="example ai-prompt">{prompt}</pre>
        <div className="ai-foot">
          <button onClick={copyPrompt}>📋 Kopiuj prompt</button>
          <span className="muted small">{aiNote ?? "Przyciski czatów też kopiują prompt. Wynik z czatu wklej w pole poniżej."}</span>
        </div>
      </section>

      <section className="panel">
        <label className="file-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".csv,.txt,.tsv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} />
          <span>{fileName ? `📄 ${fileName}` : "Wybierz plik CSV lub przeciągnij go tutaj"}</span>
        </label>
        <p className="muted small">
          …albo wklej treść. Każdy wiersz to jedna fiszka: <code>pytanie,odpowiedź,tagi</code> (tagi opcjonalne, rozdzielone <code>|</code>).
          Z nagłówkiem <code>pytanie,odpowiedź,ścieżka,priorytet,tagi</code> fiszki trafią od razu do kategorii (np. <code>Matematyka/Ułamki</code>, priorytet <code>P1</code>–<code>P5</code>).
          Plik z eksportu zachowuje też stan nauki: fiszki z terminem idą prosto do Powtórki.
        </p>
        <textarea className="paste" value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} placeholder="pytanie,odpowiedź" />
        <label className="inline">
          {plan ? "Kategoria dla fiszek bez ścieżki:" : "Kategoria importowanych fiszek:"}
          <CategorySelect cats={cats} value={defaultCat} onChange={setDefaultCat} />
        </label>
        <label className="inline">
          Dodaj tagi do wszystkich importowanych fiszek:
          <input value={extraTags} onChange={(e) => setExtraTags(e.target.value)} placeholder="np. angielski, rozdział 1" />
        </label>
      </section>

      {parsed && (
        <section className="panel">
          <div className="panel-head">
            <h2>Podgląd: {parsed.cards.length} fiszek</h2>
            <button className="primary" disabled={busy || parsed.cards.length === 0} onClick={doImport}>
              {busy ? "Importuję…" : `Importuj ${parsed.cards.length}`}
            </button>
          </div>
          {parsed.skipped.length > 0 && (
            <p className="warn">
              Pominięte wiersze: {parsed.skipped.slice(0, 10).map((s) => `${s.line} (${s.reason})`).join(", ")}
              {parsed.skipped.length > 10 ? "…" : ""}
            </p>
          )}
          {plan && (
            <div className="plan-tree">
              <h3>Kategorie {newCategoryCount(plan) > 0 && <span className="muted small">– nowe: {newCategoryCount(plan)}; strzałkami ustawisz ich miejsce w kolejności nauki</span>}</h3>
              <PlanTree plan={plan} parent={PLAN_ROOT} onMove={(ref, dir) => setPlan((p) => (p ? moveInPlan(p, ref, dir) : p))} />
            </div>
          )}
          {(withState > 0 || (plan && noPath > 0)) && (
            <p className="muted small">
              {withState > 0 && <>Fiszki ze stanem nauki ({withState}) trafią do Powtórki z zachowanym terminem. </>}
              {plan && noPath > 0 && <>Fiszki bez ścieżki ({noPath}) trafią do wybranej wyżej kategorii.</>}
            </p>
          )}
          <table className="preview">
            <thead><tr><th>Pytanie</th><th>Odpowiedź</th><th>Kategoria</th><th>Tagi</th></tr></thead>
            <tbody>
              {parsed.cards.slice(0, 20).map((c, i) => (
                <tr key={i}>
                  <td><RichText text={c.question} /></td>
                  <td><RichText text={c.answer} /></td>
                  <td className="small">
                    {c.path ? c.path.join(" › ") : <span className="muted">–</span>}
                    {c.priority ? <span className={`prio prio-${c.priority}`}>P{c.priority}</span> : null}
                    {c.state && <span className="muted"> · {c.state.stage === "learn" ? `Nauka ${c.state.learnStreak}/3` : `Powtórka ${c.state.dueDate ?? ""}`}</span>}
                  </td>
                  <td>{[...c.tags, ...parseTags(extraTags)].map((t) => "#" + t).join(" ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {parsed.cards.length > 20 && <p className="muted small">…i {parsed.cards.length - 20} więcej</p>}
        </section>
      )}
      {result && <div className="success">{result}</div>}
    </div>
  );
}

/** Podgląd drzewa kategorii z importu: istniejące (szare) i nowe (z możliwością przesunięcia wśród rodzeństwa). */
function PlanTree({ plan, parent, onMove }: { plan: ImportPlan; parent: PlanRef; onMove: (ref: PlanRef, dir: -1 | 1) => void }) {
  const list = plan.children[parent] ?? [];
  if (list.length === 0) return null;
  return (
    <ul className="plan-list">
      {list.map((ref, i) => {
        const n = plan.nodes[ref];
        return (
          <li key={ref} className={n.isNew ? "plan-new" : n.touched ? "plan-old" : "plan-other"}>
            <span className="plan-row">
              <span className="plan-name">{n.name}</span>
              {n.isNew && <span className="plan-badge">nowa</span>}
              {n.cards > 0 && <span className="muted small">{n.cards} {n.cards === 1 ? "fiszka" : "fiszek"}</span>}
              {n.isNew && (
                <span className="plan-move">
                  <button title="Wcześniej w kolejności nauki" aria-label="W górę" disabled={i === 0} onClick={() => onMove(ref, -1)}>↑</button>
                  <button title="Później w kolejności nauki" aria-label="W dół" disabled={i === list.length - 1} onClick={() => onMove(ref, 1)}>↓</button>
                </span>
              )}
            </span>
            {n.touched && <PlanTree plan={plan} parent={ref} onMove={onMove} />}
          </li>
        );
      })}
    </ul>
  );
}
