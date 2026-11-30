// Konto Google przez Firebase Authentication.
// W aplikacji (Tauri) okienko Google nie działa w webview, więc logowanie odbywa się w przeglądarce systemowej
// (Rust: src-tauri/src/auth.rs), a tutaj tylko przekazujemy otrzymany id_token do Firebase.
// W trybie przeglądarki (npm run dev) używamy zwykłego okienka Firebase.
// Firebase trzyma sesję w IndexedDB i sam odświeża tokeny, więc logowanie przetrwa restart aplikacji.
import { FirebaseApp, initializeApp } from "firebase/app";
import {
  Auth,
  GoogleAuthProvider,
  User,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { isTauri } from "./drivers";

// Konfiguracja projektu Firebase „fiszki-baac1”. Te wartości są publiczne z założenia (identyfikują projekt, nie dają dostępu).
const firebaseConfig = {
  apiKey: "AIzaSyDFHcjKVXCxC0JR3PAPYRAj00_zd2PoP98",
  authDomain: "fiszki-baac1.firebaseapp.com",
  projectId: "fiszki-baac1",
  storageBucket: "fiszki-baac1.firebasestorage.app",
  messagingSenderId: "523469827085",
  appId: "1:523469827085:web:5f91e558fcf79002d6f944",
};

export interface Account {
  uid: string;
  name: string;
  email: string;
  photo: string | null;
}

/** Logowanie przerwane przez użytkownika (Anuluj w aplikacji albo w oknie Google) – bez komunikatu o błędzie. */
export class SignInCancelled extends Error {}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

export function firebaseApp(): FirebaseApp {
  if (!app) app = initializeApp(firebaseConfig);
  return app;
}

/** Instancja logowania – musi istnieć, zanim Firestore poprosi o token zalogowanego użytkownika. */
export function getAuthInstance(): Auth {
  if (!auth) {
    auth = initializeAuth(firebaseApp(), {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      // Okienko logowania tylko w przeglądarce; w aplikacji nie ładujemy skryptów Google do webview.
      ...(isTauri() ? {} : { popupRedirectResolver: browserPopupRedirectResolver }),
    });
  }
  return auth;
}

export function toAccount(u: User): Account {
  return {
    uid: u.uid,
    name: u.displayName || u.email || "Konto Google",
    email: u.email ?? "",
    photo: u.photoURL,
  };
}

/** Obserwuje zalogowanego użytkownika (null = brak konta). Zwraca funkcję wyrejestrowania. */
export function watchAccount(cb: (a: Account | null) => void): () => void {
  try {
    return onAuthStateChanged(getAuthInstance(), (u) => cb(u ? toAccount(u) : null));
  } catch {
    cb(null);
    return () => {};
  }
}

function friendlyError(e: unknown): Error {
  const code = (e as { code?: string })?.code ?? "";
  if (code === "auth/network-request-failed") return new Error("Brak połączenia z internetem.");
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return new SignInCancelled();
  if (code === "auth/user-disabled") return new Error("To konto zostało zablokowane.");
  if (e instanceof Error) return e;
  return new Error(String(e));
}

/** Logowanie przez Google. Rzuca SignInCancelled, gdy użytkownik zrezygnował. */
export async function signInWithGoogle(): Promise<Account> {
  const a = getAuthInstance();
  try {
    if (isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      let idToken: string;
      try {
        idToken = await invoke<string>("google_sign_in");
      } catch (err) {
        if (String(err) === "cancelled") throw new SignInCancelled();
        throw new Error(String(err));
      }
      const cred = await signInWithCredential(a, GoogleAuthProvider.credential(idToken));
      return toAccount(cred.user);
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const cred = await signInWithPopup(a, provider);
    return toAccount(cred.user);
  } catch (e) {
    if (e instanceof SignInCancelled) throw e;
    throw friendlyError(e);
  }
}

/** Przerywa logowanie czekające na przeglądarkę. */
export async function cancelSignIn(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("google_sign_in_cancel").catch(() => {});
}

export async function signOutGoogle(): Promise<void> {
  await signOut(getAuthInstance());
}
