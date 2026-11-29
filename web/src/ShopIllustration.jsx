// A flat, drawn kirana scene: a shopkeeper at the counter speaking into a phone. No photo, no real person.
export default function ShopIllustration({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 360 260" role="img" aria-label="Illustration: a shopkeeper at a kirana counter speaking an order into a phone">
      {/* shelves */}
      <rect x="20" y="20" width="320" height="150" rx="14" fill="#0e5f37" />
      {[52, 92, 132].map((y) => <rect key={y} x="36" y={y} width="288" height="6" rx="3" fill="#0a4729" />)}
      {[[44, 30, '#f2c21b'], [70, 34, '#dcece2'], [92, 28, '#f8efcf'], [120, 32, '#f2c21b'], [146, 30, '#dcece2'], [230, 30, '#f8efcf'], [258, 34, '#f2c21b'], [286, 28, '#dcece2']]
        .map(([x, h, c], i) => <rect key={'a' + i} x={x} y={52 - h + 6} width="20" height={h - 6} rx="3" fill={c} />)}
      {[[44, '#dcece2'], [74, '#f2c21b'], [104, '#f8efcf'], [236, '#f2c21b'], [266, '#dcece2'], [296, '#f8efcf']]
        .map(([x, c], i) => <rect key={'b' + i} x={x} y="68" width="24" height="24" rx="4" fill={c} />)}
      {[[44, '#f8efcf'], [70, '#dcece2'], [96, '#f2c21b'], [240, '#dcece2'], [270, '#f2c21b'], [298, '#f8efcf']]
        .map(([x, c], i) => <circle key={'c' + i} cx={x + 10} cy="120" r="11" fill={c} />)}
      {/* shopkeeper */}
      <path d="M128 250 C128 196 150 172 180 172 C210 172 232 196 232 250 Z" fill="#f8efcf" />
      <path d="M158 178 L180 212 L202 178 Z" fill="#ffffff" opacity=".9" />
      <rect x="150" y="196" width="60" height="54" rx="6" fill="#121a15" opacity=".85" />
      <circle cx="180" cy="140" r="28" fill="#c98b5a" />
      <path d="M152 134 C154 112 206 108 208 134 C200 124 162 124 152 134 Z" fill="#2b2118" />
      <path d="M168 154 C176 160 186 160 194 154" stroke="#2b2118" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* arm + phone */}
      <path d="M214 210 C236 196 238 176 226 158" stroke="#c98b5a" strokeWidth="16" fill="none" strokeLinecap="round" />
      <rect x="214" y="128" width="22" height="38" rx="5" fill="#121a15" transform="rotate(14 225 147)" />
      {/* voice waves */}
      {[16, 30, 44].map((r, i) => <path key={r} d={`M${248 + r * 0.2} ${128 - r * 0.6} A ${r} ${r} 0 0 1 ${248 + r * 0.2} ${158 + r * 0.6}`}
        stroke="#f2c21b" strokeWidth="5" fill="none" strokeLinecap="round" opacity={1 - i * 0.25} />)}
      {/* counter */}
      <rect x="0" y="226" width="360" height="34" rx="8" fill="#f2c21b" />
      <rect x="0" y="226" width="360" height="8" rx="4" fill="#d9ab0f" />
    </svg>
  )
}
