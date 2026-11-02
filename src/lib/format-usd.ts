/** "$1.50" for dollars and up, "$0.025" / "$0.00625" for fractions: no rounding that hides a rate. */
export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$?";
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${Number(value.toPrecision(3))}`;
}
