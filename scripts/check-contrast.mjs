// Checks WCAG AA contrast (4.5:1 for text) for every text token in docs/DESIGN.md's palette on the
// paper, card and inset surfaces, and on each token's own soft pill, in both themes. Exits non-zero
// on any failure. The tokens mirror app/globals.css.
//   node scripts/check-contrast.mjs
const THEMES = {
  light: { paper: '#F4F5F7', sheet: '#FFFFFF', 'sheet-2': '#EEF0F3', ink: '#1C2026', 'ink-2': '#4A515C', muted: '#646B76',
    bank: '#33449A', partner: '#A84B23', lift: '#1F7A55', block: '#B3261E', warn: '#8A5A00', ai: '#6B4FB3',
    'bank-soft': '#E6E9F8', 'partner-soft': '#F8E9E1', 'lift-soft': '#E1F2EA', 'block-soft': '#FBE7E5', 'warn-soft': '#FBF0D9', 'ai-soft': '#EFEAFA' },
  dark: { paper: '#12151A', sheet: '#1A1E24', 'sheet-2': '#232830', ink: '#E9EBEF', 'ink-2': '#B7BDC7', muted: '#959CA7',
    bank: '#9AA8F0', partner: '#F0A27C', lift: '#5BD3A0', block: '#FF8A80', warn: '#F2C063', ai: '#B9A6F2',
    'bank-soft': '#232A4A', 'partner-soft': '#3F2A20', 'lift-soft': '#173A2C', 'block-soft': '#44201E', 'warn-soft': '#3D3018', 'ai-soft': '#2B2442' },
};
const TEXT = ['ink', 'ink-2', 'muted', 'bank', 'partner', 'lift', 'block', 'warn', 'ai'];
const SURFACES = ['paper', 'sheet', 'sheet-2'];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (h) => { const [r, g, b] = rgb(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
let fails = 0;
for (const [name, t] of Object.entries(THEMES)) {
  for (const fg of TEXT) {
    for (const s of SURFACES) {
      const r = ratio(t[fg], t[s]);
      if (r < 4.5) { fails++; console.log(`FAIL ${name} ${fg} on ${s}: ${r.toFixed(2)}`); }
    }
    const soft = t[`${fg}-soft`];
    if (soft) { const r = ratio(t[fg], soft); if (r < 4.5) { fails++; console.log(`FAIL ${name} ${fg} on its pill: ${r.toFixed(2)}`); } }
  }
}
console.log(fails ? `${fails} pairs below 4.5:1` : 'All text tokens meet WCAG AA (4.5:1) on every surface and pill, both themes.');
process.exit(fails ? 1 : 0);
