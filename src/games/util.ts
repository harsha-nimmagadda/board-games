/** Small validation helpers for parseAction / parseView / settings.parse. */
export const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isInt = (x: unknown, min: number, max: number): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
export const clampInt = (x: unknown, min: number, max: number, fallback: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : fallback;
export const pick = <T extends string>(x: unknown, options: readonly T[], fallback: T): T => (options.includes(x as T) ? (x as T) : fallback);
export const bool = (x: unknown, fallback: boolean): boolean => (typeof x === 'boolean' ? x : fallback);
export const isIntArray = (x: unknown, len: number | null, min: number, max: number): x is number[] =>
  Array.isArray(x) && (len === null || x.length === len) && x.every((v) => isInt(v, min, max));
