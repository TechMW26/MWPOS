'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { useEffect, useMemo, useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Check, X, UserPlus, Loader2, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { SearchBox } from '@/components/ui/search-box';
import { personMatches } from '@/lib/client/people-search';
import Link from 'next/link';
import { useRealtimeList } from '@/lib/hooks/use-realtime-list';
import { usePortal } from '@/lib/client/use-portal';
import { PhoneInput } from '@/components/ui/phone-input';
import { INDIAN_STATES, getDistrictsForState } from '@/lib/indian-districts';
import type { District, ASMLocation } from '@/types/models';
import { createUserChecked, regionResultText, RegionPicker, regionRowsToIds, RegionTakeoverDialog, type RegionConflict, type RegionRow } from '@/components/region-takeover';
import type { SalesRegion } from '@/lib/regions/region-types';

interface LocationRow {
  key: number; // React key
  state: string;
  district: string;
  ward: string;
  districtId: string;
}

const formatRupees = (paise: number) => `\u20B9${Math.round(paise / 100).toLocaleString('en-IN')}`;

export default function AsmPage() {
  const [showAdd, setShowAdd] = useState(false);
  const { base } = usePortal();
  // ASM territory = State -> Region (all districts of the region).
  const [regionRows, setRegionRows] = useState<RegionRow[]>([{ key: 1, state: '', regionId: '' }]);
  const [salesRegions, setSalesRegions] = useState<SalesRegion[]>([]);
  const [addAltPhone, setAddAltPhone] = useState('');
  useEffect(() => { fetch('/api/regions?lite=1', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((d) => setSalesRegions(Array.isArray(d?.regions) ? d.regions : [])).catch(() => {}); }, []);
  // Numbers per ASM (last 30 days) for the list.
  const [asmStats, setAsmStats] = useState<Record<string, { distributors: number; orders30: number; value30: number; pending: number; lastOrderAt: string | null }>>({});
  useEffect(() => { fetch('/api/admin/team-stats', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((d) => setAsmStats(d?.asmStats ?? {})).catch(() => {}); }, []);
  // Region already has an ASM: hold the form data until Superadmin says Yes / No.
  const [takeover, setTakeover] = useState<{ body: Record<string, unknown>; conflicts: RegionConflict[] } | null>(null);
  const [takeoverBusy, setTakeoverBusy] = useState(false);
  const [addPhone, setAddPhone] = useState('');
  const [addPhoneCode, setAddPhoneCode] = useState('+91');
  const [addName, setAddName] = useState('');
  const [locations, setLocations] = useState<LocationRow[]>([
    { key: 0, state: '', district: '', ward: '', districtId: '' },
  ]);
  const [locationCounter, setLocationCounter] = useState(1);
  const [districts, setDistricts] = useState<District[]>([]);
  const [areaCache, setAreaCache] = useState<Record<string, string[]>>({});
  const [areasLoading, setAreasLoading] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const { data: liveManagers, loading, error, live } = useRealtimeList({
    path: 'users',
    fallbackUrl: '/api/users?role=ASM',
    orderChild: 'role',
    equalValue: 'ASM',
  });
  const managers = liveManagers;
  const { query: asmSearch, setQuery: setAsmSearch, inHeader } = usePageSearch('Search ASMs by name, phone or district');
  const shownManagers = managers.filter((m) => personMatches(m, asmSearch));

  function getDistrictsForLocation(state: string): string[] {
    return getDistrictsForState(state);
  }

  function getDistrictOptionsForLocation(state: string, district: string): { id: string; name: string }[] {
    const configured = districts
      .filter(d => d.state === state && d.city === district)
      .map(d => ({ id: d.id, name: d.name }));
    if (configured.length > 0) return configured;
    return getDistrictsForState(state).filter(d => d === district).map(d => ({
      id: `${state}|${district}`,
      name: district,
    }));
  }

  function getWardOptionsForLocation(state: string, district: string): { id: string; name: string }[] {
    const cacheKey = `${state}||${district}`;
    const areas = areaCache[cacheKey] || [];
    return areas.map(w => ({
      id: `${state}|${district}|${w}`,
      name: w,
    }));
  }

  function updateLocation(key: number, patch: Partial<LocationRow>) {
    setLocations(prev => prev.map(l => l.key === key ? { ...l, ...patch } : l));
  }

  function addLocation() {
    setLocations(prev => [...prev, { key: locationCounter, state: '', district: '', ward: '', districtId: '' }]);
    setLocationCounter(c => c + 1);
  }

  function removeLocation(key: number) {
    setLocations(prev => prev.length > 1 ? prev.filter(l => l.key !== key) : prev);
  }

  function fetchAreasForLocation(state: string, district: string) {
    const cacheKey = `${state}||${district}`;
    if (areaCache[cacheKey] || !state || !district) return;
    setAreasLoading(prev => ({ ...prev, [cacheKey]: true }));
    const controller = new AbortController();
    fetch(`/api/geo/areas?state=${encodeURIComponent(state)}&city=${encodeURIComponent(district)}`, { signal: controller.signal })
      .then(r => r.ok ? r.json() : [])
      .then((data: string[]) => setAreaCache(prev => ({ ...prev, [cacheKey]: Array.isArray(data) ? data : [] })))
      .catch(() => {})
      .finally(() => setAreasLoading(prev => ({ ...prev, [cacheKey]: false })));
  }

  // Fetch areas when any location's state+district changes
  useEffect(() => {
    locations.forEach(loc => fetchAreasForLocation(loc.state, loc.district));
  }, [locations.map(l => `${l.state}|${l.district}`).join(',')]);

  useEffect(() => {
    fetch('/api/districts')
      .then(r => r.json())
      .then(data => setDistricts(Array.isArray(data) ? data : []))
      .catch(() => setDistricts([]));
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!addPhone) { setActionMsg('Phone number required'); return; }
    const regionIds = regionRowsToIds(regionRows);
    if (regionIds.length === 0 || regionIds.length !== regionRows.length) { setActionMsg('Choose State and Region for every row'); return; }
    setAdding(true); setActionMsg('');
    try {
      const body = {
        phone: `${addPhoneCode} ${addPhone}`,
        displayName: addName || addPhone,
        role: 'ASM',
        regionIds,
        ...(addAltPhone.trim() ? { altPhone: addAltPhone.trim() } : {}),
      };
      const result = await createUserChecked(body);
      // Region already taken: close the form and show the big warning instead.
      if (!result.ok) { setShowAdd(false); setTakeover({ body, conflicts: result.conflicts }); return; }
      finishAdd(result.user.region);
    } catch (e: any) { setActionMsg('Error: ' + (e.message || 'Failed')); }
    finally { setAdding(false); }
  }

  function finishAdd(region: Record<string, unknown> | null | undefined) {
    setActionMsg(['ASM created', regionResultText('ASM', region)].filter(Boolean).join(' \u00B7 '));
    setShowAdd(false); setAddPhone(''); setAddPhoneCode('+91'); setAddName(''); setAddAltPhone('');
    setRegionRows([{ key: Date.now(), state: '', regionId: '' }]);
  }

  async function confirmTakeover() {
    if (!takeover) return;
    setTakeoverBusy(true); setActionMsg('');
    try {
      const result = await createUserChecked(takeover.body, true);
      if (result.ok) { setTakeover(null); finishAdd(result.user.region); }
    } catch (e: any) { setTakeover(null); setShowAdd(true); setActionMsg('Error: ' + (e.message || 'Failed')); }
    finally { setTakeoverBusy(false); }
  }

  async function handleApproval(uid: string, status: string) {
    setActionMsg('');
    try {
      await fetch('/api/users', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, approvalStatus: status }),
      });
      setActionMsg(status === 'APPROVED' ? 'Manager approved' : 'Manager rejected');
    } catch { setActionMsg('Failed to update'); }
  }

  const pending = managers.filter(m => m.approvalStatus === 'PENDING');
  const approved = managers.filter(m => m.approvalStatus === 'APPROVED');
  const districtById = useMemo(() => new Map(districts.map(d => [d.id, d])), [districts]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{live ? 'Live updates on' : 'Auto refresh on'}</p>
        <Button className="w-full sm:w-auto" onClick={() => { setActionMsg(''); setShowAdd(true); }}><UserPlus className="h-4 w-4 mr-2" />Add ASM</Button>
      </div>

      {actionMsg && (
        <div className="flex items-center gap-2 p-3 rounded-md bg-muted text-sm">
          <span>{actionMsg}</span><button onClick={() => setActionMsg('')} className="ml-auto"><X className="h-3 w-3" /></button>
        </div>
      )}

      <RegionTakeoverDialog open={Boolean(takeover)} role="ASM" newName={addName || addPhone} conflicts={takeover?.conflicts ?? []} busy={takeoverBusy} onYes={confirmTakeover} onNo={() => { setTakeover(null); setShowAdd(true); }} />

      <Modal open={showAdd} title="Add ASM (Area Sales Manager)" onClose={() => setShowAdd(false)}>
            <form onSubmit={handleAdd} className="space-y-5">
              {actionMsg && !actionMsg.startsWith('ASM created') && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionMsg}</p>}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="text-sm font-medium block mb-1">Display Name</label>
                  <Input placeholder="John Doe" value={addName}
                    onChange={e => setAddName(e.target.value)} />
                </div>
                <div>
                  <label className="text-sm font-medium block mb-1">Phone Number</label>
                  <PhoneInput
                    value={addPhone}
                    countryCode={addPhoneCode}
                    onChange={(digits, code) => { setAddPhone(digits); setAddPhoneCode(code); }}
                  />
                </div>
              </div>

              <div>
                <label className="text-sm font-medium block mb-1">Alternate mobile <span className="font-normal text-muted-foreground">(optional, for calls only)</span></label>
                <Input type="tel" inputMode="tel" placeholder="98765 43210" value={addAltPhone} onChange={e => setAddAltPhone(e.target.value)} />
              </div>

              <div className="border-t pt-4">
                <RegionPicker rows={regionRows} onChange={setRegionRows} regions={salesRegions} manageHref={`${base}/regions`} />
                <p className="mt-2 text-xs text-muted-foreground">The ASM looks after every district of the chosen regions. The C&amp;F of the region is linked automatically.</p>
              </div>

              <p className="text-xs text-muted-foreground">New ASM will be active immediately when created by an admin.</p>
              <Button className="w-full sm:w-auto" type="submit" disabled={adding || !addPhone || regionRowsToIds(regionRows).length !== regionRows.length}>
                {adding && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {adding ? 'Creating...' : 'Create ASM'}
              </Button>
            </form>
      </Modal>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          <span className="ml-3 text-muted-foreground">Loading...</span>
        </div>
      ) : error ? (
        <Card className="border-destructive"><CardContent className="p-4 text-center">
          <p className="text-destructive">{error}</p>
        </CardContent></Card>
      ) : (
        <>
          {pending.length > 0 && (
            <Card className="border-warning/30">
              <CardHeader><CardTitle className="text-lg flex items-center gap-2">
                <Badge variant="warning">{pending.length}</Badge> Pending Approval
              </CardTitle></CardHeader>
              <CardContent>
                <DataTable data={pending} columns={[
                  { key: 'phone', header: 'Phone' },
                  { key: 'createdAt', header: 'Applied', render: (m) => new Date(m.createdAt).toLocaleDateString() },
                  { key: 'actions', header: 'Actions', render: (m) => (
                    <div className="grid gap-2 sm:flex">
                      <Button className="w-full sm:w-auto" size="sm" onClick={() => handleApproval(m.uid, 'APPROVED')}><Check className="h-3 w-3 mr-1" />Approve</Button>
                      <Button className="w-full sm:w-auto" size="sm" variant="destructive" onClick={() => handleApproval(m.uid, 'REJECTED')}><X className="h-3 w-3 mr-1" />Reject</Button>
                    </div>
                  )},
                ]} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>All ASMs ({asmSearch ? `${shownManagers.length} of ${managers.length}` : managers.length})</CardTitle></CardHeader>
            <CardContent>
              {!inHeader && <SearchBox className="mb-4" value={asmSearch} onChange={setAsmSearch} placeholder="Search ASM name, phone or district" />}
              <DataTable data={shownManagers} columns={[
                { key: 'displayName', header: 'Name', render: (m) => (
                  <Link href={`${base}/store-managers/${m.uid}`} className="text-blue-600 hover:underline font-medium flex items-center gap-1">
                    {m.displayName || m.phone} <ExternalLink className="h-3 w-3" />
                  </Link>
                )},
                { key: 'phone', header: 'Phone', render: (m) => (
                  <div>
                    <div>{m.phone || '-'}</div>
                    {m.altPhone && <a href={`tel:${m.altPhone}`} className="text-xs text-blue-600 hover:underline">Alt: {m.altPhone}</a>}
                  </div>
                )},
                { key: 'districtId', header: 'District', render: (m) => {
                  const district = districtById.get(m.districtId);
                  return district ? `${district.name} (${district.city})` : m.districtId || '—';
                }},
                { key: 'stats', header: 'Last 30 days', render: (m) => {
                  const st = asmStats[m.uid];
                  if (!st) return <span className="text-xs text-muted-foreground">-</span>;
                  return (
                    <div className="flex flex-wrap gap-1 text-xs font-semibold">
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{st.distributors} dist.</span>
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">{st.orders30} orders</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{formatRupees(st.value30)}</span>
                      {st.pending > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">{st.pending} pending</span>}
                    </div>
                  );
                }},
                { key: 'approvalStatus', header: 'Status', render: (m) => {
                  const s = m.approvalStatus;
                  return <Badge variant={s === 'APPROVED' ? 'success' : s === 'REJECTED' ? 'destructive' : 'warning'}>{s || 'N/A'}</Badge>;
                }},
                { key: 'isActive', header: 'Active', render: (m) => m.isActive ? <Badge variant="success">Yes</Badge> : <Badge variant="destructive">No</Badge> },
                { key: 'createdAt', header: 'Joined', render: (m) => new Date(m.createdAt).toLocaleDateString() },
              ]} emptyMessage={asmSearch ? 'No ASM matches this search.' : "No ASMs. Click 'Add ASM' to create one."} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
