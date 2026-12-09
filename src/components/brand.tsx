/** Placeholder crest until the school's official logo is provided. */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="12" fill="#C9A227" />
      <path d="M24 9 37 14v10c0 8-5.6 13.4-13 15-7.4-1.6-13-7-13-15V14l13-5Z" fill="#122141" />
      <text x="24" y="29.5" textAnchor="middle" fontFamily="var(--font-jakarta), sans-serif" fontWeight="800" fontSize="11" fill="#E2C164">IHS</text>
    </svg>
  );
}
