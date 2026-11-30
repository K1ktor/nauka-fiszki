import { useCallback, useEffect, useRef, useState } from "react";
import type { Account } from "./auth";
import type { Store } from "./db";
import { syncOnce } from "./sync";

export type SyncStatus =
  | { state: "off" }
  | { state: "syncing"; last: Date | null }
  | { state: "ok"; last: Date }
  | { state: "error"; message: string; last: Date | null };

/** Po lokalnej zmianie czekamy chwilę, żeby kilka ocen z rzędu poszło w jednej synchronizacji. */
const DEBOUNCE_MS = 5_000;
/** Okresowe pobieranie zmian z innych urządzeń. */
const PERIOD_MS = 5 * 60_000;
/** Powrót do okna aplikacji – nie częściej niż co minutę. */
const FOCUS_MIN_GAP_MS = 60_000;

/**
 * Synchronizacja z chmurą dla zalogowanego użytkownika: zaraz po zalogowaniu/uruchomieniu, kilka sekund
 * po każdej zmianie, co 5 minut, po powrocie do okna i po odzyskaniu internetu.
 * `onReceived` – w chmurze były zmiany, widoki trzeba odświeżyć.
 */
export function useCloudSync(store: Store | null, account: Account | null | undefined, onReceived: () => void) {
  const [status, setStatus] = useState<SyncStatus>({ state: "off" });
  const uid = account?.uid ?? null;
  const running = useRef(false);
  const again = useRef(false);
  const last = useRef<Date | null>(null);
  const lastStart = useRef(0);
  const received = useRef(onReceived);
  received.current = onReceived;

  const run = useCallback(async () => {
    if (!store || !uid) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    lastStart.current = Date.now();
    setStatus({ state: "syncing", last: last.current });
    try {
      const { firestoreRemote } = await import("./cloud");
      do {
        again.current = false;
        const r = await syncOnce(store, firestoreRemote(uid), uid);
        if (r.received > 0) received.current();
      } while (again.current);
      last.current = new Date();
      setStatus({ state: "ok", last: last.current });
    } catch (e) {
      const { syncErrorMessage } = await import("./cloud").catch(() => ({ syncErrorMessage: String }));
      setStatus({ state: "error", message: syncErrorMessage(e), last: last.current });
    } finally {
      running.current = false;
    }
  }, [store, uid]);

  useEffect(() => {
    if (!store || !uid) {
      setStatus({ state: "off" });
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    store.onLocalChange = () => {
      clearTimeout(timer);
      timer = setTimeout(run, DEBOUNCE_MS);
    };
    run();
    const period = setInterval(run, PERIOD_MS);
    const onFocus = () => {
      if (Date.now() - lastStart.current > FOCUS_MIN_GAP_MS) run();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", run);
    return () => {
      store.onLocalChange = null;
      clearTimeout(timer);
      clearInterval(period);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", run);
    };
  }, [store, uid, run]);

  return { status, syncNow: run };
}
