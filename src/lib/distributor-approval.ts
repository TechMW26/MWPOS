// Client-safe helpers for the "who confirms a new distributor" flow.

export const REJECT_REASONS = ["Documents not complete", "Wrong details", "Already a distributor", "Not in this region", "Not needed now"] as const;

type Approvable = { approvalStatus?: string | null; approvalBy?: string | null; rejectReason?: string | null };

export function approvalBadge(store: Approvable): { label: string; tone: "active" | "waiting" | "rejected" } {
  if (store.approvalStatus === "APPROVED") return { label: "Active", tone: "active" };
  if (store.approvalStatus === "REJECTED") return { label: "Not approved", tone: "rejected" };
  return { label: store.approvalBy === "C_AND_F" ? "Waiting for C&F" : "Waiting for Admin", tone: "waiting" };
}

export const APPROVAL_TONE_CLASS = {
  active: "bg-emerald-100 text-emerald-800",
  waiting: "bg-amber-100 text-amber-800",
  rejected: "bg-red-100 text-red-700",
} as const;

export function creatorText(store: { createdByName?: string | null; createdByRole?: string | null }): string {
  const role = store.createdByRole === "C_AND_F" ? "C&F" : store.createdByRole === "ASM" ? "ASM" : store.createdByRole === "ADMIN" || store.createdByRole === "SUPERADMIN" ? "Admin" : "";
  if (!store.createdByName && !role) return "";
  return `Added by ${store.createdByName || role}${store.createdByName && role ? ` (${role})` : ""}`;
}
