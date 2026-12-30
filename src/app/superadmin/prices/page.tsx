'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { wordsMatch } from '@/lib/client/people-search';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/modal';
import { Loader2, MapPin, Search, Store as StoreIcon, Tag } from 'lucide-react';
import { INDIAN_STATES, getDistrictsForState } from '@/lib/indian-districts';
import { distributorMatches } from '@/lib/client/distributor-search';
import { invalidateJson } from '@/lib/client/api-cache';
import { formatCurrency } from '@/lib/utils';
import { normalizePlace, resolvePrice, type PriceRule, type PriceScope } from '@/lib/pricing/price-rules';

type Sku = { id: string; productId: string; sku: string; unit: string; sellingPrice: number; piecesPerBox?: number; isActive?: boolean };
type Product = { id: string; name: string; brand?: string };
type Distributor = { id: string; name: string; code?: string | null; city?: string; state?: string; districtId?: string | null; phone?: string };

const SCOPE_TEXT: Record<PriceScope, string> = { STATE: 'State', DISTRICT: 'District', DISTRIBUTOR: 'Distributor' };

function toPaise(value: string): number | null {
  const clean = value.replace(/[^0-9.]/g, '');
  if (!clean) return null;
  const amount = Number(clean);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : NaN;
}

function toRupeesText(paise: number | undefined): string {
  return paise ? String(paise / 100) : '';
}

// Price Lists: a different per-piece price for a state, a district or one distributor.
// Most specific wins: Distributor > District > State > the normal price.
export default function PriceListsPage() {
  const [skus, setSkus] = useState<Sku[]>([]);
  const [products, setProducts] = useState<Map<string, Product>>(new Map());
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [rules, setRules] = useState<PriceRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [scope, setScope] = useState<PriceScope>('STATE');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [storeId, setStoreId] = useState('');
  // One search bar: while choosing a distributor it finds distributors, after that it finds products.
  const choosingDistributor = scope === 'DISTRIBUTOR' && !storeId;
  const { query: pageQuery, setQuery: setPageQuery, inHeader } = usePageSearch(choosingDistributor ? 'Search distributor by code (733), name, city or phone' : 'Search products by name or SKU');
  const storeSearch = choosingDistributor ? pageQuery : '';
  const setStoreSearch = setPageQuery;
  const productSearch = choosingDistributor ? '' : pageQuery;
  const setProductSearch = setPageQuery;
  useEffect(() => { setPageQuery(''); }, [storeId, scope, setPageQuery]);

  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [skuRes, productRes, priceRes, distRes] = await Promise.all([
        fetch('/api/skus', { cache: 'no-store' }), fetch('/api/products', { cache: 'no-store' }),
        fetch('/api/prices', { cache: 'no-store' }), fetch('/api/distributors', { cache: 'no-store' }),
      ]);
      const [skuData, productData, priceData, distData] = await Promise.all([skuRes.json(), productRes.json(), priceRes.json(), distRes.json()]);
      if (!priceRes.ok) throw new Error(priceData?.message || 'Could not load price lists');
      setSkus((Array.isArray(skuData) ? skuData : skuData?.skus || []).filter((sku: Sku) => sku.isActive !== false));
      const productList: Product[] = Array.isArray(productData) ? productData : productData?.products || [];
      setProducts(new Map(productList.map((product) => [product.id, product])));
      setRules(Array.isArray(priceData?.rules) ? priceData.rules : []);
      setDistributors(Array.isArray(distData) ? distData : distData?.distributors || []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load price lists');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const selectedStore = distributors.find((item) => item.id === storeId) || null;

  // The place being edited, as a key + label + a "store" used to work out the inherited price.
  const target = useMemo(() => {
    if (scope === 'DISTRIBUTOR') {
      if (!selectedStore) return null;
      return { key: selectedStore.id, label: [selectedStore.code, selectedStore.name].filter(Boolean).join(' '), store: { id: selectedStore.id, state: selectedStore.state, districtId: selectedStore.districtId } };
    }
    if (!state || (scope === 'DISTRICT' && !district)) return null;
    const key = scope === 'STATE' ? normalizePlace(state) : `${normalizePlace(state)}|${normalizePlace(district)}`;
    return { key, label: scope === 'STATE' ? state : `${district}, ${state}`, store: { id: '', state, districtId: scope === 'DISTRICT' ? `${state}|${district}` : state } };
  }, [scope, state, district, selectedStore]);

  const ownRules = useMemo(() => new Map(rules.filter((rule) => target && rule.scope === scope && rule.scopeKey === target.key).map((rule) => [rule.skuId, rule])), [rules, scope, target]);
  // Rules from the levels above this one (what applies when this level has no price).
  const higherRules = useMemo(() => {
    const order: PriceScope[] = ['DISTRIBUTOR', 'DISTRICT', 'STATE'];
    const above = order.slice(order.indexOf(scope) + 1);
    return rules.filter((rule) => above.includes(rule.scope));
  }, [rules, scope]);

  useEffect(() => { setEdits({}); setMessage(''); }, [scope, target?.key]);

  const rows = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    return skus
      .map((sku) => {
        const product = products.get(sku.productId);
        const base = Math.round(Number(sku.sellingPrice) || 0);
        const inherited = target ? resolvePrice(sku.id, base, target.store, higherRules) : { pricePaise: base, scope: 'BASE' as const, label: null };
        const own = ownRules.get(sku.id);
        const value = edits[sku.id] ?? toRupeesText(own?.sellingPrice);
        return { sku, name: product?.name || sku.sku, base, inherited, own, value };
      })
      .filter((row) => !query || wordsMatch(query, row.name, row.sku.sku, row.sku.unit))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [skus, products, target, higherRules, ownRules, edits, productSearch]);

  const changes = useMemo(() => {
    const list: Array<{ skuId: string; pricePaise: number | null }> = [];
    let invalid = 0;
    for (const [skuId, text] of Object.entries(edits)) {
      const paise = toPaise(text);
      const own = ownRules.get(skuId)?.sellingPrice ?? null;
      if (Number.isNaN(paise)) { invalid += 1; continue; }
      if (paise === own) continue;
      list.push({ skuId, pricePaise: paise });
    }
    return { list, invalid };
  }, [edits, ownRules]);

  async function save(prices: Array<{ skuId: string; pricePaise: number | null }>) {
    if (!target || prices.length === 0) return;
    setSaving(true); setMessage('');
    try {
      const response = await fetch('/api/prices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, state, district, storeId, prices }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || 'Could not save prices');
      setMessage(`Saved for ${data.label}: ${data.saved} price(s) set, ${data.removed} removed.`);
      setEdits({});
      invalidateJson('/api/marketplace');
      await load();
    } catch (error) {
      setMessage('Error: ' + (error instanceof Error ? error.message : 'Could not save prices'));
    } finally {
      setSaving(false);
    }
  }

  // Existing price lists, grouped by place.
  const lists = useMemo(() => {
    const groups = new Map<string, { scope: PriceScope; key: string; label: string; count: number }>();
    for (const rule of rules) {
      const id = `${rule.scope}:${rule.scopeKey}`;
      const group = groups.get(id) || { scope: rule.scope, key: rule.scopeKey, label: rule.label || rule.scopeKey, count: 0 };
      group.count += 1;
      groups.set(id, group);
    }
    return Array.from(groups.values()).sort((a, b) => a.scope.localeCompare(b.scope) || a.label.localeCompare(b.label));
  }, [rules]);

  function openList(list: { scope: PriceScope; key: string; label: string }) {
    setScope(list.scope);
    if (list.scope === 'DISTRIBUTOR') { setStoreId(list.key); setStoreSearch(''); return; }
    const [stateKey, districtKey] = list.key.split('|');
    const stateName = INDIAN_STATES.find((item) => normalizePlace(item) === stateKey) || list.label.split(', ').pop() || '';
    setState(stateName);
    setDistrict(districtKey ? (getDistrictsForState(stateName).find((item) => normalizePlace(item) === districtKey) || list.label.split(', ')[0] || '') : '');
  }

  const storeOptions = useMemo(() => distributors.filter((item) => distributorMatches(item, storeSearch)).slice(0, 50), [distributors, storeSearch]);

  if (loading) return <div className="flex items-center justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /><span className="ml-3 text-muted-foreground">Loading price lists...</span></div>;
  if (loadError) return <Card className="border-destructive"><CardContent className="space-y-3 p-6 text-center"><p className="font-medium text-destructive">{loadError}</p><Button onClick={() => { setLoading(true); load(); }}>Try again</Button></CardContent></Card>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Price Lists</h1>
        <p className="text-muted-foreground">Set a different price for a state, a district or one distributor. The most specific price wins: Distributor, then District, then State, then the normal price.</p>
      </div>

      {lists.length > 0 && <Card>
        <CardHeader><CardTitle>Existing price lists ({lists.length})</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {lists.map((list) => <button key={`${list.scope}:${list.key}`} type="button" onClick={() => openList(list)} className="flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-sm hover:bg-muted">
            <Badge variant={list.scope === 'STATE' ? 'default' : list.scope === 'DISTRICT' ? 'warning' : 'success'}>{SCOPE_TEXT[list.scope]}</Badge>
            <span className="font-medium">{list.label}</span>
            <span className="text-muted-foreground">{list.count} product{list.count === 1 ? '' : 's'}</span>
          </button>)}
        </CardContent>
      </Card>}

      <Card>
        <CardHeader><CardTitle>1. Choose where this price applies</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(['STATE', 'DISTRICT', 'DISTRIBUTOR'] as PriceScope[]).map((item) => {
              const Icon = item === 'DISTRIBUTOR' ? StoreIcon : MapPin;
              return <button key={item} type="button" onClick={() => setScope(item)} className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold ${scope === item ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}><Icon className="h-4 w-4" />{SCOPE_TEXT[item]}</button>;
            })}
          </div>
          {scope !== 'DISTRIBUTOR' ? <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">State</label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={state} onChange={(event) => { setState(event.target.value); setDistrict(''); }}>
                <option value="">Select state</option>
                {INDIAN_STATES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
            {scope === 'DISTRICT' && <div>
              <label className="mb-1 block text-sm font-medium">District</label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={district} disabled={!state} onChange={(event) => setDistrict(event.target.value)}>
                <option value="">{state ? 'Select district' : 'Select state first'}</option>
                {getDistrictsForState(state).map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>}
          </div> : <div className="space-y-2">
            {inHeader ? <p className="text-xs text-muted-foreground">Type a distributor code, name, city or phone in the search bar at the top, then pick from the list.</p> : <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search distributor by code (MWD-0733 or 733), name, city or phone" value={storeSearch} onChange={(event) => setStoreSearch(event.target.value)} /></div>}
            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={storeId} onChange={(event) => setStoreId(event.target.value)}>
              <option value="">{storeOptions.length ? 'Select distributor' : 'No distributor matches'}</option>
              {selectedStore && !storeOptions.some((item) => item.id === selectedStore.id) && <option value={selectedStore.id}>{[selectedStore.code, selectedStore.name, selectedStore.city].filter(Boolean).join(' \u00B7 ')}</option>}
              {storeOptions.map((item) => <option key={item.id} value={item.id}>{[item.code, item.name, item.city].filter(Boolean).join(' \u00B7 ')}</option>)}
            </select>
          </div>}
        </CardContent>
      </Card>

      {target ? <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="flex items-center gap-2"><Tag className="h-5 w-5" />2. Prices for {target.label}</CardTitle>
          <p className="text-sm text-muted-foreground">Price per piece, before tax. Leave a box empty to use the price shown under &quot;Now&quot;.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {!inHeader && <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search product" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} /></div>}
          <div className="divide-y rounded-xl border">
            {rows.map((row) => {
              const edited = row.sku.id in edits;
              const paise = toPaise(row.value);
              const bad = Number.isNaN(paise);
              const perBox = Math.max(1, Number(row.sku.piecesPerBox) || 1);
              return <div key={row.sku.id} className={`grid gap-3 p-3 sm:grid-cols-[1fr_auto_10rem] sm:items-center ${edited ? 'bg-amber-50' : ''}`}>
                <div className="min-w-0">
                  <p className="truncate font-medium">{row.name}</p>
                  <p className="text-xs text-muted-foreground">{row.sku.sku}{" \u00B7 "}Normal price {formatCurrency(row.base)}</p>
                </div>
                <div className="text-sm sm:text-right">
                  <p className="text-xs text-muted-foreground">Now</p>
                  <p className="font-semibold">{formatCurrency(row.own && !edited ? row.own.sellingPrice : row.inherited.pricePaise)}</p>
                  <p className="text-[11px] text-muted-foreground">{row.own && !edited ? 'This list' : row.inherited.scope === 'BASE' ? 'Normal price' : `${SCOPE_TEXT[row.inherited.scope]}: ${row.inherited.label}`}</p>
                </div>
                <div>
                  <div className="relative"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rs</span>
                    <Input inputMode="decimal" className={`pl-9 ${bad ? 'border-destructive' : ''}`} placeholder={String(row.inherited.pricePaise / 100)} value={row.value} onChange={(event) => setEdits((current) => ({ ...current, [row.sku.id]: event.target.value }))} aria-label={`Price for ${row.name}`} />
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{bad ? 'Enter a number above 0' : paise ? `${formatCurrency(paise * perBox)} per box` : 'Uses "Now" price'}</p>
                </div>
              </div>;
            })}
            {rows.length === 0 && <p className="p-6 text-center text-muted-foreground">No products match your search.</p>}
          </div>
          {message && <p className={`text-sm ${message.startsWith('Error') ? 'text-destructive' : 'text-green-700'}`}>{message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => save(changes.list)} disabled={saving || changes.list.length === 0 || changes.invalid > 0}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save {changes.list.length ? `${changes.list.length} change${changes.list.length === 1 ? '' : 's'}` : 'changes'}
            </Button>
            {Object.keys(edits).length > 0 && <Button variant="outline" onClick={() => setEdits({})} disabled={saving}>Undo changes</Button>}
            {ownRules.size > 0 && <Button variant="outline" className="text-destructive" onClick={() => setConfirmClear(true)} disabled={saving}>Remove all special prices here ({ownRules.size})</Button>}
          </div>
        </CardContent>
      </Card> : <Card><CardContent className="py-10 text-center text-muted-foreground">Choose a {SCOPE_TEXT[scope].toLowerCase()} above to see and set its prices.</CardContent></Card>}

      <ConfirmDialog open={confirmClear} title="Remove all special prices here?" message={`All ${ownRules.size} special price(s) for ${target?.label || 'this place'} will be removed. Orders will use the next price level.`} confirmLabel="Remove prices" danger onClose={() => setConfirmClear(false)} onConfirm={async () => { setConfirmClear(false); await save(Array.from(ownRules.keys()).map((skuId) => ({ skuId, pricePaise: null }))); }} />
    </div>
  );
}
