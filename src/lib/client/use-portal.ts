"use client";

import { usePathname } from "next/navigation";

// The user-management pages are shared by Superadmin and Admin.
// base = where links should point; isAdmin = hide Superadmin-only things.
export function usePortal() {
  const pathname = usePathname() || "";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  return { base: isAdmin ? "/admin" : "/superadmin", isAdmin };
}
