/** Absolute points with one decimal: 0.125 -> "12.5". */
export function formatPoints(delta: number): string {
  return (Math.abs(delta) * 100).toFixed(1);
}

/** 0..1 value as a percent with one decimal: 0.675 -> "67.5%". */
export function formatPercent(value: number | null): string {
  return value === null ? "-" : `${(value * 100).toFixed(1)}%`;
}
