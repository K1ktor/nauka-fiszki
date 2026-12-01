/**
 * Kot – maskotka aplikacji. Własna grafika SVG (bez plików), kolory z motywu (zmienne --cat-* w styles.css),
 * więc dobrze wygląda w jasnym i ciemnym motywie. Animacje (machanie ogonem, mrugnięcie, iskierki) są w juice.css
 * i działają tylko bez „ogranicz ruch”.
 */
export default function Mascot({ size = 14, title = "Kot – maskotka Fiszek" }: { size?: number; title?: string }) {
  return (
    <svg className="mascot" viewBox="0 0 220 190" width={`${size}rem`} height={`${(size * 190) / 220}rem`} role="img" aria-label={title}>
      <title>{title}</title>
      {/* cień */}
      <ellipse cx="112" cy="178" rx="78" ry="7" className="cat-shadow" />

      {/* stos fiszek z ptaszkiem */}
      <g className="cat-cards">
        <rect x="14" y="130" width="58" height="40" rx="6" transform="rotate(-8 43 150)" className="cat-card back" />
        <rect x="18" y="128" width="58" height="40" rx="6" transform="rotate(4 47 148)" className="cat-card back" />
        <rect x="16" y="126" width="58" height="42" rx="6" className="cat-card" />
        <path d="M33 147 l8 8 l16 -17" className="cat-check" />
      </g>

      {/* ogon */}
      <g className="cat-tail">
        <path d="M150 162 C 186 166 198 132 182 108" className="cat-tail-fur" />
        <path d="M187 120 C 186 114 184 111 182 108" className="cat-tail-tip" />
      </g>

      {/* tułów */}
      <path d="M74 172 C 66 134 82 104 112 104 C 142 104 158 134 150 172 Z" className="cat-fur" />
      <path d="M92 128 c-3 -2 -6 -1 -8 1 M134 128 c3 -2 6 -1 8 1" className="cat-stripe" />
      <ellipse cx="112" cy="146" rx="21" ry="25" className="cat-belly" />
      <ellipse cx="97" cy="172" rx="12" ry="7" className="cat-paw" />
      <ellipse cx="127" cy="172" rx="12" ry="7" className="cat-paw" />

      {/* głowa */}
      <g className="cat-head">
        <path d="M72 66 L76 26 L104 50 Z" className="cat-fur" />
        <path d="M152 66 L148 26 L120 50 Z" className="cat-fur" />
        <path d="M78 58 L80 36 L97 50 Z" className="cat-ear" />
        <path d="M146 58 L144 36 L127 50 Z" className="cat-ear" />
        <ellipse cx="112" cy="80" rx="46" ry="39" className="cat-fur" />
        <path d="M112 43 v11 M100 45 l2.5 9 M124 45 l-2.5 9" className="cat-stripe" />
        <path d="M67 84 l9 2 M68 92 l8 0 M157 84 l-9 2 M156 92 l-8 0" className="cat-stripe thin" />

        {/* oczy: zadowolone łuki, a przy mrugnięciu (animacja) krótko się zamykają */}
        <g className="cat-eyes">
          <path d="M88 80 q8 -9 16 0" className="cat-line" />
          <path d="M120 80 q8 -9 16 0" className="cat-line" />
        </g>
        <ellipse cx="85" cy="93" rx="7.5" ry="4.5" className="cat-blush" />
        <ellipse cx="139" cy="93" rx="7.5" ry="4.5" className="cat-blush" />
        <path d="M107.5 90 h9 l-4.5 5.5 Z" className="cat-nose" />
        <path d="M112 95.5 q-4 6 -9 2.5 M112 95.5 q4 6 9 2.5" className="cat-line thin" />
        <path d="M80 97 L56 93 M80 102 L57 104 M144 97 L168 93 M144 102 L167 104" className="cat-whisker" />
      </g>

      {/* iskierki */}
      <g className="cat-sparkles">
        <path d="M178 40 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3 Z" />
        <path d="M44 72 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2 Z" />
        <path d="M196 76 l1.6 4 l4 1.6 l-4 1.6 l-1.6 4 l-1.6 -4 l-4 -1.6 l4 -1.6 Z" />
      </g>
    </svg>
  );
}
