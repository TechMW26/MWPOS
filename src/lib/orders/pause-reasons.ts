// Fixed reasons a C&F must pick from to pause an order (shown in a dropdown).
// Kept short so they fit on one line on a phone. Safe to import on client and server.
export const PAUSE_REASONS = [
  "Payment pending from distributor",
  "Old dues not cleared yet",
  "Credit limit crossed, clear dues",
  "Stock not available right now",
  "Wrong product or quantity ordered",
  "Waiting for distributor confirmation call",
] as const;

export type PauseReason = (typeof PAUSE_REASONS)[number];

export function isPauseReason(value: unknown): value is PauseReason {
  return typeof value === "string" && (PAUSE_REASONS as readonly string[]).includes(value);
}

export type PauseInfo = { reason: string; at: string; byName: string | null };

// Reads the pause fields from any order-like object. null = not paused.
export function pauseOf(order: { pausedAt?: string | null; pauseReason?: string | null; pausedByName?: string | null } | null | undefined): PauseInfo | null {
  if (!order?.pausedAt) return null;
  return { reason: order.pauseReason || "Paused", at: order.pausedAt, byName: order.pausedByName ?? null };
}
