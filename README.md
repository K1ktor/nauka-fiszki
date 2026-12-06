# Fiszki – lokalna aplikacja do nauki

Desktopowa aplikacja do samodzielnej nauki z fiszkami. Dane są na Twoim komputerze (plik SQLite), a po zalogowaniu przez Google także w chmurze (Firestore) i na innych urządzeniach.

## Funkcje

- **Drzewo kategorii** (0.13.0) – osobne zakładki **Nauka**, **Powtórka** i **Tryb swobodny**. W Nauce wybierasz,
  z czego się uczysz: „Wszystko” albo kafelek kategorii (np. Matematyka → Algebra liniowa → Macierze); kafelek z
  podkategoriami schodzi poziom niżej (okruszki i `Esc` wracają). Pod każdą kategorią pasek postępu: nauczone /
  w nauce / do nauki. Kolejność kategorii = kolejność nauki: pula Nauki (20 fiszek) bierze najpierw fiszki z
  wcześniejszych kategorii, w środku wg **priorytetu P1–P5** (P1 = najważniejsze). Powtórka – wspólna kolejka z
  opcjonalnym wyborem kategorii. Kategorie układa się w zakładce Fiszki → „Kategorie” (przeciąganie albo strzałki,
  zmiana nazwy, podkategorie, usuwanie – fiszki przechodzą poziom wyżej); tam też hurtowe „Przenieś do…” i „Priorytet…”.
  Kolejność trzymana jest w drzewie, więc wstawienie kategorii pomiędzy istniejące nie zmienia żadnej fiszki.
  Tagi zostają (przekrojowe), fiszki sprzed 0.13.0 są w „Bez kategorii”. Bez dziennego limitu nowych fiszek.
- **Ekran powitalny przy pierwszym uruchomieniu** (tylko na pustej bazie): wybór konta (logowanie Google
  albo lokalnie), motyw (ciemny – domyślny, jasny, systemowy), pierwsze fiszki (import CSV lub kreator) i tempo nauki
  (docelowa skuteczność).
- **Logowanie przez Google** (opcjonalne, aplikacja działa też bez konta) – na ekranie powitalnym albo przyciskiem
  „Zaloguj się” w pasku bocznym. Strona logowania otwiera się w przeglądarce systemowej, po zalogowaniu w pasku
  widać nazwę, e-mail i zdjęcie konta oraz „Wyloguj się”. Sesja przetrwa restart.
- **Synchronizacja z chmurą** (po zalogowaniu) – fiszki, tagi, oceny, stan powtórek, seria dni i ustawienia nauki
  zapisują się w chmurze i trafiają na inne urządzenia z tym samym kontem. Aplikacja dalej działa bez internetu,
  zmiany wysyłają się, gdy połączenie wróci. Pod nazwą konta widać „☁ Zsynchronizowano 22:15” (kliknięcie = synchronizuj teraz).
- **Kreator fiszek** (zakładka Dodaj fiszki → przycisk „Dodaj ręcznie”, `Esc` wraca do importu) – dodawanie po jednej: pytanie i odpowiedź obok siebie, `Tab` przechodzi
  do odpowiedzi, `Ctrl+Enter` zapisuje i czyści pola pod kolejną fiszkę. Tagi zostają między fiszkami, ostrzeżenie o
  duplikacie od razu przy wpisywaniu, opcja „dodaj też odwrotną” (np. przy słówkach) i lista ostatnio dodanych z
  możliwością poprawienia lub usunięcia.
- **Import fiszek z CSV** w formacie `pytanie,odpowiedź` (opcjonalnie trzecia kolumna z tagami: `biologia|komórka`)
  albo z nagłówkiem `pytanie,odpowiedź,ścieżka,priorytet,tagi` (ścieżka np. `Matematyka/Ułamki`, priorytet `P1`–`P5`).
  Plik można wygenerować w ChatGPT lub Claude: gotowy prompt do skopiowania (z listą Twoich kategorii – AI dopasowuje
  fiszki do drzewa, układa nowe kategorie od podstaw i ustawia priorytet) i przyciski otwierające czat w przeglądarce.
  Przed importem podgląd drzewa: nowe kategorie można przesunąć strzałkami, istniejące zostają na swoim miejscu.
  Separator (przecinek, średnik, tabulator) jest wykrywany automatycznie, działają cudzysłowy i pola wieloliniowe,
  nagłówek jest pomijany, duplikaty pytań są pomijane. Podgląd przed importem i możliwość dodania tagów do całego pliku.
- **Samoocena 1–5 gwiazdek** po odsłonięciu odpowiedzi (klawisze: `Spacja` – pokaż odpowiedź, `1`–`5` – ocena).
  Przy każdej gwiazdce widać, kiedy fiszka wróci.
- **Algorytm powtórek FSRS** wyznacza dzień kolejnego pokazu, z ustawianą **docelową skutecznością** (domyślnie 90%) – szczegóły niżej.
- **Eksport fiszek do CSV** – w zakładce Fiszki: zaznaczone fiszki albo wszystkie z bieżącego filtra, w formacie
  zgodnym z importem: `pytanie,odpowiedź,ścieżka,priorytet,tagi` + stan FSRS `termin,stabilność,trudność,ostatnia_powtórka,powtórki,pomyłki`
  i `etap` (`Nauka 2/3` / `Powtórka`). Puste pola FSRS = nowa fiszka. Fiszka z wypełnionym stanem po imporcie idzie
  prosto do Powtórki z zachowanym terminem (także przy pustym `etap`), do Nauki tylko przy `etap` = `Nauka …`.
- **Aktualizacje bez instalatora** – pasek postępu pobierania w aplikacji, cicha instalacja w tle i automatyczny restart.
- **Wpisywanie odpowiedzi** (opcjonalne, przełącznik w zakładce Nauka) – przed odsłonięciem wpisujesz odpowiedź,
  potem widzisz ją obok poprawnej z oznaczeniem: zgadza się / prawie (np. brak polskich znaków) / inaczej.
- **Ekran „Dziś”** – plan na dziś z pierścieniem postępu i szacowanym czasem („Zostało 24 fiszki · ok. 6 min”),
  seria dni z rzędu z rekordem i małą szachownicą aktywności z ostatnich 4 tygodni, panel **Postęp**
  (opanowane / w nauce / nowe, przyrost opanowanych w tym tygodniu, średnia ocen z 7 dni) i prognoza na 7 dni.
  Przy wielu tagach widać 6 z największą liczbą fiszek na dziś, resztę po rozwinięciu z wyszukiwarką.
- **Streak** – seria dni z rzędu z co najmniej jedną powtórką, rekord, ostrzeżenie gdy dziś jeszcze nie było nauki. **Bufor nocny:** do 3:00 nauka zalicza jeszcze wczorajszy dzień, jeśli nie był zaliczony (gdy był – liczy się już do dziś).
- **Tagi/kategorie** – filtrowanie nauki i listy fiszek po tagach, edycja tagów na fiszce.
- Wyszukiwarka, dodawanie/edycja/usuwanie fiszek.
- **Zaznaczanie wielu fiszek** – „Zaznacz wszystkie” (w obrębie bieżącego filtra), usuwanie i **usypianie** zaznaczonych.
  Uśpione fiszki nie pojawiają się w żadnej sesji nauki; można je obudzić (filtr „Uśpione”).
- **Tryb swobodny** (nauka bez oceny) – osobna zakładka: wybór kategorii i tagów (domyślnie „Wszystko”), przeglądanie fiszek bez gwiazdek,
  bez wpływu na terminy powtórek, serię i statystyki. Opcjonalnie tylko fiszki ze **średnią gwiazdek poniżej progu**
  (np. poniżej 2★), żeby pomijać to, co już umiesz; fiszki jeszcze nieocenione można włączyć lub wyłączyć.
- **Średnia gwiazdek każdej fiszki** – liczona z całej historii ocen (widoczna na liście Fiszki).
- Płynne przejścia między zakładkami (wyłączane przy systemowym „ograniczeniu ruchu”).
- **Motyw jasny / ciemny / systemowy** – przełącznik na dole paska bocznego, wybór jest zapamiętywany.

## Jak działa algorytm powtórek

Od wersji 0.5.0 aplikacja używa **FSRS** (Free Spaced Repetition Scheduler, wersja 5, domyślne parametry).
Dla każdej fiszki pamiętane są **stabilność** (po ilu dniach szansa przypomnienia spada do 90%) i **trudność** (1–10).
Kolejna powtórka wypada w dniu, w którym przewidywana szansa, że jeszcze pamiętasz fiszkę, spadnie do
**docelowej skuteczności**. Przy 90% średnio 9 na 10 powtórek kończy się przypomnieniem. Wyższa wartość = krótsze
odstępy i więcej powtórek, niższa = mniej pracy, ale więcej zapominania (zakres 70–99%).

| Ocena | Znaczenie | Ocena FSRS | Co się dzieje |
|---|---|---|---|
| 1★ | Nie pamiętam | Again | powrót **jutro**, stabilność spada |
| 2★ | Ledwo / fragment | Again | jak wyżej (fragment = nie zaliczone) |
| 3★ | Z trudem | Hard | zaliczone, odstęp rośnie wolno |
| 4★ | Dobrze | Good | zaliczone |
| 5★ | Perfekcyjnie | Easy | zaliczone, odstęp rośnie najszybciej |

Nowa fiszka: 1–3★ → jutro, 4★ → za 3 dni, 5★ → za 16 dni. Przy każdej gwiazdce widać, kiedy fiszka wróci.

**Przejście z SM-2 (wersje do 0.4.0):** przy pierwszym uruchomieniu 0.5.0 stan FSRS każdej ocenianej fiszki jest
odtwarzany z całej historii ocen. Termin powtórki nigdy nie jest przyspieszany: zostaje późniejszy z dotychczasowego
i wyliczonego przez FSRS. Logika jest w `src/lib/scheduler.ts`.

## Uruchomienie

### Wymagania (jednorazowo)

1. **Node.js 20+** – https://nodejs.org
2. **Rust** – https://rustup.rs
3. Zależności systemowe Tauri – https://v2.tauri.app/start/prerequisites/
   - **Windows:** Microsoft C++ Build Tools (WebView2 jest już w Windows 10/11)
   - **macOS:** `xcode-select --install`
   - **Linux (Debian/Ubuntu):** `sudo apt install libwebkit2gtk-4.1-dev build-essential libssl-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev`

### Start

```bash
npm install
npm run tauri dev      # uruchamia aplikację desktopową (pierwsza kompilacja Rusta trwa kilka minut)
```

Gotowy instalator (`.msi`/`.exe`, `.dmg`, `.deb`/`.AppImage`):

```bash
npm run tauri build    # wynik w src-tauri/target/release/bundle/
```

### Instalator Windows (.exe) zbudowany z Linuksa

Bez Windowsa i Visual Studio, przez MinGW:

```bash
sudo apt install nsis mingw-w64
rustup target add x86_64-pc-windows-gnu
npm run tauri build -- --target x86_64-pc-windows-gnu --bundles nsis
# wynik: src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/Fiszki_0.2.0_x64-setup.exe
```

Na samym Windowsie wystarczy `npm run tauri build`.

Szybki podgląd samego interfejsu w przeglądarce (bez Rusta, dane w localStorage):

```bash
npm run dev            # http://localhost:1420
```

Testy logiki (algorytm, CSV, streak, baza):

```bash
npm test
```

### Gdzie są moje dane?

Plik `fiszki.db` w katalogu danych aplikacji `pl.fiszki.nauka`:
- Windows: `%APPDATA%\pl.fiszki.nauka\`
- macOS: `~/Library/Application Support/pl.fiszki.nauka/`
- Linux: `~/.config/pl.fiszki.nauka/`

Kopia zapasowa = skopiowanie tego pliku.

## Automatyczne aktualizacje

Od wersji 0.3.0 aplikacja przy każdym uruchomieniu sprawdza, czy na GitHub Releases
(`K1ktor/nauka-fiszki`) jest nowsza wersja. Jeśli tak, na górze pojawia się pasek „Zaktualizuj”:
aplikacja sama pobiera nową wersję, instaluje ją i uruchamia się ponownie. Bez internetu nic się nie dzieje.

Paczki są podpisane kluczem: aplikacja ma w `tauri.conf.json` klucz publiczny, a klucz prywatny jest
tylko w sekrecie repozytorium `TAURI_SIGNING_PRIVATE_KEY`. **Nie zgub klucza prywatnego** – bez niego
zainstalowane aplikacje nie przyjmą kolejnych aktualizacji.

## Logowanie Google

Konto obsługuje Firebase Authentication (projekt `fiszki-baac1`). Okienko Google nie działa w oknie aplikacji,
więc logowanie działa jak w innych programach desktopowych (OAuth 2.0 z PKCE, RFC 8252): aplikacja uruchamia na
chwilę serwer na `127.0.0.1` z losowym portem, otwiera stronę Google w przeglądarce, odbiera kod, wymienia go na
`id_token` (`src-tauri/src/auth.rs`) i loguje się nim do Firebase (`src/lib/auth.ts`). Firebase trzyma sesję
w IndexedDB i sam odświeża tokeny.

Klient OAuth to „Aplikacja komputerowa” w Google Cloud. Jego „tajny klucz” nie jest w repozytorium: wkompilowuje
się go przy budowaniu ze zmiennej `GOOGLE_CLIENT_SECRET` (w GitHub Actions – sekret repozytorium o tej nazwie;
lokalnie np. `$env:GOOGLE_CLIENT_SECRET="GOCSPX-..."; npm run tauri dev`). Bez niego aplikacja działa, ale
logowanie pokaże komunikat o braku klucza. W trybie przeglądarki (`npm run dev`) używane jest zwykłe okienko Firebase.

## Synchronizacja z chmurą

Lokalna baza SQLite zostaje głównym miejscem pracy. Po zalogowaniu aplikacja synchronizuje ją z Cloud Firestore
(`src/lib/sync.ts` – scalanie, `src/lib/cloud.ts` – Firestore, `src/lib/useCloudSync.ts` – kiedy): zaraz po
uruchomieniu/zalogowaniu, kilka sekund po każdej zmianie, co 5 minut, po powrocie do okna i po odzyskaniu internetu.

Dane w Firestore:

- `users/{uid}` – ustawienia nauki (`settings`, `settingsUpdatedAt`), dni serii (`streakDays`) i drzewo kategorii
  (`categories`: uid → nazwa, rodzic, pozycja, czas zmiany, nagrobek po usunięciu; każda kategoria scalana osobno,
  ta sama nazwa pod tym samym rodzicem z dwóch urządzeń = jedna kategoria),
- `users/{uid}/cards/{id fiszki}` – treść, tagi, stan FSRS, etap Nauka/Powtórka i cała historia ocen fiszki;
  `syncedAt` (czas serwera) pozwala pobierać tylko zmiany od ostatniej synchronizacji.

Zasady scalania (także przy kilku urządzeniach):

- oceny – suma z obu stron (każda ocena ma własny identyfikator, nic nie ginie),
- treść, tagi, uśpienie, stan FSRS – wygrywa wersja zmieniona później,
- usunięcie – „nagrobek” z czasem usunięcia, porównywany z czasem ostatniej zmiany,
- to samo pytanie dodane osobno na dwóch urządzeniach – jedna fiszka,
- seria – suma dni; ustawienia nauki – nowsze wygrywają (motyw i dźwięki są osobno na każdym urządzeniu).

Pierwsze logowanie na komputerze, na którym są już fiszki, łączy je z tym, co jest w chmurze. Wylogowanie niczego
nie usuwa – fiszki zostają na komputerze, a zmiany z czasu bez logowania wyślą się przy następnym logowaniu.

Koszty: wystarcza bezpłatny plan Spark (50 tys. odczytów i 20 tys. zapisów dziennie). Ocena fiszki to jeden zapis,
a synchronizacja bez zmian to 2 odczyty.

Reguły bezpieczeństwa są w `firestore.rules` (każdy widzi tylko swoje dane) – trzeba je wkleić w konsoli Firebase:
Firestore Database → Reguły → Opublikuj.

### Jak wydać nową wersję

1. Podnieś numer wersji w `package.json`, `src-tauri/tauri.conf.json` i `src-tauri/Cargo.toml` (np. 0.3.0 → 0.4.0).
2. Zatwierdź zmiany i wypchnij je na gałąź `wydanie`:
   ```bash
   git commit -am "Wersja 0.4.0"
   git push && git push origin main:wydanie
   ```
   (Zamiast tego można też wypchnąć tag: `git tag v0.4.0 && git push origin v0.4.0`.)
3. GitHub Actions (`.github/workflows/release.yml`) zbuduje instalator Windows, podpisze go
   i opublikuje wydanie z plikiem `latest.json`. Trwa to ok. 10–15 minut.

Repozytorium musi być publiczne – z prywatnego aplikacja nie pobierze aktualizacji.

## Android

Ta sama aplikacja działa na telefonie (Tauri 2, projekt Android w `src-tauri/gen/android`).

- **Instalacja:** pobierz `Fiszki-android.apk` z najnowszego wydania na GitHub Releases i otwórz go na telefonie
  (Android zapyta o zgodę na instalowanie aplikacji spoza Sklepu Play).
- **Aktualizacje:** aplikacja sprawdza przy starcie najnowsze wydanie i proponuje pobranie nowego APK. Instalacja „na wierzch”
  zachowuje fiszki – pod warunkiem, że każda wersja jest podpisana tym samym kluczem.
- **Logowanie Google:** systemowe okienko Androida (Credential Manager, `GoogleSignInPlugin.kt`) zwraca id_token dla
  klienta internetowego Firebase. W Google Cloud jest klient OAuth typu Android (pakiet `pl.fiszki.nauka` + SHA-1 klucza podpisu).
  Przeglądarka nie działa: Android usypia aplikację w tle i nikt nie odbiera powrotu z Google.
- **Układ:** na wąskim ekranie zakładki są na dolnym pasku, a konto, motyw i dźwięki pod przyciskiem ☰ w prawym górnym rogu.
- **Powiadomienia** (od 0.17.0, `src/lib/reminders.ts` + `notify.ts`, `tauri-plugin-notification`): codzienne przypomnienie
  o wybranej godzinie z liczbą powtórek, ratowanie serii o 21:00 (gdy dzień nie jest zaliczony), nowe fiszki w Nauce
  (2 h po przypomnieniu, jeśli nie było Nauki) i podsumowanie tygodnia w niedzielę o 19:00. Ustawienia w menu ☰:
  godzina, przełącznik każdego rodzaju, cisza nocna (domyślnie 22:00–8:00; powiadomienie przesuwa się przed nią albo
  na jej koniec). Aplikacja planuje je w systemie na 14 dni naprzód przy starcie, po każdej zmianie i przy wyjściu,
  więc działają przy zamkniętej aplikacji i po restarcie telefonu. Ustawienia są zapisane tylko na tym telefonie.
- **Budowanie:** workflow `.github/workflows/android.yml` (przy każdym PR – APK w „Artifacts”; przy wydaniu – dołączany do wydania).
  Lokalnie: Android Studio + NDK, `npm run tauri android build -- --apk`.
- **Klucz podpisu:** sekrety repozytorium `ANDROID_KEYSTORE` (plik `.jks` zakodowany base64, alias `fiszki`) i `ANDROID_KEY_PASSWORD`.
  Klucza nie wolno zgubić ani wymienić – telefony z zainstalowanymi Fiszkami przyjmą aktualizację tylko z tym samym podpisem.

## Przykładowy plik

`przyklady/przyklad-fiszki.csv` – 10 fiszek do przetestowania importu.

## Struktura

```
src/
  lib/scheduler.ts   algorytm powtórek (SM-2 na 1–5 gwiazdek)
  lib/csv.ts         parser CSV
  lib/streak.ts      liczenie serii dni
  lib/progress.ts    postęp opanowania, tempo nauki, ostatnie tygodnie
  lib/db.ts          schemat SQLite i operacje na danych
  lib/drivers.ts     SQLite przez Tauri (desktop) lub sql.js (przeglądarka/testy)
  lib/sync.ts        synchronizacja z chmurą: scalanie danych z kilku urządzeń
  lib/cloud.ts       Firestore (odczyt/zapis fiszek w chmurze)
  components/        Dashboard, Study (nauka), CardList (fiszki), ImportView
src-tauri/           powłoka desktopowa Tauri 2 (Rust) z pluginem SQL
```
