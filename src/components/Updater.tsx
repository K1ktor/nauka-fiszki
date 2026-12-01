import { useEffect, useState } from "react";
import { isAndroid, isTauri } from "../lib/drivers";
import { openExternal } from "../lib/external";
import { isNewer } from "../lib/version";

/** Najnowsza wersja na Androida (plik APK dołączany do każdego wydania na GitHubie). */
export const ANDROID_APK_URL = "https://github.com/K1ktor/nauka-fiszki/releases/latest/download/Fiszki-android.apk";
const LATEST_RELEASE_API = "https://api.github.com/repos/K1ktor/nauka-fiszki/releases/latest";

/**
 * Android nie ma automatycznych aktualizacji: sprawdzamy najnowsze wydanie na GitHubie
 * i proponujemy pobranie nowego APK (instalacja „na wierzch” zachowuje fiszki).
 */
function AndroidUpdater() {
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const { getVersion } = await import("@tauri-apps/api/app");
        const [current, res] = await Promise.all([getVersion(), fetch(LATEST_RELEASE_API)]);
        if (!res.ok) return;
        const rel = (await res.json()) as { tag_name?: string; assets?: { name: string }[] };
        const hasApk = rel.assets?.some((a) => a.name === "Fiszki-android.apk");
        if (rel.tag_name && hasApk && isNewer(rel.tag_name, current)) setLatest(rel.tag_name.replace(/^v/, ""));
      } catch (e) {
        console.warn("Sprawdzanie aktualizacji nie powiodło się:", e);
      }
    })();
  }, []);
  if (!latest) return null;
  return (
    <div className="update-bar" role="status">
      <span>
        Dostępna nowa wersja <b>{latest}</b>.
      </span>
      <span className="update-actions">
        <button className="primary" onClick={() => openExternal(ANDROID_APK_URL).catch(() => {})}>Pobierz</button>
        <button onClick={() => setLatest(null)}>Później</button>
      </span>
    </div>
  );
}

type State =
  | { kind: "idle" }
  | { kind: "available"; version: string; notes?: string }
  | { kind: "downloading"; percent: number | null; done: number; total: number }
  | { kind: "installing" }
  | { kind: "error"; message: string };

type Update = Awaited<ReturnType<typeof import("@tauri-apps/plugin-updater").check>>;

/**
 * Przy starcie sprawdza, czy na GitHub Releases jest nowsza wersja (latest.json).
 * Jeśli tak, pokazuje pasek z przyciskiem „Zaktualizuj”: pobranie z paskiem postępu w aplikacji,
 * cicha instalacja (bez okna instalatora, installMode "quiet") i automatyczne ponowne uruchomienie.
 */
export default function Updater() {
  if (isTauri() && isAndroid()) return <AndroidUpdater />;
  return <DesktopUpdater />;
}

function DesktopUpdater() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [update, setUpdate] = useState<Update>(null);

  useEffect(() => {
    if (!isTauri()) return;
    (async () => {
      try {
        const { check } = await import("@tauri-apps/plugin-updater");
        const u = await check();
        if (u) {
          setUpdate(u);
          setState({ kind: "available", version: u.version, notes: u.body ?? undefined });
        }
      } catch (e) {
        // Brak internetu lub brak wydania – nie przeszkadzamy w nauce.
        console.warn("Sprawdzanie aktualizacji nie powiodło się:", e);
      }
    })();
  }, []);

  const install = async () => {
    if (!update) return;
    let total = 0;
    let done = 0;
    setState({ kind: "downloading", percent: null, done: 0, total: 0 });
    try {
      await update.download((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        if (ev.event === "Progress") {
          done += ev.data.chunkLength;
          setState({ kind: "downloading", percent: total ? Math.min(100, (done / total) * 100) : null, done, total });
        }
      });
      setState({ kind: "installing" });
      // Krótka chwila, żeby pasek zdążył pokazać 100%.
      await new Promise((r) => setTimeout(r, 400));
      // Windows: instalator działa w tle bez okna i sam uruchamia aplikację ponownie (aplikacja się zamyka).
      await update.install();
      // Inne systemy: restart ręcznie.
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      setState({ kind: "error", message: String(e) });
    }
  };

  const mb = (n: number) => (n / 1024 / 1024).toLocaleString("pl-PL", { maximumFractionDigits: 1 });

  if (state.kind === "idle") return null;

  return (
    <div className="update-bar" role="status">
      {state.kind === "available" && (
        <>
          <span>
            Dostępna nowa wersja <b>{state.version}</b>.
          </span>
          <span className="update-actions">
            <button className="primary" onClick={install}>Zaktualizuj</button>
            <button onClick={() => setState({ kind: "idle" })}>Później</button>
          </span>
        </>
      )}
      {(state.kind === "downloading" || state.kind === "installing") && (
        <div className="update-progress">
          <div className="update-progress-text">
            <span>
              {state.kind === "installing"
                ? "Instalowanie… aplikacja za chwilę uruchomi się ponownie."
                : `Pobieranie aktualizacji ${update?.version ?? ""}`}
            </span>
            {state.kind === "downloading" && (
              <span className="muted">
                {state.percent !== null ? `${Math.floor(state.percent)}% · ${mb(state.done)} / ${mb(state.total)} MB` : `${mb(state.done)} MB`}
              </span>
            )}
          </div>
          <div className="update-track">
            <div
              className={`update-fill ${state.kind === "downloading" && state.percent === null ? "indeterminate" : ""}`}
              style={{ width: state.kind === "installing" ? "100%" : state.percent !== null ? `${state.percent}%` : "30%" }}
            />
          </div>
        </div>
      )}
      {state.kind === "error" && (
        <>
          <span>Aktualizacja nie powiodła się: {state.message}</span>
          <button onClick={() => setState({ kind: "idle" })}>Zamknij</button>
        </>
      )}
    </div>
  );
}
