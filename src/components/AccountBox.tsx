import { useState } from "react";
import { Account, cancelSignIn, signInWithGoogle, signOutGoogle, SignInCancelled } from "../lib/auth";
import { GoogleLogo } from "./Onboarding";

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
}

/** Ramka konta w pasku bocznym: „Zaloguj się” albo zalogowany użytkownik z „Wyloguj”. */
export default function AccountBox({ account }: Props) {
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
        {confirmOut ? (
          <div className="account-confirm">
            <span className="small muted">Wylogować? Fiszki zostają na tym komputerze.</span>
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
          {error ? <span className="small login-error" role="alert">{error}</span> : <span className="small muted">Kopia fiszek w chmurze · wkrótce</span>}
        </>
      )}
    </div>
  );
}
