'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronRight, Loader2, PackageCheck, Send, Truck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { invalidateJson } from '@/lib/client/api-cache';
import { formatCurrency } from '@/lib/utils';

type FlowAction = 'FORWARD' | 'REJECT' | 'APPROVE' | 'PACK' | 'SHIP' | 'DELIVER';
type FlowInfo = { actions: FlowAction[]; admins: Array<{ uid: string; name: string }>; forwardedToAdminName: string | null };

const BUTTON: Record<Exclude<FlowAction, 'FORWARD' | 'REJECT'>, { label: string; hint: string; icon: typeof CheckCircle2 }> = {
  APPROVE: { label: 'Approve order', hint: 'Approve this order for packing.', icon: CheckCircle2 },
  PACK: { label: 'Mark as packed', hint: 'The goods are packed and ready to ship.', icon: PackageCheck },
  SHIP: { label: 'Mark as shipped', hint: 'The goods have left for the distributor.', icon: Truck },
  DELIVER: { label: 'Goods received - confirm delivery', hint: 'Confirm once the distributor has received the goods.', icon: CheckCircle2 },
};

async function post(body: Record<string, unknown>) {
  const response = await fetch('/api/orders/flow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.message || 'Could not update the order');
  invalidateJson('/api/orders');
  invalidateJson('/api/dashboard');
  return data;
}

// The one next step the logged-in person can take on this order (C&F forward, Admin approve/pack/ship, ASM deliver).
export function OrderFlowActions({ orderId, status, onDone }: { orderId: string; status: string; onDone: () => void }) {
  const [info, setInfo] = useState<FlowInfo | null>(null);
  const [adminId, setAdminId] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirmReject, setConfirmReject] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/orders/flow?orderId=${encodeURIComponent(orderId)}`, { cache: 'no-store' });
    const data = await response.json().catch(() => null);
    if (response.ok && data) setInfo(data);
  }, [orderId]);

  useEffect(() => { load().catch(() => {}); }, [load, status]);

  async function run(action: FlowAction) {
    if (action === 'FORWARD' && !adminId) { setError('Choose the Admin to forward to'); return; }
    setBusy(action); setError('');
    try {
      await post({ orderId, action, adminId: action === 'FORWARD' ? adminId : undefined, notes: notes.trim() || undefined });
      setNotes(''); setConfirmReject(false);
      onDone();
      await load();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : 'Could not update the order');
    } finally {
      setBusy('');
    }
  }

  if (!info) return null;
  const { actions } = info;
  if (actions.length === 0) {
    return info.forwardedToAdminName ? <p className="rounded-xl border bg-white px-4 py-3 text-sm text-muted-foreground">Forwarded to <span className="font-semibold text-foreground">{info.forwardedToAdminName}</span></p> : null;
  }

  return <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/60 p-4 shadow-sm">
    <p className="text-sm font-semibold uppercase tracking-wide text-blue-800">Your next step</p>

    {actions.includes('FORWARD') && <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-700">Forward this order to an Admin at the company. The distributor and ASM will see it as being packed.</p>
      <select aria-label="Forward to Admin" value={adminId} onChange={(event) => setAdminId(event.target.value)} className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base">
        <option value="">Choose Admin...</option>
        {info.admins.map((admin) => <option key={admin.uid} value={admin.uid}>{admin.name}</option>)}
      </select>
      {info.admins.length === 0 && <p className="text-sm text-red-700">No active Admin found. Ask the Superadmin to add one.</p>}
    </div>}

    <Input className="mt-3 bg-white" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Note (optional)" aria-label="Note" />

    <div className="mt-3 flex flex-wrap gap-3">
      {actions.includes('FORWARD') && <Button onClick={() => run('FORWARD')} disabled={Boolean(busy)} className="h-12 flex-1 text-base">
        {busy === 'FORWARD' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Forward to Admin
      </Button>}
      {(['APPROVE', 'PACK', 'SHIP', 'DELIVER'] as const).filter((action) => actions.includes(action)).map((action) => {
        const meta = BUTTON[action];
        return <Button key={action} onClick={() => run(action)} disabled={Boolean(busy)} className="h-12 flex-1 text-base" title={meta.hint}>
          {busy === action ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <meta.icon className="mr-2 h-4 w-4" />}{meta.label}
        </Button>;
      })}
      {actions.includes('REJECT') && (confirmReject
        ? <Button variant="destructive" onClick={() => run('REJECT')} disabled={Boolean(busy)} className="h-12">{busy === 'REJECT' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Yes, reject</Button>
        : <Button variant="outline" onClick={() => setConfirmReject(true)} disabled={Boolean(busy)} className="h-12 text-red-700"><XCircle className="mr-2 h-4 w-4" />Reject</Button>)}
    </div>
    {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
  </div>;
}

type ForwardedOrder = { id: string; status: string; totalPaise: number; updatedAt: string; actions: FlowAction[] };
const NEXT_LABEL: Partial<Record<FlowAction, string>> = { APPROVE: 'Approve', PACK: 'Mark packed', SHIP: 'Mark shipped' };

// Admin home for the company flow: orders forwarded to this admin that still need a step.
export function AdminForwardedOrders() {
  const [orders, setOrders] = useState<ForwardedOrder[] | null>(null);
  useEffect(() => {
    fetch('/api/orders/flow?mine=1', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])).then(setOrders).catch(() => setOrders([]));
  }, []);
  if (!orders || orders.length === 0) return null;
  return <section className="rounded-2xl border-2 border-blue-200 bg-blue-50/60 p-4">
    <h2 className="text-lg font-bold">Forwarded to you ({orders.length})</h2>
    <p className="text-sm text-muted-foreground">Orders from C&F waiting for your next step</p>
    <div className="mt-3 space-y-2">
      {orders.map((order) => {
        const next = order.actions.map((action) => NEXT_LABEL[action]).find(Boolean) || 'Open';
        return <Link key={order.id} href={`/admin/orders/${order.id}`} className="flex items-center gap-3 rounded-xl border bg-white p-3 shadow-sm">
          <span className="min-w-0 flex-1"><span className="block font-semibold">Order #{order.id.slice(0, 8).toUpperCase()}</span><span className="block text-sm text-muted-foreground">{formatCurrency(order.totalPaise)}</span></span>
          <span className="shrink-0 rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-bold text-white">{next}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>;
      })}
    </div>
  </section>;
}