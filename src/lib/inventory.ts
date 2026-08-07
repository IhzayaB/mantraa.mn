// Single source of truth for inventory thresholds and helpers.
// Keep this in sync across admin dashboard, stock editor, inventory report and nav badge.

/** A variant is "low stock" when its total (online + offline) quantity is at or below this. */
export const LOW_STOCK_THRESHOLD = 5;

/** Online quantity that is still sellable after subtracting reserved (pending) orders. */
export function availableOnline(
  onlineStock?: number | null,
  reservedOnlineStock?: number | null,
): number {
  return Math.max(0, (onlineStock ?? 0) - (reservedOnlineStock ?? 0));
}
