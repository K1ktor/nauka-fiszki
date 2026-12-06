/**
 * Autostart: aplikacja uruchamia się razem z systemem (na Windowsie wpis w rejestrze
 * HKCU\Software\Microsoft\Windows\CurrentVersion\Run). Tylko na komputerze.
 * Domyślnie włączony: przy pierwszym uruchomieniu wersji z autostartem włączamy go raz,
 * potem decyduje wyłącznie przełącznik w menu (stan czytany z systemu).
 */
import { isAndroid, isTauri } from "./drivers";

const INIT_KEY = "fiszki-autostart-init";

export function autostartAvailable(): boolean {
  return isTauri() && !isAndroid();
}

/** Zwraca, czy autostart jest włączony; przy pierwszym uruchomieniu włącza go. */
export async function initAutostart(): Promise<boolean> {
  const { enable, isEnabled } = await import("@tauri-apps/plugin-autostart");
  if (!localStorage.getItem(INIT_KEY)) {
    await enable();
    localStorage.setItem(INIT_KEY, "1");
  }
  return isEnabled();
}

export async function setAutostart(on: boolean): Promise<boolean> {
  const { enable, disable, isEnabled } = await import("@tauri-apps/plugin-autostart");
  await (on ? enable() : disable());
  localStorage.setItem(INIT_KEY, "1");
  return isEnabled();
}
