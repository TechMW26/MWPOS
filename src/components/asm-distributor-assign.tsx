'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { distributorMatches } from '@/lib/client/distributor-search';
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, Store } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { invalidateJson } from '@/lib/client/api-cache';

type DistributorRow = { id: string; name: string; code?: string | null; city?: string; districtId?: string | null; asmId?: string | null; isActive?: boolean };
type AsmRow = { uid: string; displayName?: string; phone?: string };

// Superadmin/Admin: tick the distributors that belong to this ASM.
// A ticked distributor is seen only by this ASM; unticked ones follow the district.
export function AsmDistributorAssign({ asmUid, onChanged }: { asmUid: string; onChanged?: () => void }) {
  const [distributors, setDistributors] = useState<DistributorRow[] | null>(null);
  const [asmNames, setAsmNames] = useState<Record<string, string>>({});
  const { query, setQuery, inHeader } = usePageSearch('Search distributors by code, name or city');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function load() {
    const [storesRes, usersRes] = await Promise.all([fetch('/api/distributors', { cache: 'no-store' }), fetch('/api/users?role=ASM', { cache: 'no-store' })]);
    const stores = await storesRes.json().catch(() => []);
    const users = await usersRes.json().catch(() => []);
    setDistributors(Array.isArray(stores) ? stores : []);
    setAsmNames(Object.fromEntries((Array.isArray(users) ? users : []).map((user: AsmRow) => [user.uid, user.displayName || user.phone || 'ASM'])));
  }
  useEffect(() => { load().catch(() => setDistributors([])); }, [asmUid]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (distributors ?? [])
      .filter((item) => !q || distributorMatches(item, q))
      .sort((a, b) => Number(b.asmId === asmUid) - Number(a.asmId === asmUid) || a.name.localeCompare(b.name));
  }, [distributors, query, asmUid]);
  const assignedCount = (distributors ?? []).filter((item) => item.asmId === asmUid).length;

  async function toggle(item: DistributorRow) {
    const assign = item.asmId !== asmUid;
    if (assign && item.asmId && !window.confirm(`${item.name} is with ${asmNames[item.asmId] || 'another ASM'}. Move it to this ASM?`)) return;
    setBusy(item.id); setError('');
    try {
      const response = await fetch('/api/stores/asm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storeId: item.id, asmId: assign ? asmUid : null }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.message || 'Could not save');
      setDistributors((current) => (current ?? []).map((row) => row.id === item.id ? { ...row, asmId: assign ? asmUid : null } : row));
      invalidateJson('/api/distributors'); invalidateJson('/api/stores'); invalidateJson('/api/dashboard');
      onChanged?.();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save');
    } finally {
      setBusy('');
    }
  }

  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2"><Store className="h-4 w-4" />Assigned distributors ({assignedCount})</CardTitle>
      <p className="text-sm text-muted-foreground">Tick the distributors this ASM handles. A ticked distributor is seen only by this ASM.</p>
    </CardHeader>
    <CardContent className="space-y-3">
      {!inHeader && <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by code, name or city" aria-label="Search distributors" />
      </div>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!distributors ? <div className="flex items-center justify-center py-6 text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading</div>
        : rows.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No distributors found.</p>
        : <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-xl border">
          {rows.map((item) => {
            const mine = item.asmId === asmUid;
            const other = item.asmId && !mine ? asmNames[item.asmId] || 'another ASM' : null;
            return <li key={item.id}>
              <label className={`flex cursor-pointer items-center gap-3 px-3 py-3 ${mine ? 'bg-blue-50' : ''}`}>
                <input type="checkbox" className="h-5 w-5" checked={mine} disabled={busy === item.id} onChange={() => toggle(item)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{item.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[item.code, item.city, item.districtId?.split('|')[1]].filter(Boolean).join(' · ')}</span>
                </span>
                {busy === item.id ? <Loader2 className="h-4 w-4 animate-spin" />
                  : other ? <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">With {other}</span>
                  : !item.asmId ? <span className="shrink-0 text-xs text-muted-foreground">By district</span> : null}
              </label>
            </li>;
          })}
        </ul>}
    </CardContent>
  </Card>;
}