"use client";

import { distributorMatches } from "@/lib/client/distributor-search";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { LogOut, Menu, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { getJson, invalidateJson } from "@/lib/client/api-cache";
import { useRouter } from "next/navigation";
import { PageSearchContext } from "@/lib/client/page-search";

export interface AppNavItem {
  href: string;
  label: string;
  icon: Icon;
}

interface AppShellProps {
  children: React.ReactNode;
  nav: AppNavItem[];
  bottomNav?: AppNavItem[];
  roleLabel: string;
}

export function AppShell({ children, nav, bottomNav, roleLabel }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [results, setResults] = useState<Array<{ label: string; type: string; href: string; hint?: string }>>([]);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  // When the open page has a list, the header box searches that list (see usePageSearch).
  const [pageQuery, setPageQuery] = useState("");
  const [pagePlaceholder, setPagePlaceholder] = useState<string | null>(null);
  const pageSearch = useMemo(() => ({ query: pageQuery, setQuery: setPageQuery, placeholder: pagePlaceholder, setPlaceholder: setPagePlaceholder }), [pageQuery, pagePlaceholder]);
  const listMode = pagePlaceholder !== null;
  useEffect(() => {
    // New page: start with an empty box (or the ?search= it was opened with).
    const fromUrl = new URLSearchParams(window.location.search).get("search");
    setPageQuery(fromUrl ?? "");
    setSearch("");
    setSearchOpen(false);
  }, [pathname]);
  const mobileNav = (bottomNav ?? nav).slice(0, 5);
  const activeItem = useMemo(
    () => nav.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)) ?? nav[0],
    [nav, pathname]
  );
  const routeFor = (kind: "product" | "store" | "order") => {
    const fallback = activeItem?.href ?? nav[0]?.href ?? "/";
    if (kind === "product") return nav.find((item) => /catalog|product/i.test(item.label))?.href ?? fallback;
    if (kind === "store") return nav.find((item) => /store|distributor/i.test(item.label))?.href ?? fallback;
    return nav.find((item) => /^orders?$/i.test(item.label))?.href ?? nav.find((item) => /order/i.test(item.label))?.href ?? fallback;
  };
  const portal = `/${pathname.split("/").filter(Boolean)[0] ?? ""}`;
  const isAdminPortal = portal === "/admin" || portal === "/superadmin";
  function openMenu() {
    setMenuClosing(false);
    setMenuOpen(true);
  }

  function closeMenu() {
    setMenuClosing(true);
    window.setTimeout(() => {
      setMenuOpen(false);
      setMenuClosing(false);
    }, 180);
  }

  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      if (!searchBoxRef.current?.contains(event.target as Node)) setSearchOpen(false);
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  useEffect(() => {
    const query = search.trim().toLowerCase();
    if (query.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      const next: Array<{ label: string; type: string; href: string; hint?: string }> = [];
      const [products, stores, people] = await Promise.all([
        getJson<any[]>("/api/products", { ttlMs: 300_000 }).catch(() => []),
        getJson<any[]>("/api/stores", { ttlMs: 60_000 }).catch(() => []),
        isAdminPortal ? getJson<any[]>("/api/users", { ttlMs: 60_000 }).catch(() => []) : Promise.resolve([]),
      ]);
      // Distributors: name, code (MWD-0733 or 733), city, phone. Opens the distributor's profile.
      if (Array.isArray(stores)) {
        const storeBase = portal === "/admin" ? "/admin/distributors" : portal === "/superadmin" ? "/superadmin/stores" : portal === "/asm" ? "/asm/distributors" : portal === "/cf" ? "/cf/distributors" : "";
        stores
          .filter((store) => distributorMatches(store, search))
          .slice(0, 5)
          .forEach((store) => next.push({
            label: `${store.name ?? store.id}${store.code ? ` (${store.code})` : ""}`,
            type: store.type === "DISTRIBUTOR" ? "Distributor" : "Store",
            href: storeBase && store.type === "DISTRIBUTOR" ? `${storeBase}/${store.id}` : routeFor("store"),
            hint: [store.city, store.state].filter(Boolean).join(", "),
          }));
      }
      // People (Admin): ASM and C&F open their profile, others the Users list.
      if (Array.isArray(people)) {
        people
          .filter((person) => person.role !== "DISTRIBUTOR" && `${person.displayName ?? ""} ${person.phone ?? ""} ${person.altPhone ?? ""}`.toLowerCase().includes(query))
          .slice(0, 4)
          .forEach((person) => next.push({
            label: person.displayName || person.phone,
            type: person.role === "C_AND_F" ? "C&F" : person.role === "ASM" ? "ASM" : "User",
            href: person.role === "ASM" ? `${portal}/store-managers/${person.uid}` : person.role === "C_AND_F" ? `${portal}/cfs/${person.uid}` : `${portal}/users`,
            hint: person.phone ?? "",
          }));
      }
      if (Array.isArray(products)) {
        products
          .filter((product) => `${product.name ?? ""} ${product.id ?? ""} ${product.category ?? ""}`.toLowerCase().includes(query))
          .slice(0, 4)
          .forEach((product) => next.push({ label: product.name ?? product.id, type: "Product", href: routeFor("product"), hint: product.category }));
      }
      if (query.length >= 3) {
        next.push({ label: `Search orders for "${search.trim()}"`, type: "Orders", href: `${routeFor("order")}?search=${encodeURIComponent(search.trim())}`, hint: "Open order list" });
      }
      setResults(next.slice(0, 10));
      setSearchOpen(true);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search, nav]);

  return (
    <PageSearchContext.Provider value={pageSearch}>
    <div data-mw-app-shell className="min-h-dvh bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r bg-card/95 px-4 py-5 shadow-sm backdrop-blur lg:flex lg:flex-col">
        <Brand roleLabel={roleLabel} />
        <NavList nav={nav} pathname={pathname} className="mt-6 flex-1" />
        <SignOutLink />
      </aside>

      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur lg:ml-72">
        <div className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:px-6">
          <MobileLogo />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{roleLabel}</p>
            <h1 className="truncate text-lg font-semibold sm:text-xl">{activeItem?.label ?? "Dashboard"}</h1>
          </div>
          {/* The page's one search bar: same place on every page. Phone: full width under the title. */}
          <div ref={searchBoxRef} className="relative order-last w-full md:order-none md:w-[26rem] md:max-w-[40vw]">
            <form
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                if (listMode) return;
                const first = results[0];
                if (first) router.push(first.href);
              }}
              className="flex h-11 items-center gap-2 rounded-lg border bg-muted/40 px-3 text-sm text-muted-foreground transition-colors focus-within:border-primary focus-within:bg-background focus-within:ring-2 focus-within:ring-primary/20"
            >
              <Search className="h-4 w-4 shrink-0" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search products, orders, stores..."
                aria-label="Search products, orders, stores"
                className="w-full bg-transparent outline-none placeholder:text-muted-foreground"
              />
            </form>
            {searchOpen && search.trim().length >= 2 && (
              <div className="absolute right-0 top-12 z-50 w-full overflow-hidden rounded-lg border bg-card shadow-lg animate-in">
                {results.length ? results.map((result, index) => (
                  <Link
                    key={`${result.type}-${result.label}-${index}`}
                    href={result.href}
                    onClick={() => setSearchOpen(false)}
                    className="block px-3 py-2 text-sm transition-colors hover:bg-muted"
                  >
                    <span className="font-medium">{result.label}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{result.type}{result.hint ? ` · ${result.hint}` : ""}</span>
                  </Link>
                )) : (
                  <div className="px-3 py-3 text-sm text-muted-foreground">No matching products or stores.</div>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="Open navigation"
            title="Open navigation"
            onClick={openMenu}
            className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground transition-all hover:text-foreground active:scale-95 lg:hidden"
          >
            <Menu className="h-7 w-7 stroke-[2.2]" />
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            className={cn("absolute inset-0 bg-foreground/30", menuClosing ? "animate-overlay-out" : "animate-overlay")}
            onClick={closeMenu}
          />
          <aside className={cn("relative ml-auto flex h-full w-[min(86vw,20rem)] flex-col border-l bg-card p-4 shadow-xl", menuClosing ? "animate-drawer-right-out" : "animate-drawer-right")}>
            <div className="flex items-start justify-between gap-3">
              <Brand roleLabel={roleLabel} />
              <button
                type="button"
                aria-label="Close navigation"
                title="Close navigation"
                onClick={closeMenu}
                className="inline-flex h-10 w-10 items-center justify-center text-muted-foreground transition-all hover:text-foreground active:scale-95"
              >
                <X className="h-7 w-7 stroke-[2.2]" />
              </button>
            </div>
            <NavList nav={nav} pathname={pathname} onNavigate={closeMenu} className="mt-6 flex-1" />
            <SignOutLink />
          </aside>
        </div>
      )}

      <main className="lg:ml-72">
        <div className="w-full p-3 pb-24 sm:p-4 sm:pb-24 lg:p-4">
          {children}
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
        <div className="grid grid-cols-5 gap-1">
          {mobileNav.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-label={item.label}
                className={cn(
                  "flex min-w-0 flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-semibold text-muted-foreground transition-all active:scale-95",
                  active ? "bg-primary text-primary-foreground shadow-sm" : "hover:bg-muted hover:text-foreground"
                )}
              >
                <item.icon className="h-6 w-6 stroke-[2.2]" />
                <span className="max-w-20 truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function MobileLogo() {
  return (
    <Link href="/" className="flex h-11 w-11 items-center justify-center overflow-hidden lg:hidden" title="Home">
      <Image src="/MW_POS.png" alt="MW-POS" width={44} height={44} className="h-full w-full object-contain" priority />
    </Link>
  );
}

function Brand({ roleLabel }: { roleLabel: string }) {
  return (
    <Link href="/" className="block" title="Go to home">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center overflow-hidden">
          <Image src="/MW_POS.png" alt="MW-POS" width={44} height={44} className="h-full w-full object-contain" />
        </div>
        <div>
          <p className="text-lg font-bold leading-tight">MW-POS</p>
          <p className="text-xs text-muted-foreground">{roleLabel}</p>
        </div>
      </div>
    </Link>
  );
}

function NavList({
  nav,
  pathname,
  className,
  onNavigate,
}: {
  nav: AppNavItem[];
  pathname: string;
  className?: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className={cn("space-y-1 overflow-y-auto pr-1", className)} aria-label="Primary navigation">
      {nav.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            title={item.label}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function SignOutLink() {
  const router = useRouter();

  async function handleSignOut() {
    try {
      const [{ signOut }, { getFirebaseAuth }] = await Promise.all([
        import("firebase/auth"),
        import("@/lib/db/client"),
      ]);
      await signOut(getFirebaseAuth());
    } catch { /* ignore */ }
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch { /* ignore */ }
    invalidateJson();
    router.push("/login");
  }

  return (
    <button
      onClick={handleSignOut}
      title="Sign out"
      className="mt-4 flex items-center gap-3 rounded-md border px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground w-full text-left"
    >
      <LogOut className="h-4 w-4" />
      Sign Out
    </button>
  );
}
