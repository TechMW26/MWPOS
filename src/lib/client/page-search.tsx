"use client";

import { createContext, useContext, useEffect, useState } from "react";

// One search bar per page.
// Inside the Admin shell the header search bar is the page's search: a page calls
// usePageSearch("Search users...") and the header box filters that page's list.
// Outside it (ASM / C&F / distributor app) the page shows its own single box.
type PageSearchState = {
  query: string;
  setQuery: (value: string) => void;
  placeholder: string | null;
  setPlaceholder: (value: string | null) => void;
};

export const PageSearchContext = createContext<PageSearchState | null>(null);

export function usePageSearch(placeholder: string): { query: string; setQuery: (value: string) => void; inHeader: boolean } {
  const shell = useContext(PageSearchContext);
  const [local, setLocal] = useState("");
  const setPlaceholder = shell?.setPlaceholder;
  useEffect(() => {
    if (!setPlaceholder) return;
    setPlaceholder(placeholder);
    return () => setPlaceholder(null);
  }, [setPlaceholder, placeholder]);
  return shell ? { query: shell.query, setQuery: shell.setQuery, inHeader: true } : { query: local, setQuery: setLocal, inHeader: false };
}
