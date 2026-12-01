// Wordmark glyph: two overlapping circles (the two parties) with the shared area filled.
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#F3F4F6" />
      <circle cx="12.5" cy="16" r="7.5" fill="none" stroke="#33449A" strokeWidth="2.4" />
      <circle cx="19.5" cy="16" r="7.5" fill="none" stroke="#A84B23" strokeWidth="2.4" />
      <path d="M16 9.6a7.5 7.5 0 0 1 0 12.8a7.5 7.5 0 0 1 0-12.8z" fill="#2A2F36" />
    </svg>
  );
}
