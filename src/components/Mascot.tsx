import type { ReactNode } from "react";

/**
 * Kot – maskotka aplikacji wg concept artu Wiktora: czarny kot z fioletowym szalikiem i fioletowymi uszami.
 * Paleta z arkusza postaci: sierść #1C1B1F, obrys/cień #3A353F, akcent #8B75FF, oczy #F5F5F5 (kolory w styles.css,
 * klasy .kot-*). Wszystko to wektory SVG (bez plików), więc kot jest ostry w każdym rozmiarze.
 * Animacje (ogon, mrugnięcie, „zzz”, iskierki, machanie łapką) są w juice.css i działają tylko bez „ogranicz ruch”.
 */
export type MascotPose =
  | "sit" // neutralny, siedzi
  | "wave" // macha łapką – powitanie
  | "happy" // zadowolony, iskierki
  | "sleep" // śpi zwinięty w kłębek – nic więcej na dziś
  | "trophy" // z pucharem – koniec sesji
  | "grad" // w czapce absolwenta – wszystko nauczone
  | "book" // czyta książkę
  | "box" // w pustym pudełku – brak fiszek
  | "peek"; // wygląda zza krawędzi – ekran ładowania

const TITLES: Record<MascotPose, string> = {
  sit: "Kot – maskotka Fiszek",
  wave: "Kot macha łapką",
  happy: "Zadowolony kot",
  sleep: "Śpiący kot",
  trophy: "Kot z pucharem",
  grad: "Kot w czapce absolwenta",
  book: "Kot czyta książkę",
  box: "Kot w pustym pudełku",
  peek: "Kot wygląda zza krawędzi",
};

type Eyes = "open" | "happy" | "closed";

export default function Mascot({ pose = "sit", size = 12, title }: { pose?: MascotPose; size?: number; title?: string }) {
  const label = title ?? TITLES[pose];
  const peek = pose === "peek";
  // „peek” to tylko głowa z łapkami – niższy obrazek.
  const vb = peek ? "0 0 200 120" : "0 0 200 200";
  const h = peek ? (size * 120) / 200 : size;
  return (
    <svg className={`mascot kot-${pose}`} viewBox={vb} width={`${size}rem`} height={`${h}rem`} role="img" aria-label={label}>
      <title>{label}</title>
      {POSES[pose]()}
    </svg>
  );
}

/* ---------- części kota ---------- */

/** Głowa w (x, y): uszy, pyszczek, oczy, nos, wąsy. */
function Head({ x = 100, y = 70, eyes = "open", rot = 0, s = 1 }: { x?: number; y?: number; eyes?: Eyes; rot?: number; s?: number }) {
  return (
    <g className="kot-head" transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      {/* uszy */}
      <path d="M-46 -6 C-52 -30 -50 -50 -44 -58 C-40 -62 -34 -58 -12 -38 Z" className="kot-fur" />
      <path d="M46 -6 C52 -30 50 -50 44 -58 C40 -62 34 -58 12 -38 Z" className="kot-fur" />
      <path d="M-40 -18 C-44 -34 -43 -45 -40 -50 C-36 -50 -30 -44 -20 -35 Z" className="kot-violet" />
      <path d="M40 -18 C44 -34 43 -45 40 -50 C36 -50 30 -44 20 -35 Z" className="kot-violet" />
      {/* pyszczek */}
      <path d="M-54 6 C-54 -26 -30 -40 0 -40 C30 -40 54 -26 54 6 C54 30 30 42 0 42 C-30 42 -54 30 -54 6 Z" className="kot-fur" />
      {/* oczy */}
      {eyes === "open" && (
        <g className="kot-eyes">
          <circle cx="-21" cy="4" r="12" className="kot-eye" />
          <circle cx="21" cy="4" r="12" className="kot-eye" />
        </g>
      )}
      {eyes === "happy" && (
        <g>
          <path d="M-32 9 Q-21 -6 -10 9" className="kot-eye-line" />
          <path d="M10 9 Q21 -6 32 9" className="kot-eye-line" />
        </g>
      )}
      {eyes === "closed" && (
        <g>
          <path d="M-32 4 Q-21 15 -10 4" className="kot-eye-line" />
          <path d="M10 4 Q21 15 32 4" className="kot-eye-line" />
        </g>
      )}
      {/* nos */}
      <path d="M-4.5 19 h9 l-4.5 5 Z" className="kot-nose" />
      {/* wąsy */}
      <path d="M-44 14 L-66 9 M-44 21 L-66 23 M44 14 L66 9 M44 21 L66 23" className="kot-whisker" />
    </g>
  );
}

/** Tułów siedzącego kota z przednimi łapkami. */
function Body() {
  return (
    <g>
      <path d="M58 182 C50 150 62 112 100 108 C138 112 150 150 142 182 Z" className="kot-fur" />
      <path d="M86 140 C84 156 84 168 86 180 M114 140 C116 156 116 168 114 180" className="kot-edge-line" />
      <ellipse cx="74" cy="181" rx="11" ry="5" className="kot-paw" />
      <ellipse cx="126" cy="181" rx="11" ry="5" className="kot-paw" />
    </g>
  );
}

/** Ogon zawinięty w lewo do góry (obrys + sierść). */
function Tail({ d = "M70 176 C34 182 22 150 34 128" }: { d?: string }) {
  return (
    <g className="kot-tail">
      <path d={d} className="kot-tail-edge" />
      <path d={d} className="kot-tail-fur" />
    </g>
  );
}

/** Szalik pod pyszczkiem z końcówką z frędzlami po prawej. */
function Scarf({ end = true }: { end?: boolean }) {
  return (
    <g className="kot-scarf">
      {end && (
        <g>
          <path d="M114 120 L132 118 L136 154 L118 157 Z" className="kot-violet-dark" />
          <path d="M120 156.5 l-0.6 6 M125 155.8 l-0.6 6 M130 155 l-0.6 6 M134.5 154.4 l-0.6 6" className="kot-fringe" />
        </g>
      )}
      <path d="M60 110 C80 122 120 122 140 110 C144 114 144 122 140 126 C120 138 80 138 60 126 C56 122 56 114 60 110 Z" className="kot-violet" />
    </g>
  );
}

function Shadow({ cx = 100, cy = 186, rx = 64 }: { cx?: number; cy?: number; rx?: number }) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry="7" className="kot-shadow" />;
}

/** Czteroramienna iskierka. */
function Spark({ x, y, r = 8 }: { x: number; y: number; r?: number }) {
  const q = r * 0.28;
  return <path d={`M${x} ${y - r} Q${x + q} ${y - q} ${x + r} ${y} Q${x + q} ${y + q} ${x} ${y + r} Q${x - q} ${y + q} ${x - r} ${y} Q${x - q} ${y - q} ${x} ${y - r} Z`} />;
}

/** Siedzący kot – podstawa większości póz. */
function Sitting({ eyes = "open", scarfEnd = true, children }: { eyes?: Eyes; scarfEnd?: boolean; children?: ReactNode }) {
  return (
    <>
      <Shadow />
      <Tail />
      <Body />
      <Head eyes={eyes} />
      <Scarf end={scarfEnd} />
      {children}
    </>
  );
}

/* ---------- pozy ---------- */

const POSES: Record<MascotPose, () => ReactNode> = {
  sit: () => <Sitting />,

  wave: () => (
    <>
      <Shadow />
      <Tail />
      <Body />
      <Head eyes="open" />
      <Scarf end={false} />
      <g className="kot-wave">
        <path d="M128 132 C140 118 150 100 154 80" className="kot-limb-edge" />
        <path d="M128 132 C140 118 150 100 154 80" className="kot-limb-fur" />
        <g className="kot-marks">
          <path d="M166 66 l8 -6 M170 80 l9 -1 M160 56 l3 -9" />
        </g>
      </g>
    </>
  ),

  happy: () => (
    <Sitting eyes="happy">
      <g className="kot-sparkles">
        <Spark x={30} y={60} r={9} />
        <Spark x={172} y={52} r={11} />
        <Spark x={168} y={104} r={6} />
      </g>
    </Sitting>
  ),

  sleep: () => (
    <>
      <Shadow cy={178} rx={78} />
      {/* kłębek */}
      <path d="M44 176 C36 140 70 112 116 112 C160 112 182 140 176 176 Z" className="kot-fur" />
      <path d="M150 128 C162 138 168 152 168 166" className="kot-edge-line" />
      {/* ogon owinięty z przodu */}
      <Tail d="M174 170 C160 184 110 184 86 178" />
      <Head x={78} y={140} eyes="closed" s={0.8} rot={-6} />
      <g className="kot-zzz">
        <text x="128" y="96" fontSize="20">z</text>
        <text x="146" y="78" fontSize="26">z</text>
        <text x="166" y="56" fontSize="32">Z</text>
      </g>
    </>
  ),

  trophy: () => (
    <Sitting eyes="happy" scarfEnd={false}>
      <g className="kot-trophy">
        <path d="M80 144 C70 144 68 162 84 164 M120 144 C130 144 132 162 116 164" className="kot-handle" />
        <path d="M78 140 H122 V152 C122 166 112 172 100 172 C88 172 78 166 78 152 Z" className="kot-violet" />
        <rect x="96" y="171" width="8" height="7" className="kot-violet-dark" />
        <rect x="84" y="177" width="32" height="8" rx="3" className="kot-violet-dark" />
        <path d="M100 145 l2.5 5 l5.5 0.8 l-4 3.9 l1 5.4 l-5 -2.6 l-5 2.6 l1 -5.4 l-4 -3.9 l5.5 -0.8 Z" className="kot-star" />
      </g>
      <ellipse cx="76" cy="154" rx="8" ry="7" className="kot-paw-front" />
      <ellipse cx="124" cy="154" rx="8" ry="7" className="kot-paw-front" />
      <g className="kot-marks">
        <path d="M150 64 l7 -8 M158 76 l10 -3 M144 54 l2 -10" />
      </g>
    </Sitting>
  ),

  grad: () => (
    <Sitting eyes="open">
      <g className="kot-cap">
        <path d="M74 36 V46 C88 56 112 56 126 46 V36 Z" className="kot-cap-base" />
        <path d="M54 30 L100 14 L146 30 L100 46 Z" className="kot-cap-top" />
        <path d="M100 30 L138 34 L140 58" className="kot-tassel" />
        <rect x="135" y="56" width="10" height="13" rx="3" className="kot-violet" />
        <circle cx="100" cy="30" r="3.5" className="kot-violet" />
      </g>
    </Sitting>
  ),

  book: () => (
    <Sitting eyes="happy" scarfEnd={false}>
      <g className="kot-book">
        <path d="M100 136 L62 130 L64 172 L100 178 Z" className="kot-violet" />
        <path d="M100 136 L138 130 L136 172 L100 178 Z" className="kot-violet" />
        <path d="M100 136 V178" className="kot-spine" />
        <path d="M70 142 L92 145 M70 151 L92 154 M70 160 L88 163 M130 142 L108 145 M130 151 L108 154" className="kot-page-line" />
      </g>
      <ellipse cx="62" cy="152" rx="8" ry="9" className="kot-paw-front" />
      <ellipse cx="138" cy="152" rx="8" ry="9" className="kot-paw-front" />
    </Sitting>
  ),

  box: () => (
    <>
      <Shadow cy={188} rx={72} />
      {/* tylna ścianka pudełka */}
      <path d="M44 118 L60 100 H140 L156 118 Z" className="kot-box-back" />
      <path d="M44 120 L26 108 L34 100 L60 100 Z M156 120 L174 108 L166 100 L140 100 Z" className="kot-box-flap" />
      <Head x={100} y={92} eyes="open" />
      <ellipse cx="80" cy="122" rx="10" ry="7" className="kot-paw-front" />
      <ellipse cx="120" cy="122" rx="10" ry="7" className="kot-paw-front" />
      {/* przód pudełka z klapkami */}
      <path d="M44 120 H156 V182 H44 Z" className="kot-box" />
      <path d="M100 141 L110 151 L100 161 L90 151 Z" className="kot-violet" />
      <g className="kot-marks">
        <path d="M150 50 l7 -8 M158 64 l10 -3 M144 40 l2 -10" />
      </g>
    </>
  ),

  peek: () => (
    <>
      <Head x={100} y={66} eyes="open" />
      <ellipse cx="72" cy="108" rx="13" ry="8" className="kot-paw-front" />
      <ellipse cx="128" cy="108" rx="13" ry="8" className="kot-paw-front" />
    </>
  ),
};
