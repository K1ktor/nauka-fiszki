/**
 * Własne ikony aplikacji (zamiast emoji). Rysowane liniami w siatce 24×24, zaokrąglone końce,
 * kolor z `currentColor`. Elementy z klasą `ic-fill` dostają półprzezroczyste wypełnienie
 * (mocniejsze na aktywnej zakładce), a `ic-dot` – pełny kolor akcentu.
 */
import type { CSSProperties, ReactNode } from "react";

export type IconName =
  | "today" | "learn" | "review" | "shuffle" | "cards" | "add"
  | "menu" | "close" | "back" | "forward" | "chevron" | "play" | "check"
  | "settings" | "folder" | "download" | "edit" | "trash" | "sleep" | "wake"
  | "sun" | "moon" | "monitor" | "sound" | "mute" | "bell" | "sparkle" | "copy" | "file"
  | "flame" | "cloud" | "plus" | "pen" | "up" | "down" | "phone" | "laptop" | "trophy";

const P: Record<IconName, ReactNode> = {
  // Dziś: kartka kalendarza z zaznaczonym dniem
  today: (
    <>
      <rect className="ic-fill" x="3.5" y="5" width="17" height="15.5" rx="3.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <circle className="ic-dot" cx="12" cy="15" r="1.9" />
    </>
  ),
  // Nauka: fiszka z iskrą
  learn: (
    <>
      <rect className="ic-fill" x="3" y="6" width="14" height="15" rx="3" />
      <path d="M7 12h6M7 15.5h4" />
      <path className="ic-dot" d="M18.5 2.5l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" />
    </>
  ),
  // Powtórka: dwie strzałki w kółko wokół fiszki
  review: (
    <>
      <path d="M4.5 10.5A7.8 7.8 0 0 1 18 6.6l1.5 1.6" />
      <path d="M19.5 3.5v4.7h-4.7" />
      <path d="M19.5 13.5A7.8 7.8 0 0 1 6 17.4l-1.5-1.6" />
      <path d="M4.5 20.5v-4.7h4.7" />
      <rect className="ic-fill ic-dot-soft" x="9.3" y="9.3" width="5.4" height="5.4" rx="1.3" />
    </>
  ),
  // Swobodny: przecinające się strzałki
  shuffle: (
    <>
      <path d="M3 17h2.6c1.8 0 2.8-.7 3.8-2.1l3.2-5.8c1-1.4 2-2.1 3.8-2.1H20" />
      <path d="M3 7h2.6c1.8 0 2.8.7 3.8 2.1M12.6 14.9c1 1.4 2 2.1 3.8 2.1H20" />
      <path d="M17.5 4.5L20 7l-2.5 2.5M17.5 14.5L20 17l-2.5 2.5" />
    </>
  ),
  // Fiszki: stos kart
  cards: (
    <>
      <path d="M8 6.5V5.8A2.8 2.8 0 0 1 10.8 3h7.4A2.8 2.8 0 0 1 21 5.8v9.4a2.8 2.8 0 0 1-2.8 2.8H17" />
      <rect className="ic-fill" x="3" y="6.5" width="14" height="14.5" rx="2.8" />
      <path d="M6.5 11.5h7M6.5 15h4.5" />
    </>
  ),
  // Dodaj: karta z plusem
  add: (
    <>
      <rect className="ic-fill" x="3.5" y="3.5" width="17" height="17" rx="4.5" />
      <path d="M12 8.2v7.6M8.2 12h7.6" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  back: <path d="M19 12H5.5M11 6l-6 6 6 6" />,
  forward: <path d="M5 12h13.5M13 6l6 6-6 6" />,
  chevron: <path d="M9.5 6l6 6-6 6" />,
  up: <path d="M12 19V5.5M6 11l6-6 6 6" />,
  down: <path d="M12 5v13.5M6 13l6 6 6-6" />,
  play: <path className="ic-solid" d="M8 5.5v13a1 1 0 0 0 1.5.9l10.2-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  // Ustawienia: suwaki
  settings: (
    <>
      <path d="M4 7h9M18 7h2M4 17h3M12 17h8" />
      <circle className="ic-fill" cx="15.5" cy="7" r="2.5" />
      <circle className="ic-fill" cx="9.5" cy="17" r="2.5" />
    </>
  ),
  folder: <path className="ic-fill" d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.4c.7 0 1.3.3 1.8.8l1.3 1.4h6.5A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />,
  download: <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />,
  edit: (
    <>
      <path className="ic-fill" d="M4 20h4L19.2 8.8a2.8 2.8 0 0 0-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  pen: (
    <>
      <path className="ic-fill" d="M4 20h4L19.2 8.8a2.8 2.8 0 0 0-4-4L4 16z" />
      <path d="M13.5 6.5l4 4M14 20h6" />
    </>
  ),
  trash: <path d="M4 7h16M9.5 7V4.5h5V7M6.2 7l.9 12.2a1.5 1.5 0 0 0 1.5 1.3h6.8a1.5 1.5 0 0 0 1.5-1.3L17.8 7M10 11v6M14 11v6" />,
  sleep: <path className="ic-fill" d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z" />,
  moon: <path className="ic-fill" d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z" />,
  wake: (
    <>
      <circle className="ic-fill" cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  sun: (
    <>
      <circle className="ic-fill" cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  monitor: (
    <>
      <rect className="ic-fill" x="3" y="4" width="18" height="12.5" rx="2.5" />
      <path d="M8.5 20.5h7M12 16.5v4" />
    </>
  ),
  laptop: (
    <>
      <rect className="ic-fill" x="4.5" y="5" width="15" height="10.5" rx="2" />
      <path d="M2.5 19h19" />
    </>
  ),
  phone: (
    <>
      <rect className="ic-fill" x="6.5" y="2.5" width="11" height="19" rx="2.8" />
      <path d="M10.5 18h3" />
    </>
  ),
  sound: (
    <>
      <path className="ic-fill" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.3a7.8 7.8 0 0 1 0 11.4" />
    </>
  ),
  // Powiadomienia: dzwonek
  bell: (
    <>
      <path className="ic-fill" d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 21h4" />
    </>
  ),
  mute: (
    <>
      <path className="ic-fill" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>
  ),
  sparkle: (
    <>
      <path className="ic-fill" d="M10 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1L3 10.5l5.1-1.9z" />
      <path className="ic-dot" d="M18 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
    </>
  ),
  copy: (
    <>
      <rect className="ic-fill" x="8.5" y="8.5" width="12" height="12" rx="2.5" />
      <path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  file: (
    <>
      <path className="ic-fill" d="M6.5 3h7.2L19 8.3v10.2a2.5 2.5 0 0 1-2.5 2.5h-10A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3z" />
      <path d="M13.5 3v5.5H19M8 13h8M8 16.5h5" />
    </>
  ),
  flame: (
    <>
      <path className="ic-flame" d="M12 21.5c-3.9 0-6.5-2.7-6.5-6.2 0-3.3 2.2-5.3 3.5-7.4.4 1.6 1.3 2.6 2.4 3 0-3.2 1.2-5.9 3.4-8 .3 3 1.9 4.8 3.3 6.7 1.3 1.7 2.4 3.5 2.4 5.9 0 3.4-2.6 6-6.5 6z" />
      <path className="ic-flame-in" d="M12 21.5c-1.7 0-2.9-1.2-2.9-2.8 0-1.7 1.3-2.7 2.3-4.2 1 1.4 3.4 2.4 3.4 4.4 0 1.5-1.2 2.6-2.8 2.6z" />
    </>
  ),
  cloud: <path className="ic-fill" d="M7 18.5h10.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.5-1.2A4.6 4.6 0 0 0 7 18.5z" />,
  trophy: (
    <>
      <path className="ic-fill" d="M7 4h10v5a5 5 0 0 1-10 0z" />
      <path d="M7 6H4.5a3 3 0 0 0 3 4M17 6h2.5a3 3 0 0 1-3 4M12 14v3.5M8.5 20.5h7M9.5 17.5h5" />
    </>
  ),
};

export default function Icon({ name, size, className, style, title }: { name: IconName; size?: string; className?: string; style?: CSSProperties; title?: string }) {
  return (
    <svg
      className={className ? `ic ic-${name} ${className}` : `ic ic-${name}`}
      viewBox="0 0 24 24"
      width={size ?? "1.15em"}
      height={size ?? "1.15em"}
      style={style}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      aria-label={title}
      focusable="false"
    >
      {P[name]}
    </svg>
  );
}

/** Przycisk z ikoną i tekstem w jednej linii. */
export function IconText({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <span className="ic-text">
      <Icon name={icon} />
      <span>{children}</span>
    </span>
  );
}
