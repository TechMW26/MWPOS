import { adminDb } from "@/lib/db/admin";

// Short, human-friendly distributor code (MWD-0001, MWD-0002, ...), unique across the app.
// The counter is increased in a transaction, so two distributors can never get the same code.
export async function nextDistributorCode(): Promise<string> {
  const result = await adminDb.ref("counters/distributorCode").transaction((current: number | null) => (Number(current) || 0) + 1);
  if (!result.committed) throw new Error("Could not create a distributor code. Please try again.");
  return formatDistributorCode(Number(result.snapshot.val()));
}

export function formatDistributorCode(value: number): string {
  return `MWD-${String(value).padStart(4, "0")}`;
}