'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { wordsMatch } from '@/lib/client/people-search';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog, Modal } from '@/components/ui/modal';
import { Edit3, Loader2, MapPinned, Package, Plus, Search, ShieldCheck, Store, Trash2, Truck } from 'lucide-react';
import { INDIAN_STATES, getDistrictsForState } from '@/lib/indian-districts';
import { districtKey, type SalesRegion } from '@/lib/regions/region-types';
import { invalidateJson } from '@/lib/client/api-cache';

type Person = { uid: string; name: string };
type RegionRow = SalesRegion & { asms: Person[]; cfs: Person[]; distributorCount: number; hiddenCount: number };
type Sku = { id: string; productId: string; sku: string; isActive?: boolean };
type Product = { id: string; name: string };

// Regions: State -> Region -> District. One region has one ASM and one C&F;
// products can be switched off per region.
export default function RegionsPage() {
  const [regions, setRegions] = useState<RegionRow[]>([]);
  const [skus, setSkus] = useState<Sku[]>([]);
  const [products, setProducts] = useState<Map<string, Product>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [stateFilter, setStateFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', state: '', districts: [] as string[] });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [productRegion, setProductRegion] = useState<RegionRow | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [productSearch, setProductSearch] = useState('');
  const [deleteRegion, setDeleteRegion] = useState<RegionRow | null>(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [regionRes, skuRes, productRes] = await Promise.all([
        fetch('/api/regions', { cache: 'no-store' }), fetch('/api/skus', { cache: 'no-store' }), fetch('/api/products', { cache: 'no-store' }),
      ]);
      const [regionData, skuData, productData] = await Promise.all([regionRes.json(), skuRes.json(), productRes.json()]);
      if (!regionRes.ok) throw new Error(regionData?.message || 'Could not load regions');
      setRegions(Array.isArray(regionData?.regions) ? regionData.regions : []);
      setSkus((Array.isArray(skuData) ? skuData : []).filter((sku: Sku) => sku.isActive !== false));
      const list: Product[] = Array.isArray(productData) ? productData : productData?.products || [];
      setProducts(new Map(list.map((product) => [product.id, product])));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load regions');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // District -> region that already has it (to stop a district being in two regions).
  const takenBy = useMemo(() => {
    const map = new Map<string, string>();
    for (const region of regions) if (region.id !== editingId) for (const key of region.districtKeys) map.set(key, region.name);
    return map;
  }, [regions, editingId]);

  function openNew() {
    setEditingId(null); setForm({ name: '', state: stateFilter, districts: [] }); setFormError(''); setFormOpen(true);
  }
  function openEdit(region: RegionRow) {
    setEditingId(region.id); setForm({ name: region.name, state: region.state, districts: region.districts }); setFormError(''); setFormOpen(true);
  }

  async function saveRegion(event: React.FormEvent) {
    event.preventDefault();
    if (form.name.trim().length < 2) { setFormError('Enter a region name'); return; }
    if (!form.state) { setFormError('Choose a state'); return; }
    if (form.districts.length === 0) { setFormError('Tick at least one district'); return; }
    setSaving(true); setFormError('');
    try {
      const response = await fetch('/api/regions', {
        method: editingId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingId ? { id: editingId, name: form.name, districts: form.districts } : form),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || 'Could not save region');
      setFormOpen(false);
      setMessage(editingId ? `Region "${form.name}" updated.` : `Region "${form.name}" created.`);
      await load();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save region');
    } finally {
      setSaving(false);
    }
  }

  function openProducts(region: RegionRow) {
    setProductRegion(region); setHidden(new Set(Object.keys(region.hiddenSkus ?? {}))); setProductSearch('');
  }

  async function saveProducts() {
    if (!productRegion) return;
    setSaving(true);
    try {
      const response = await fetch('/api/regions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: productRegion.id, hiddenSkuIds: Array.from(hidden) }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || 'Could not save products');
      invalidateJson('/api/marketplace');
      setMessage(`Products saved for ${productRegion.name}: ${skus.length - hidden.size} on sale, ${hidden.size} hidden.`);
      setProductRegion(null);
      await load();
    } catch (error) {
      setMessage('Error: ' + (error instanceof Error ? error.message : 'Could not save products'));
    } finally {
      setSaving(false);
    }
  }

  async function removeRegion() {
    if (!deleteRegion) return;
    const response = await fetch(`/api/regions?id=${encodeURIComponent(deleteRegion.id)}`, { method: 'DELETE' });
    setMessage(response.ok ? `Region "${deleteRegion.name}" deleted.` : 'Error: could not delete region');
    setDeleteRegion(null);
    await load();
  }

  const productRows = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    return skus
      .map((sku) => ({ sku, name: products.get(sku.productId)?.name || sku.sku }))
      .filter((row) => !query || wordsMatch(query, row.name, row.sku.sku))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [skus, products, productSearch]);

  const { query: regionSearch } = usePageSearch('Search regions by name, district, ASM or C&F');
  const shown = regions.filter((region) => (!stateFilter || region.state === stateFilter)
    && wordsMatch(regionSearch, region.name, region.state, ...region.districts, ...(region.asms ?? []).map((asm) => asm.name), ...(region.cfs ?? []).map((cf) => cf.name)));
  const states = Array.from(new Set(regions.map((region) => region.state))).sort();

  if (loading) return <div className="flex items-center justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /><span className="ml-3 text-muted-foreground">Loading regions...</span></div>;
  if (loadError) return <Card className="border-destructive"><CardContent className="space-y-3 p-6 text-center"><p className="font-medium text-destructive">{loadError}</p><Button onClick={() => { setLoading(true); load(); }}>Try again</Button></CardContent></Card>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Regions</h1>
          <p className="text-muted-foreground">State, then Region, then District. One region has one ASM and one C&amp;F. Choose which products sell in each region.</p>
        </div>
        <Button onClick={openNew} className="w-full sm:w-auto"><Plus className="mr-2 h-4 w-4" />New region</Button>
      </div>

      {message && <p className={`rounded-lg border p-3 text-sm ${message.startsWith('Error') ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-green-200 bg-green-50 text-green-800'}`}>{message}</p>}

      {regions.length > 0 && <div className="flex flex-wrap gap-2">
        {['', ...states].map((state) => <button key={state || 'all'} type="button" onClick={() => setStateFilter(state)} className={`rounded-full px-4 py-2 text-sm font-semibold ring-1 ${stateFilter === state ? 'bg-slate-900 text-white ring-slate-900' : 'bg-background ring-border hover:bg-muted'}`}>
          {state || `All states (${regions.length})`}
        </button>)}
      </div>}

      {shown.length === 0 ? <Card><CardContent className="flex flex-col items-center gap-3 py-14 text-center">
        <MapPinned className="h-12 w-12 text-muted-foreground/50" />
        <p className="text-lg font-semibold">No regions yet</p>
        <p className="max-w-md text-sm text-muted-foreground">Create your first region, for example &quot;Bhopal Region&quot; with the districts Bhopal, Sehore and Raisen. Then add its ASM and C&amp;F.</p>
        <Button onClick={openNew}><Plus className="mr-2 h-4 w-4" />New region</Button>
      </CardContent></Card> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((region) => {
          const onSale = skus.length - Object.keys(region.hiddenSkus ?? {}).filter((id) => skus.some((sku) => sku.id === id)).length;
          return <Card key={region.id} className="overflow-hidden">
            <div className="bg-gradient-to-br from-blue-700 to-indigo-800 p-4 text-white">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">{region.state}</p>
                  <h2 className="truncate text-xl font-extrabold">{region.name}</h2>
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => openEdit(region)} className="rounded-lg bg-white/15 p-2 hover:bg-white/25" aria-label={`Edit ${region.name}`}><Edit3 className="h-4 w-4" /></button>
                  <button type="button" onClick={() => setDeleteRegion(region)} className="rounded-lg bg-white/15 p-2 hover:bg-red-500/70" aria-label={`Delete ${region.name}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {region.districts.map((district) => <span key={district} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium">{district}</span>)}
              </div>
            </div>
            <CardContent className="space-y-3 p-4">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-xl bg-muted/50 p-3">
                  <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />ASM</p>
                  <p className={`mt-1 truncate font-bold ${region.asms.length ? '' : 'text-amber-700'}`}>{region.asms.length ? region.asms.map((person) => person.name).join(', ') : 'Not set'}</p>
                </div>
                <div className="rounded-xl bg-muted/50 p-3">
                  <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"><Truck className="h-3.5 w-3.5" />C&amp;F</p>
                  <p className={`mt-1 truncate font-bold ${region.cfs.length ? '' : 'text-amber-700'}`}>{region.cfs.length ? region.cfs.map((person) => person.name).join(', ') : 'Not set'}</p>
                </div>
                <div className="rounded-xl bg-muted/50 p-3">
                  <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"><Store className="h-3.5 w-3.5" />Distributors</p>
                  <p className="mt-1 text-lg font-extrabold">{region.distributorCount}</p>
                </div>
                <div className="rounded-xl bg-muted/50 p-3">
                  <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"><Package className="h-3.5 w-3.5" />Products on sale</p>
                  <p className="mt-1 text-lg font-extrabold">{onSale}<span className="text-sm font-medium text-muted-foreground"> / {skus.length}</span></p>
                </div>
              </div>
              <Button variant="outline" className="w-full" onClick={() => openProducts(region)}><Package className="mr-2 h-4 w-4" />Choose products for this region</Button>
            </CardContent>
          </Card>;
        })}
      </div>}

      <Modal open={formOpen} title={editingId ? 'Edit region' : 'New region'} onClose={() => !saving && setFormOpen(false)} className="max-w-2xl">
        <form onSubmit={saveRegion} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">State</label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60" value={form.state} disabled={Boolean(editingId)} onChange={(event) => setForm({ ...form, state: event.target.value, districts: [] })}>
                <option value="">Select state</option>
                {INDIAN_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Region name</label>
              <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Bhopal Region" />
            </div>
          </div>
          {form.state && <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium">Districts in this region ({form.districts.length})</p>
            </div>
            <div className="grid max-h-72 grid-cols-2 gap-1 overflow-y-auto rounded-xl border p-2 sm:grid-cols-3">
              {getDistrictsForState(form.state).map((district) => {
                const owner = takenBy.get(districtKey(form.state, district));
                const checked = form.districts.includes(district);
                return <label key={district} className={`flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm ${owner ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer hover:bg-muted'} ${checked ? 'bg-blue-50 font-semibold' : ''}`}>
                  <input type="checkbox" className="h-4 w-4" disabled={Boolean(owner)} checked={checked} onChange={() => setForm({ ...form, districts: checked ? form.districts.filter((item) => item !== district) : [...form.districts, district] })} />
                  <span className="min-w-0"><span className="block truncate">{district}</span>{owner && <span className="block truncate text-[10px]">in {owner}</span>}</span>
                </label>;
              })}
            </div>
          </div>}
          {formError && <p className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{formError}</p>}
          <Button type="submit" disabled={saving} className="w-full sm:w-auto">{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editingId ? 'Save region' : 'Create region'}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(productRegion)} title={`Products in ${productRegion?.name || ''}`} onClose={() => !saving && setProductRegion(null)} className="max-w-2xl">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Switched off products are not shown to this region&apos;s distributors and ASM, and cannot be ordered there.</p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search product" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} /></div>
            <Button type="button" variant="outline" size="sm" onClick={() => setHidden(new Set())}>All on</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setHidden(new Set(skus.map((sku) => sku.id)))}>All off</Button>
          </div>
          <div className="max-h-[50vh] divide-y overflow-y-auto rounded-xl border">
            {productRows.map((row) => {
              const on = !hidden.has(row.sku.id);
              return <label key={row.sku.id} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/40">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{row.name}</span><span className="block text-xs text-muted-foreground">{row.sku.sku}</span></span>
                <Badge variant={on ? 'success' : 'outline'}>{on ? 'On sale' : 'Hidden'}</Badge>
                <input type="checkbox" className="h-5 w-5" checked={on} onChange={() => setHidden((current) => { const next = new Set(current); if (next.has(row.sku.id)) next.delete(row.sku.id); else next.add(row.sku.id); return next; })} aria-label={`${row.name} on sale`} />
              </label>;
            })}
            {productRows.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No products match your search.</p>}
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">{skus.length - hidden.size} on sale, {hidden.size} hidden</p>
            <Button onClick={saveProducts} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save products</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog open={Boolean(deleteRegion)} title={`Delete ${deleteRegion?.name || 'region'}?`} message="The region is removed. ASMs, C&Fs and distributors keep their districts, and every product goes back on sale there." confirmLabel="Delete region" danger onClose={() => setDeleteRegion(null)} onConfirm={removeRegion} />
    </div>
  );
}
