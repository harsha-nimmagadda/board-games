/** True when the player asked their device for less motion. Canvas animations must check this; CSS has its own rule. */
let query: MediaQueryList | null = null;
export function reducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  query ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  return query.matches;
}
