'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronRight, Loader2, PackageCheck, PauseCircle, PlayCircle, Send, Truck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { invalidateJson } from '@/lib/client/api-cache';
import { formatCurrency } from '@/lib/utils';
import { PAUSE_REASONS, type PauseInfo } from '@/lib/orders/pause-reasons';

type FlowAction = 'FORWARD' | 'REJECT' | 'APPROVE' | 'PACK' | 'SHIP' | 'DELIVER' | 'PAUSE' | 'RESUME';
type FlowInfo = { actions: FlowAction[]; admins: Array<{ uid: string; name: string }>; forwardedToAdminName: string | null; pause?: PauseInfo | null };

// Amber strip shown to everyone who opens a paused order.
export function PausedBanner({ pause }: { pause: PauseInfo }) {
  return <div className="flex items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
    <PauseCircle className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
    <div className="min-w-0">
      <p className="font-bold text-amber-900">Order paused by C&amp;F</p>
      <p className="mt-0.5 text-sm font-semibold text-amber-800">Reason: {pause.reason}</p>
      <p className="mt-1 text-xs text-amber-700">{pause.byName ? `${pause.byName} \u00B7 ` : ''}{new Date(pause.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
    </div>
  </div>;
}

const BUTTON: Record<Exclude<FlowAction, 'FORWARD' | 'REJECT' | 'PAUSE' | 'RESUME'>, { label: string; hint: string; icon: typeof CheckCircle2 }> = {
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
  const [pauseOpen, setPauseOpen] = useState(false);
  const [pauseReason, setPauseReason] = useState('');

  const load = useCallback(async () => {
    const response = await fetch(`/api/orders/flow?orderId=${encodeURIComponent(orderId)}`, { cache: 'no-store' });
    const data = await response.json().catch(() => null);
    if (response.ok && data) setInfo(data);
  }, [orderId]);

  useEffect(() => { load().catch(() => {}); }, [load, status]);

  async function run(action: FlowAction) {
    if (action === 'FORWARD' && !adminId) { setError('Choose the Admin to forward to'); return; }
    if (action === 'PAUSE' && !pauseReason) { setError('Choose a reason to pause this order'); return; }
    setBusy(action); setError('');
    try {
      await post({ orderId, action, adminId: action === 'FORWARD' ? adminId : undefined, reason: action === 'PAUSE' ? pauseReason : undefined, notes: notes.trim() || undefined });
      setNotes(''); setConfirmReject(false); setPauseOpen(false); setPauseReason('');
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
    if (info.pause) return <PausedBanner pause={info.pause} />;
    return info.forwardedToAdminName ? <p className="rounded-xl border bg-white px-4 py-3 text-sm text-muted-foreground">Forwarded to <span className="font-semibold text-foreground">{info.forwardedToAdminName}</span></p> : null;
  }

  return <div className="space-y-3">
    {info.pause && <PausedBanner pause={info.pause} />}
    <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/60 p-4 shadow-sm">
    <p className="text-sm font-semibold uppercase tracking-wide text-blue-800">Your next step</p>

    {actions.includes('RESUME') && <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-700">This order is paused. Resume it when the issue is solved, then forward it to an Admin.</p>
      <Button onClick={() => run('RESUME')} disabled={Boolean(busy)} className="h-12 w-full bg-emerald-700 text-base hover:bg-emerald-800">
        {busy === 'RESUME' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlayCircle className="mr-2 h-4 w-4" />}Resume order
      </Button>
    </div>}

    {actions.includes('FORWARD') && <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-700">Forward this order to an Admin at the company. The distributor and ASM will see it as being packed.</p>
      <select aria-label="Forward to Admin" value={adminId} onChange={(event) => setAdminId(event.target.value)} className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base">
        <option value="">Choose Admin...</option>
        {info.admins.map((admin) => <option key={admin.uid} value={admin.uid}>{admin.name}</option>)}
      </select>
      {info.admins.length === 0 && <p className="text-sm text-red-700">No active Admin found. Ask the Superadmin to add one.</p>}
    </div>}

    {!actions.includes('RESUME') && <Input className="mt-3 bg-white" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Note (optional)" aria-label="Note" />}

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
      {actions.includes('PAUSE') && !pauseOpen && <Button variant="outline" onClick={() => { setPauseOpen(true); setError(''); }} disabled={Boolean(busy)} className="h-12 border-amber-300 text-amber-800"><PauseCircle className="mr-2 h-4 w-4" />Pause</Button>}
    </div>

    {actions.includes('PAUSE') && pauseOpen && <div className="mt-3 space-y-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
      <p className="text-sm font-bold text-amber-900">Why are you pausing this order?</p>
      <select aria-label="Pause reason" value={pauseReason} onChange={(event) => { setPauseReason(event.target.value); setError(''); }} className="h-12 w-full rounded-xl border border-amber-300 bg-white px-3 text-base">
        <option value="">Choose a reason...</option>
        {PAUSE_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
      </select>
      <p className="text-xs text-amber-800">The distributor, ASM and Admins will see this reason.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => { setPauseOpen(false); setPauseReason(''); }} disabled={Boolean(busy)} className="h-11 bg-white">Cancel</Button>
        <Button onClick={() => run('PAUSE')} disabled={!pauseReason || Boolean(busy)} className="h-11 bg-amber-600 hover:bg-amber-700">
          {busy === 'PAUSE' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PauseCircle className="mr-2 h-4 w-4" />}Pause order
        </Button>
      </div>
    </div>}
    {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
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