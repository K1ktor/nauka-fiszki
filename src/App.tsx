import { useCallback, useEffect, useRef, useState } from "react";
import { NO_STAR_FILTER, StarFilter, Store } from "./lib/db";
import { isTauri, sqlJsDriver, tauriDriver } from "./lib/drivers";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import Dashboard from "./components/Dashboard";
import Study from "./components/Study";
import CardList from "./components/CardList";
import ImportView from "./components/ImportView";
import Creator from "./components/Creator";
import CategoryBrowser from "./components/CategoryBrowser";
import LearnSettings from "./components/LearnSettings";
import Learn from "./components/Learn";
import { ALL, CatSel } from "./lib/categories";
import PracticeSetup from "./components/PracticeSetup";
import Practice from "./components/Practice";
import Updater from "./components/Updater";
import Onboarding from "./components/Onboarding";
import AccountBox, { Avatar } from "./components/AccountBox";
import { Account, watchAccount } from "./lib/auth";
import { applyTheme, loadTheme, Theme } from "./lib/theme";
import { useCloudSync } from "./lib/useCloudSync";
import { setSoundsEnabled, sfx, soundsEnabled } from "./lib/sounds";
import { autostartAvailable, initAutostart, setAutostart } from "./lib/autostart";
import Splash, { BootStage } from "./components/Splash";
import Icon, { IconName, IconText } from "./components/Icon";

/** Ekran ładowania widać co najmniej tyle, żeby animacja logo nie mignęła. */
const SPLASH_MIN_MS = 1100;
/** Dłużej nie czekamy na pierwszą synchronizację (np. brak internetu) – dokończy się w tle. */
const SPLASH_SYNC_MAX_MS = 5000;
/** Ostateczny limit czekania na konto i synchronizację od uruchomienia. */
const SPLASH_MAX_MS = 9000;

const THEMES: { id: Theme; icon: IconName; label: string }[] = [
  { id: "system", icon: "monitor", label: "Motyw systemowy" },
  { id: "light", icon: "sun", label: "Jasny motyw" },
  { id: "dark", icon: "moon", label: "Ciemny motyw" },
];

export type View = "dashboard" | "learn" | "learn-session" | "review" | "study" | "practice-setup" | "practice" | "cards" | "import";

// Na telefonie zakładki są na dolnym pasku: ikona + krótka nazwa.
const NAV: { id: View; label: string; short: string; icon: IconName }[] = [
  { id: "dashboard", label: "Dziś", short: "Dziś", icon: "today" },
  { id: "learn", label: "Nauka", short: "Nauka", icon: "learn" },
  { id: "review", label: "Powtórka", short: "Powtórka", icon: "review" },
  { id: "practice-setup", label: "Tryb swobodny", short: "Swobodny", icon: "shuffle" },
  { id: "cards", label: "Fiszki", short: "Fiszki", icon: "cards" },
  { id: "import", label: "Dodaj fiszki", short: "Dodaj", icon: "add" },
];

/** Stan nawigacji zapisywany w historii (przycisk Wstecz). */
interface NavSnap {
  view: View;
  learnLevel: string | null;
  reviewLevel: string | null;
  practiceLevel: string | null;
  addMode: "creator" | "csv";
  manageCats: boolean;
  menu: boolean;
}
const SESSION_VIEWS: View[] = ["learn-session", "study", "practice"];

function navOf(v: View, studyFrom: View): View {
  if (v === "learn-session") return "learn";
  if (v === "study") return studyFrom;
  if (v === "practice") return "practice-setup";
  return v;
}

export default function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  // Zalogowane konto Google (undefined = Firebase jeszcze sprawdza zapisaną sesję).
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("dashboard");
  // Telefon: rozwijane menu z kontem i ustawieniami (na komputerze zawsze widoczne w pasku bocznym).
  const [menuOpen, setMenuOpen] = useState(false);
  const [addMode, setAddMode] = useState<"creator" | "csv">("csv");
  // Powtórka: z ekranu Dziś (filtr tagów) albo z zakładki Powtórka (kategoria).
  const [study, setStudy] = useState<{ tags: string[]; sel: CatSel; from: View }>({ tags: [], sel: ALL, from: "dashboard" });
  const [learnSel, setLearnSel] = useState<CatSel>(ALL);
  // Poziom drzewa kategorii w Nauce i Powtórce (zostaje po powrocie z sesji).
  const [learnLevel, setLearnLevel] = useState<string | null>(null);
  const [reviewLevel, setReviewLevel] = useState<string | null>(null);
  const [practiceLevel, setPracticeLevel] = useState<string | null>(null);
  const [manageCats, setManageCats] = useState(false);
  const [practice, setPractice] = useState<{ tags: string[]; sel: CatSel; shuffle: boolean; stars: StarFilter }>({ tags: [], sel: ALL, shuffle: true, stars: NO_STAR_FILTER });
  // Licznik zmian – odświeża widoki po imporcie/ocenie.
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [sound, setSound] = useState(soundsEnabled);
  const toggleSound = () => {
    setSoundsEnabled(!sound);
    setSound(!sound);
    if (!sound) sfx("ocena_srednia");
  };
  // Autostart z systemem (tylko komputer); null = niedostępny lub jeszcze nieodczytany.
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  useEffect(() => {
    if (!autostartAvailable()) return;
    initAutostart().then(setAutostartState).catch(() => setAutostartState(null));
  }, []);
  const toggleAutostart = () => {
    if (autostart === null) return;
    setAutostart(!autostart).then(setAutostartState).catch(() => {});
  };
  const changeTheme = (t: Theme) => {
    applyTheme(t);
    setTheme(t);
  };
  const [version, setVersion] = useState(0);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const backToImport = useCallback(() => setAddMode("csv"), []);

  useEffect(() => watchAccount(setAccount), []);
  const sync = useCloudSync(store, account, bump);

  useEffect(() => {
    if (isTauri()) import("@tauri-apps/api/app").then((m) => m.getVersion()).then(setAppVersion).catch(() => {});
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const driver = isTauri() ? await tauriDriver() : await sqlJsDriver({ persist: true, wasmUrl });
        const s = new Store(driver);
        await s.init();
        setOnboarding(await s.needsOnboarding());
        setStore(s);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, []);

  // Ekran ładowania: baza → konto (Firebase odczytuje zapisaną sesję) → pierwsza synchronizacja.
  const syncing = !!account && (sync.status.state === "off" || sync.status.state === "syncing");
  const bootStage: BootStage = !store ? "db" : account === undefined ? "account" : syncing ? "sync" : "ready";
  const [minShown, setMinShown] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [syncTimedOut, setSyncTimedOut] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const hideSplash = useCallback(() => setSplashGone(true), []);
  useEffect(() => {
    const a = setTimeout(() => setMinShown(true), SPLASH_MIN_MS);
    const b = setTimeout(() => setTimedOut(true), SPLASH_MAX_MS);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  useEffect(() => {
    if (bootStage !== "sync") return;
    const t = setTimeout(() => setSyncTimedOut(true), SPLASH_SYNC_MAX_MS);
    return () => clearTimeout(t);
  }, [bootStage]);
  const booted = !!store && minShown && (bootStage === "ready" || syncTimedOut || timedOut);
  const splash = !splashGone && <Splash stage={booted ? "ready" : bootStage} leaving={booted} onGone={hideSplash} />;

  // ── Historia ekranów: systemowy przycisk Wstecz (Android) i przycisk Wstecz myszy cofają po aplikacji. ──
  // Każda zmiana zakładki, ekranu, poziomu kategorii czy otwarcie menu to wpis w historii przeglądarki.
  // Ekran sesji (Nauka, Powtórka, Swobodny) po jej opuszczeniu jest zastępowany, żeby Wstecz go nie wznawiał.
  const nav: NavSnap = { view, learnLevel, reviewLevel, practiceLevel, addMode, manageCats, menu: menuOpen };
  const navKey = JSON.stringify(nav);
  const lastNav = useRef<NavSnap | null>(null);
  const fromPop = useRef(false);
  const beforeSession = useRef<string | null>(null);
  useEffect(() => {
    const prev = lastNav.current;
    lastNav.current = nav;
    if (!prev) {
      history.replaceState(nav, "");
      return;
    }
    if (fromPop.current) {
      fromPop.current = false;
      return;
    }
    const sameExceptMenu = JSON.stringify({ ...prev, menu: false }) === JSON.stringify({ ...nav, menu: false });
    if (prev.menu && !nav.menu && sameExceptMenu) {
      // Menu zamknięte przyciskiem: cofamy jego wpis (wraca ten sam ekran).
      fromPop.current = true;
      history.back();
    } else if (SESSION_VIEWS.includes(prev.view) && !SESSION_VIEWS.includes(nav.view)) {
      if (beforeSession.current === navKey) {
        // Powrót z sesji na ekran, z którego ją zaczęto: zwykłe cofnięcie, bez dublowania wpisów.
        fromPop.current = true;
        history.back();
      } else {
        history.replaceState(nav, "");
      }
    } else if (prev.menu) {
      history.replaceState(nav, "");
    } else {
      if (SESSION_VIEWS.includes(nav.view) && !SESSION_VIEWS.includes(prev.view)) beforeSession.current = JSON.stringify(prev);
      history.pushState(nav, "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navKey]);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const s = e.state as NavSnap | null;
      if (!s || !s.view) return;
      if (fromPop.current && JSON.stringify(s) === JSON.stringify(lastNav.current)) {
        fromPop.current = false;
        return;
      }
      fromPop.current = JSON.stringify(s) !== JSON.stringify(lastNav.current);
      setView(s.view);
      setLearnLevel(s.learnLevel);
      setReviewLevel(s.reviewLevel);
      setPracticeLevel(s.practiceLevel);
      setAddMode(s.addMode);
      setManageCats(s.manageCats);
      setMenuOpen(s.menu);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  if (error) return <div className="center error">Nie udało się otworzyć bazy danych: {error}</div>;
  if (!store) return <>{splash}</>;

  if (onboarding) {
    return (
      <>
      {splash}
      <Onboarding
        store={store}
        account={account ?? null}
        theme={theme}
        onTheme={changeTheme}
        onDone={(first) => {
          setOnboarding(false);
          bump();
          if (first) {
            setAddMode(first);
            setView("import");
          }
        }}
      />
      </>
    );
  }

  const startStudy = (tags: string[]) => {
    setStudy({ tags, sel: ALL, from: "dashboard" });
    setView("study");
  };

  return (
    <div className="app">
      <aside className={menuOpen ? "sidebar open" : "sidebar"}>
        <div className="sidebar-top">
          <div className="logo">
            <span className="logo-mark">◆</span> Fiszki Kanioka
          </div>
          <button className="menu-btn" aria-expanded={menuOpen} aria-label="Konto i ustawienia" onClick={() => setMenuOpen((o) => !o)}>
            {menuOpen ? <Icon name="close" /> : account ? <span className="menu-avatar"><Avatar account={account} /></span> : <Icon name="menu" />}
          </button>
        </div>
        <nav className="main-nav">
          {NAV.map((n) => (
            <button key={n.id} className={navOf(view, study.from) === n.id ? "nav active" : "nav"} onClick={() => { setView(n.id); setMenuOpen(false); setManageCats(false); if (n.id === "import") setAddMode("csv"); }}>
              <span className="nav-icon" aria-hidden="true"><Icon name={n.icon} /></span>
              <span className="nav-label">{n.label}</span>
              <span className="nav-short">{n.short}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-extra">
          {account !== undefined && <AccountBox account={account} sync={sync.status} onSyncNow={sync.syncNow} />}
          <div className="theme-switch" role="radiogroup" aria-label="Motyw">
            {THEMES.map((t) => (
              <button key={t.id} className={theme === t.id ? "on" : ""} title={t.label} aria-label={t.label} aria-checked={theme === t.id} role="radio" onClick={() => changeTheme(t.id)}>
                <Icon name={t.icon} />
              </button>
            ))}
          </div>
          <label className="sound-switch" title={sound ? "Dźwięki włączone" : "Dźwięki wyłączone"}>
            <span className="ic-text"><Icon name={sound ? "sound" : "mute"} /> Dźwięki</span>
            <input type="checkbox" role="switch" checked={sound} onChange={toggleSound} aria-label="Dźwięki" />
            <span className={sound ? "switch-track on" : "switch-track"} aria-hidden="true"><span className="switch-knob" /></span>
          </label>
          {autostart !== null && (
            <label className="sound-switch" title={autostart ? "Fiszki uruchamiają się razem z Windowsem" : "Fiszki nie uruchamiają się same"}>
              <span className="ic-text"><Icon name="power" /> Start z Windowsem</span>
              <input type="checkbox" role="switch" checked={autostart} onChange={toggleAutostart} aria-label="Start z Windowsem" />
              <span className={autostart ? "switch-track on" : "switch-track"} aria-hidden="true"><span className="switch-knob" /></span>
            </label>
          )}
          {!isTauri() && <div className="hint">Tryb przeglądarki: dane w localStorage</div>}
          {appVersion && <div className="app-version">Wersja {appVersion}</div>}
        </div>
      </aside>
      {menuOpen && <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />}
      <main className="content">
        <Updater />
        {/* Klucz = zakładka: przy każdej zmianie ekranu nowa zawartość łagodnie się pojawia. */}
        <div key={view} className="view-anim">
        {view === "dashboard" && <Dashboard store={store} version={version} onStart={startStudy} onLearn={() => setView("learn")} onImport={() => { setAddMode("csv"); setView("import"); }} onCreate={() => { setAddMode("creator"); setView("import"); }} />}
        {view === "study" && (
          <Study store={store} tags={study.tags} sel={study.sel} onChange={bump} onDone={() => setView(study.from)} />
        )}
        {view === "learn" && (
          <CategoryBrowser
            store={store}
            version={version}
            mode="learn"
            level={learnLevel}
            onLevel={setLearnLevel}
            onStart={(sel) => { setLearnSel(sel); setView("learn-session"); }}
            onManage={() => { setManageCats(true); setView("cards"); }}
          >
            <LearnSettings store={store} onChange={bump} />
          </CategoryBrowser>
        )}
        {view === "learn-session" && (
          <Learn store={store} sel={learnSel} onChange={bump} onDone={() => setView("dashboard")} onBack={() => setView("learn")} />
        )}
        {view === "review" && (
          <CategoryBrowser
            store={store}
            version={version}
            mode="review"
            level={reviewLevel}
            onLevel={setReviewLevel}
            onStart={(sel) => { setStudy({ tags: [], sel, from: "review" }); setView("study"); }}
          />
        )}
        {view === "practice-setup" && (
          <PracticeSetup
            store={store}
            version={version}
            level={practiceLevel}
            onLevel={setPracticeLevel}
            onStart={(tags, shuffle, stars, sel) => {
              setPractice({ tags, sel, shuffle, stars });
              setView("practice");
            }}
          />
        )}
        {view === "practice" && (
          <Practice store={store} tags={practice.tags} sel={practice.sel} shuffle={practice.shuffle} stars={practice.stars} onBack={() => setView("practice-setup")} />
        )}
        {view === "cards" && <CardList store={store} version={version} onChange={bump} manage={manageCats} onManage={setManageCats} />}
        {view === "import" && (
          <div>
            <div className="panel-head add-head">
              {addMode === "creator" ? (
                <>
                  <h1>Dodaj ręcznie</h1>
                  <button onClick={() => setAddMode("csv")} title="Wróć do importu CSV (Esc)">
                    <IconText icon="back">Powrót</IconText> <kbd className="plain">Esc</kbd>
                  </button>
                </>
              ) : (
                <>
                  <h1>Dodaj fiszki</h1>
                  <button className="primary" onClick={() => setAddMode("creator")}><IconText icon="pen">Dodaj ręcznie</IconText></button>
                </>
              )}
            </div>
            {/* Kreator zostaje zamontowany, żeby lista „Dodane teraz” nie znikała po powrocie do importu. */}
            <div hidden={addMode !== "creator"}>
              <Creator store={store} onChange={bump} onDone={() => setView("cards")} onBack={backToImport} active={addMode === "creator"} />
            </div>
            {addMode === "csv" && <ImportView store={store} onImported={() => { bump(); setView("cards"); }} />}
          </div>
        )}
        </div>
      </main>
      {splash}
    </div>
  );
}
