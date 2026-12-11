/** The "A" in the wordmark: a chevron with no crossbar, as tall as the capitals. */
function Chevron() {
  return (
    <svg viewBox="0 0 100 72" aria-hidden className="h-[0.72em] w-auto fill-current">
      <path d="M0 72 39 0h22l39 72H77L50 21 23 72z" />
    </svg>
  );
}

/** CARZA with its open, angular A's. Size it with a text-size class. */
export function Wordmark({
  as: Tag = 'span',
  className = '',
}: {
  as?: 'span' | 'h1';
  className?: string;
}) {
  return (
    <Tag
      aria-label="Carza"
      className={`font-display flex items-baseline gap-[0.2em] leading-none font-bold ${className}`}
    >
      <span>C</span>
      <Chevron />
      <span>R</span>
      <span>Z</span>
      <Chevron />
    </Tag>
  );
}
