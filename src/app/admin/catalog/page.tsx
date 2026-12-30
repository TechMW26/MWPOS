'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { wordsMatch } from '@/lib/client/people-search';
import { useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/modal';
import { Plus, Search, Package, Loader2, ExternalLink, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { formatCurrency } from '@/lib/utils';
import { useRealtimeList } from '@/lib/hooks/use-realtime-list';
import { invalidateJson } from '@/lib/client/api-cache';

export default function AdminCatalogPage() {
  const [selectedStore, setSelectedStore] = useState('');
  const { query: search, setQuery: setSearch, inHeader } = usePageSearch('Search products by name, brand or SKU');
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
  const [assignMsg, setAssignMsg] = useState('');
  const [deleteProductId, setDeleteProductId] = useState<string | null>(null);
  const productsLive = useRealtimeList({ path: 'products', fallbackUrl: '/api/products' });
  const skusLive = useRealtimeList({ path: 'productSkus', fallbackUrl: '/api/skus' });
  const storesLive = useRealtimeList({ path: 'stores', fallbackUrl: '/api/stores?type=CUSTOMER', orderChild: 'type', equalValue: 'CUSTOMER' });
  const products = productsLive.data;
  const skus = skusLive.data;
  const stores = storesLive.data;
  const loading = productsLive.loading || skusLive.loading || storesLive.loading;
  const error = productsLive.error || skusLive.error || storesLive.error;
  const live = productsLive.live && skusLive.live && storesLive.live;

  // Name, brand, category or any of its SKU codes; every word must match.
  const filtered = products.filter((p: any) =>
    wordsMatch(search, p.name, p.brand, p.category, p.description, ...getSkusForProduct(p.id).map((sku: any) => `${sku.sku ?? ''} ${sku.unit ?? ''} ${sku.barcode ?? ''}`))
  );

  function getSkusForProduct(productId: string) {
    return skus.filter((s: any) => s.productId === productId);
  }

  async function handleDelete() {
    if (!deleteProductId) return;
    await fetch('/api/products?id=' + deleteProductId, { method: 'DELETE' });
    invalidateJson('/api/products');
    invalidateJson('/api/marketplace');
    invalidateJson('/api/dashboard');
  }

  async function handleAssign(productId: string) {
    if (!selectedStore) { setAssignMsg('Select a store first'); return; }
    setAssignMsg('');
    try {
      await fetch('/api/catalog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId, storeId: selectedStore }) });
      setAssignMsg('Product assigned to store');
    } catch { setAssignMsg('Failed to assign'); }
  }

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      <span className="ml-3 text-muted-foreground">Loading catalog...</span>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{live ? 'Live catalog updates on' : 'Auto refresh on'}</p>
        <div className="flex gap-2">
          <Link href="/admin/catalog/new" className="w-full sm:w-auto">
            <Button className="w-full sm:w-auto"><Plus className="h-4 w-4 mr-2" />New Product</Button>
          </Link>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        {!inHeader && <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search products..." value={search} onChange={e => setSearch(e.target.value)} className="pl-10" />
        </div>}
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium whitespace-nowrap">Assign to:</label>
          <select className="flex h-10 rounded-md border px-3 py-2 text-sm w-48" value={selectedStore} onChange={e => setSelectedStore(e.target.value)}>
            <option value="">Select store...</option>
            {stores.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      {assignMsg && <div className="p-2 rounded bg-muted text-sm">{assignMsg}</div>}

      {error ? (
        <Card className="border-destructive"><CardContent className="p-4 text-center"><p className="text-destructive">{error}</p></CardContent></Card>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="p-4 text-center"><Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" /><p className="text-lg font-medium text-muted-foreground">No products found</p>{!search && <Link href="/admin/catalog/new" className="block sm:inline-block"><Button className="mt-4 w-full sm:w-auto"><Plus className="h-4 w-4 mr-2" />New Product</Button></Link>}</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((product: any) => {
            const productSkus = getSkusForProduct(product.id);
            const isExpanded = expandedProduct === product.id;
            return (
              <Card key={product.id} className="hover:shadow-sm transition-shadow">
                <CardHeader className="pb-2 cursor-pointer" onClick={() => setExpandedProduct(isExpanded ? null : product.id)}>
                  <div className="flex items-start justify-between gap-3">
                    {product.imageUrl ? (
                      <img src={product.imageUrl} alt={product.name} className="h-14 w-14 rounded-md border object-cover" />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted text-xs text-muted-foreground">IMG</div>
                    )}
                    <div className="flex-1">
                      <CardTitle className="text-lg flex items-center gap-2">{product.name}<Badge variant={product.isActive ? 'success' : 'destructive'} className="text-xs">{product.isActive ? 'Active' : 'Inactive'}</Badge></CardTitle>
                      <p className="text-sm text-muted-foreground">{product.brand} · {product.categoryId}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{productSkus.length}</span> SKU{productSkus.length !== 1 ? 's' : ''}</div>
                      {selectedStore && <Button size="sm" variant="outline" onClick={e => { e.stopPropagation(); handleAssign(product.id); }}>Assign to Store</Button>}
                      <Link href={`/admin/catalog/new?edit=${product.id}`} onClick={e => e.stopPropagation()}><Button variant="outline" size="sm"><ExternalLink className="h-3 w-3 mr-1" />Edit</Button></Link>
                      <Button variant="outline" size="sm" className="text-destructive" onClick={e => { e.stopPropagation(); setDeleteProductId(product.id); }}><Trash2 className="h-3 w-3" /></Button>
                    </div>
                  </div>
                </CardHeader>
                {isExpanded && (
                  <CardContent className="border-t pt-4">
                    {product.description && <p className="text-sm text-muted-foreground mb-4">{product.description}</p>}
                    {productSkus.length === 0 ? <p className="text-sm text-muted-foreground">No SKUs defined.</p> : (
                      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground uppercase"><th className="py-2 px-3">SKU</th><th className="py-2 px-3">Unit</th><th className="py-2 px-3">Pack</th><th className="py-2 px-3">Cost</th><th className="py-2 px-3">Sell Price</th><th className="py-2 px-3">MRP</th><th className="py-2 px-3">Tax</th></tr></thead><tbody>{productSkus.map((sku: any) => (<tr key={sku.id} className="border-b last:border-0 hover:bg-muted/30"><td className="py-2 px-3 font-mono font-medium">{sku.sku}</td><td className="py-2 px-3">{sku.unit}</td><td className="py-2 px-3 whitespace-nowrap">{Math.max(1, Number(sku.piecesPerBox) || 1)} pcs / box</td><td className="py-2 px-3">{formatCurrency(sku.costPrice)}</td><td className="py-2 px-3 font-medium">{formatCurrency(sku.sellingPrice)}</td><td className="py-2 px-3 text-muted-foreground">{formatCurrency(sku.mrp)}</td><td className="py-2 px-3">{sku.taxType} {sku.taxRate}%</td></tr>))}</tbody></table></div>
                    )}
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <ConfirmDialog open={Boolean(deleteProductId)} title="Delete product?" message="This permanently deletes the product and all of its SKUs." confirmLabel="Delete product" danger onClose={() => setDeleteProductId(null)} onConfirm={handleDelete} />
    </div>
  );
}
