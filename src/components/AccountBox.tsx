import Icon from "./Icon";
import { useState } from "react";
import { Account, cancelSignIn, signInWithGoogle, signOutGoogle, SignInCancelled } from "../lib/auth";
import { GoogleLogo } from "./Onboarding";
import type { SyncStatus } from "../lib/useCloudSync";

/** Stan logowania wspólny dla paska bocznego i ekranu powitalnego. */
export function useGoogleSignIn(onSignedIn?: (a: Account) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setError(null);
    setPending(true);
    try {
      const a = await signInWithGoogle();
      onSignedIn?.(a);
    } catch (e) {
      if (!(e instanceof SignInCancelled)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  };
  return { pending, error, start, cancel: cancelSignIn };
}

/** Pierwsza litera nazwy, gdy nie ma zdjęcia profilowego (albo nie dało się go wczytać). */
export function Avatar({ account }: { account: Account }) {
  const [broken, setBroken] = useState(false);
  if (account.photo && !broken) {
    return <img className="avatar" src={account.photo} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return <span className="avatar letter" aria-hidden="true">{account.name.trim().charAt(0).toUpperCase() || "?"}</span>;
}

interface Props {
  account: Account | null;
  sync?: SyncStatus;
  onSyncNow?: () => void;
}

const hhmm = (d: Date) => d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

/** Stan kopii w chmurze pod nazwą konta. */
function SyncLine({ sync, onSyncNow }: { sync: SyncStatus; onSyncNow?: () => void }) {
  if (sync.state === "off") return null;
  if (sync.state === "syncing") {
    return <span className="small muted sync-line" role="status"><span className="sync-icon spin" aria-hidden="true">⟳</span> Synchronizuję…</span>;
  }
  if (sync.state === "error") {
    return (
      <span className="small sync-line sync-error" role="alert" title={sync.last ? `Ostatnia udana: ${hhmm(sync.last)}` : undefined}>
        ⚠ {sync.message}{" "}
        <button className="link small" onClick={onSyncNow}>Ponów</button>
      </span>
    );
  }
  return (
    <button className="link small muted sync-line" onClick={onSyncNow} title="Synchronizuj teraz">
      <Icon name="cloud" /> Zsynchronizowano {hhmm(sync.last)}
    </button>
  );
}

/** Ramka konta w pasku bocznym: „Zaloguj się” albo zalogowany użytkownik z „Wyloguj”. */
export default function AccountBox({ account, sync, onSyncNow }: Props) {
  const { pending, error, start, cancel } = useGoogleSignIn();
  const [confirmOut, setConfirmOut] = useState(false);

  if (account) {
    return (
      <div className="login-box account">
        <div className="account-row">
          <Avatar account={account} />
          <div className="account-text">
            <b title={account.name}>{account.name}</b>
            {account.email && account.email !== account.name && <span className="small muted" title={account.email}>{account.email}</span>}
          </div>
        </div>
        {sync && <SyncLine sync={sync} onSyncNow={onSyncNow} />}
        {confirmOut ? (
          <div className="account-confirm">
            <span className="small muted">Wylogować? Fiszki zostają na tym urządzeniu i w chmurze.</span>
            <div className="account-actions">
              <button onClick={() => setConfirmOut(false)}>Nie</button>
              <button className="primary" onClick={() => { setConfirmOut(false); signOutGoogle(); }}>Wyloguj</button>
            </div>
          </div>
        ) : (
          <button className="link small logout" onClick={() => setConfirmOut(true)}>Wyloguj się</button>
        )}
      </div>
    );
  }

  return (
    <div className="login-box">
      {pending ? (
        <>
          <span className="small login-wait">Dokończ logowanie w przeglądarce…</span>
          <button onClick={cancel}>Anuluj</button>
        </>
      ) : (
        <>
          <button className="login-btn" onClick={start}>
            <GoogleLogo /> Zaloguj się
          </button>
          {error ? <span className="small login-error" role="alert">{error}</span> : <span className="small muted">Kopia fiszek w chmurze i na innych urządzeniach</span>}
        </>
      )}
    </div>
  );
}
