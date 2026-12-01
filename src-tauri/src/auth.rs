//! Logowanie przez Google w przeglądarce systemowej.
//!
//! Okienko Google nie działa w oknie aplikacji (webview), więc logowanie odbywa się tak, jak w innych
//! programach desktopowych (OAuth 2.0 dla aplikacji natywnych, RFC 8252):
//! 1. aplikacja uruchamia na chwilę mały serwer na 127.0.0.1 (losowy port),
//! 2. otwiera stronę logowania Google w domyślnej przeglądarce (z PKCE i losowym `state`),
//! 3. Google przekierowuje przeglądarkę z powrotem na 127.0.0.1 z jednorazowym kodem,
//! 4. kod jest wymieniany na `id_token`, który front przekazuje do Firebase (signInWithCredential).
//!
//! Na Androidzie logowanie odbywa się inaczej – systemowym okienkiem Google (moduł `android` niżej).

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Klient OAuth typu „Aplikacja komputerowa” z projektu Google Cloud fiszki-baac1.
const CLIENT_ID: &str = "523469827085-7lrb1d4vlm74a20utsh9i3vpeagmk49q.apps.googleusercontent.com";

/// „Tajny klucz” klienta desktopowego. Google wymaga go przy wymianie kodu, ale w aplikacjach
/// desktopowych nie jest on prawdziwą tajemnicą (bezpieczeństwo zapewnia PKCE). Mimo to nie trzymamy go
/// w publicznym repozytorium: jest wstawiany przy budowaniu ze zmiennej środowiskowej
/// (sekret repozytorium GOOGLE_CLIENT_SECRET w GitHub Actions).
const CLIENT_SECRET: Option<&str> = option_env!("GOOGLE_CLIENT_SECRET");

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";

/// Ile czekamy, aż użytkownik dokończy logowanie w przeglądarce.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

/// Ustawiane przez przycisk „Anuluj”, przerywa oczekiwanie na przeglądarkę.
static CANCELLED: AtomicBool = AtomicBool::new(false);
/// Czy trwa logowanie (drugie kliknięcie nie uruchamia kolejnego serwera).
static RUNNING: AtomicBool = AtomicBool::new(false);

fn random_token(bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).map_err(|e| format!("Brak losowości systemu: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(buf))
}

fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn auth_url(redirect_uri: &str, state: &str, challenge: &str) -> String {
    let query = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("client_id", CLIENT_ID)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", "openid email profile")
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state)
        .append_pair("prompt", "select_account")
        .finish();
    format!("{AUTH_URL}?{query}")
}

/// Wynik przekierowania z Google: kod albo błąd (np. użytkownik kliknął „Anuluj”).
#[derive(Debug, PartialEq)]
enum Callback {
    Code(String),
    Denied(String),
    /// Inne żądanie (np. /favicon.ico) albo zły `state` – ignorujemy i czekamy dalej.
    Other,
}

/// Rozbiera pierwszą linię żądania HTTP, np. `GET /?state=..&code=.. HTTP/1.1`.
fn parse_callback(request_line: &str, expected_state: &str) -> Callback {
    let mut parts = request_line.split_whitespace();
    if parts.next() != Some("GET") {
        return Callback::Other;
    }
    let Some(target) = parts.next() else { return Callback::Other };
    let Some((path, query)) = target.split_once('?') else { return Callback::Other };
    if path != "/" {
        return Callback::Other;
    }
    let (mut code, mut error, mut state) = (None, None, None);
    for (k, v) in url::form_urlencoded::parse(query.as_bytes()) {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            _ => {}
        }
    }
    if state.as_deref() != Some(expected_state) {
        return Callback::Other;
    }
    match (code, error) {
        (Some(c), _) => Callback::Code(c),
        (None, Some(e)) => Callback::Denied(e),
        _ => Callback::Other,
    }
}

fn respond(stream: &mut TcpStream, ok: bool) {
    let (title, text) = if ok {
        ("Zalogowano", "Zalogowano w Fiszkach. Możesz wrócić do aplikacji.")
    } else {
        ("Nie zalogowano", "Logowanie zostało przerwane. Możesz wrócić do aplikacji.")
    };
    // Na telefonie karta przeglądarki zasłania aplikację – dajemy przycisk, który do niej wraca.
    let back = if cfg!(target_os = "android") {
        "<p><a class=\"btn\" href=\"intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=pl.fiszki.nauka;end\">Wróć do Fiszek</a></p>"
    } else {
        ""
    };
    let body = format!(
        "<!doctype html><html lang=\"pl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
         <title>{title} – Fiszki</title>\
         <style>body{{font-family:system-ui,sans-serif;background:#14161c;color:#e8e9ee;display:grid;place-items:center;height:100vh;margin:0}}\
         div{{text-align:center;max-width:420px;padding:24px}}b{{color:#8ab4ff;font-size:40px}}\
         .btn{{display:inline-block;margin-top:12px;padding:12px 28px;border-radius:10px;background:#4f46e5;color:#fff;text-decoration:none;font-weight:600}}</style></head>\
         <body><div><b>◆</b><h2>{title}</h2><p>{text}</p>{back}</div></body></html>"
    );
    let resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

/// Czeka na przekierowanie z przeglądarki i zwraca kod autoryzacji.
fn wait_for_code(listener: &TcpListener, state: &str) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let started = Instant::now();
    loop {
        if CANCELLED.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        if started.elapsed() > LOGIN_TIMEOUT {
            return Err("Minął czas na zalogowanie. Spróbuj ponownie.".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]);
                let first_line = request.lines().next().unwrap_or("");
                match parse_callback(first_line, state) {
                    Callback::Code(code) => {
                        respond(&mut stream, true);
                        return Ok(code);
                    }
                    Callback::Denied(e) => {
                        respond(&mut stream, false);
                        return Err(if e == "access_denied" { "cancelled".into() } else { format!("Google odrzucił logowanie: {e}") });
                    }
                    Callback::Other => {
                        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    }
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(format!("Błąd lokalnego serwera logowania: {e}")),
        }
    }
}

async fn exchange_code(code: &str, verifier: &str, redirect_uri: &str, secret: &str) -> Result<String, String> {
    let body = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("client_id", CLIENT_ID)
        .append_pair("client_secret", secret)
        .append_pair("code", code)
        .append_pair("code_verifier", verifier)
        .append_pair("grant_type", "authorization_code")
        .append_pair("redirect_uri", redirect_uri)
        .finish();
    let resp = http_client()?
        .post(TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Brak połączenia z Google: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    let json: serde_json::Value = serde_json::from_str(&text).map_err(|_| format!("Nieoczekiwana odpowiedź Google ({status})"))?;
    if let Some(id_token) = json.get("id_token").and_then(|v| v.as_str()) {
        return Ok(id_token.to_string());
    }
    let err = json.get("error_description").or_else(|| json.get("error")).and_then(|v| v.as_str()).unwrap_or("nieznany błąd");
    Err(format!("Google nie wydał tokenu: {err}"))
}

/// Klient HTTPS. Na komputerze sprawdza certyfikaty systemem, na Androidzie wbudowaną listą
/// głównych urzędów (systemowy weryfikator wymagałby tam dodatkowej biblioteki Javy).
fn http_client() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(
        webpki_root_certs::TLS_SERVER_ROOT_CERTS
            .iter()
            .filter_map(|c| reqwest::Certificate::from_der(c.as_ref()).ok()),
    );
    builder.build().map_err(|e| format!("Nie udało się przygotować połączenia: {e}"))
}

struct RunningGuard;
impl Drop for RunningGuard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

/// Klient OAuth „internetowy” projektu Firebase fiszki-baac1. Na Androidzie systemowe okienko logowania
/// wydaje id_token dla tego klienta (aplikację rozpoznaje osobny klient typu Android: pakiet + SHA-1 klucza).
#[cfg(target_os = "android")]
const WEB_CLIENT_ID: &str = "523469827085-78008ha8afq1tpmsvuidpad7m6tvn5ag.apps.googleusercontent.com";

/// Android: logowanie systemowym okienkiem Google (Credential Manager, GoogleSignInPlugin.kt).
/// Przeglądarka nie wchodzi w grę – Android usypia aplikację w tle i nikt nie odbiera powrotu z Google.
#[cfg(target_os = "android")]
pub mod android {
    use serde::{Deserialize, Serialize};
    use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
    use tauri::{Manager, Runtime};

    pub struct GoogleSignIn<R: Runtime>(PluginHandle<R>);

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SignInArgs<'a> {
        client_id: &'a str,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct SignInResponse {
        id_token: String,
    }

    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("google-signin")
            .setup(|app, api| {
                let handle = api.register_android_plugin("pl.fiszki.nauka", "GoogleSignInPlugin")?;
                app.manage(GoogleSignIn(handle));
                Ok(())
            })
            .build()
    }

    pub async fn sign_in(app: tauri::AppHandle) -> Result<String, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let plugin = app.state::<GoogleSignIn<tauri::Wry>>();
            plugin
                .0
                .run_mobile_plugin::<SignInResponse>("signIn", SignInArgs { client_id: super::WEB_CLIENT_ID })
                .map(|r| r.id_token)
                .map_err(|e| match e {
                    tauri::plugin::mobile::PluginInvokeError::InvokeRejected(r) => {
                        r.message.unwrap_or_else(|| "Logowanie Google nie powiodło się.".into())
                    }
                    other => format!("Logowanie Google nie powiodło się: {other}"),
                })
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

/// Pełne logowanie: otwiera przeglądarkę i zwraca `id_token` Google (albo błąd „cancelled”).
#[tauri::command]
pub async fn google_sign_in(app: tauri::AppHandle) -> Result<String, String> {
    #[cfg(target_os = "android")]
    return android::sign_in(app).await;
    #[cfg(not(target_os = "android"))]
    browser_sign_in(app).await
}

#[cfg_attr(target_os = "android", allow(dead_code))]
async fn browser_sign_in(app: tauri::AppHandle) -> Result<String, String> {
    let Some(secret) = CLIENT_SECRET.filter(|s| !s.is_empty()) else {
        return Err("Ta wersja aplikacji została zbudowana bez klucza logowania Google (GOOGLE_CLIENT_SECRET).".into());
    };
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("Logowanie już trwa – dokończ je w przeglądarce.".into());
    }
    let _guard = RunningGuard;
    CANCELLED.store(false, Ordering::SeqCst);

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Nie udało się uruchomić logowania: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}");
    let verifier = random_token(48)?;
    let state = random_token(24)?;
    crate::open_in_browser(&app, &auth_url(&redirect_uri, &state, &pkce_challenge(&verifier)))?;

    let wait_state = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || wait_for_code(&listener, &wait_state))
        .await
        .map_err(|e| e.to_string())??;
    exchange_code(&code, &verifier, &redirect_uri, secret).await
}

/// Przerywa trwające logowanie (przycisk „Anuluj”).
#[tauri::command]
pub fn google_sign_in_cancel() {
    CANCELLED.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_rfc7636_example() {
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn parses_callback() {
        assert_eq!(parse_callback("GET /?state=abc&code=4%2F0X&scope=email HTTP/1.1", "abc"), Callback::Code("4/0X".into()));
        assert_eq!(parse_callback("GET /?error=access_denied&state=abc HTTP/1.1", "abc"), Callback::Denied("access_denied".into()));
        assert_eq!(parse_callback("GET /?state=zly&code=1 HTTP/1.1", "abc"), Callback::Other);
        assert_eq!(parse_callback("GET /favicon.ico HTTP/1.1", "abc"), Callback::Other);
    }

    #[test]
    fn auth_url_has_pkce_and_loopback() {
        let u = auth_url("http://127.0.0.1:5555", "st", "ch");
        assert!(u.starts_with(AUTH_URL));
        assert!(u.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A5555"));
        assert!(u.contains("code_challenge_method=S256"));
        assert!(u.contains("scope=openid+email+profile"));
    }
}
