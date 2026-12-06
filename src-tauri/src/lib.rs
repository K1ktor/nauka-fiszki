mod auth;

/// Zapisuje plik tekstowy (eksport fiszek) pod ścieżką wybraną przez użytkownika w oknie „Zapisz jako”.
#[tauri::command]
fn save_text_file(app: tauri::AppHandle, path: String, contents: String) -> Result<(), String> {
    write_file(&app, &path, contents.as_bytes()).map_err(|e| format!("Nie udało się zapisać pliku: {e}"))
}

#[cfg(desktop)]
fn write_file(_app: &tauri::AppHandle, path: &str, bytes: &[u8]) -> std::io::Result<()> {
    std::fs::write(path, bytes)
}

/// Na telefonie okno „Zapisz jako” zwraca adres content://, który trzeba otworzyć przez system.
#[cfg(mobile)]
fn write_file(app: &tauri::AppHandle, path: &str, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::str::FromStr;
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
    let target = FilePath::from_str(path).map_err(|e| std::io::Error::other(e.to_string()))?;
    let mut opts = OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    let mut file = app.fs().open(target, opts)?;
    file.write_all(bytes)?;
    file.flush()
}

/// Strony czatów AI, które aplikacja może otworzyć w domyślnej przeglądarce (podpowiedź w imporcie CSV).
/// Do tego dochodzi plik APK najnowszego wydania (Android nie ma automatycznych aktualizacji).
const EXTERNAL_URLS: &[&str] = &[
    "https://chatgpt.com/",
    "https://claude.ai/new",
    "https://github.com/K1ktor/nauka-fiszki/releases/latest/download/Fiszki-android.apk",
];

/// Otwiera jeden z dozwolonych adresów w domyślnej przeglądarce systemu.
#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !EXTERNAL_URLS.contains(&url.as_str()) {
        return Err("Niedozwolony adres".into());
    }
    open_in_browser(&app, &url)
}

/// Otwiera adres w przeglądarce telefonu (Android/iOS).
#[cfg(mobile)]
pub(crate) fn open_in_browser(app: &tauri::AppHandle, url: &str) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Nie udało się otworzyć przeglądarki: {e}"))
}

/// Otwiera adres w domyślnej przeglądarce systemu (także stronę logowania Google).
#[cfg(desktop)]
pub(crate) fn open_in_browser(_app: &tauri::AppHandle, url: &str) -> Result<(), String> {
    // rundll32 + FileProtocolHandler przekazuje adres bez interpretacji znaków takich jak „&” w długich adresach logowania.
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(url).spawn();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(url).spawn();
    result.map(|_| ()).map_err(|e| format!("Nie udało się otworzyć przeglądarki: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        // SQLite: plik fiszki.db w katalogu danych aplikacji użytkownika.
        .plugin(tauri_plugin_sql::Builder::default().build())
        // Okno „Zapisz jako” przy eksporcie fiszek.
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_text_file, open_url, auth::google_sign_in, auth::google_sign_in_cancel]);

    // Otwieranie przeglądarki na telefonie.
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_opener::init()).plugin(tauri_plugin_fs::init());

    // Powiadomienia o nauce planowane w systemie (przypomnienia, seria, nowe fiszki, podsumowanie tygodnia).
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_notification::init());

    // Logowanie Google systemowym okienkiem Androida.
    #[cfg(target_os = "android")]
    let builder = builder.plugin(auth::android::init());

    // Automatyczne aktualizacje z GitHub Releases (tylko desktop).
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    builder
        .run(tauri::generate_context!())
        .expect("błąd podczas uruchamiania aplikacji");
}
