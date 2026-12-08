/**
 * The CARZA wordmark, white on transparent, for the black Coming Soon screen. Traced from the brand
 * wordmark so it stays crisp at any size. To use a different logo, replace
 * public/brand/carza-wordmark-white.svg (and the size below if its proportions differ).
 */
export function ComingSoonLogo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small SVG: nothing for the optimizer to do
    <img
      src="/brand/carza-wordmark-white.svg"
      alt="CARZA"
      width={1240}
      height={198}
      fetchPriority="high"
      className="h-auto w-[220px] select-none sm:w-[260px]"
      draggable={false}
    />
  );
}
