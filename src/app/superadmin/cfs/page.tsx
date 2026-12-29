'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { StatCard } from '@/components/ui/stat-card';
import { CheckSquare, Edit3, Loader2, Square, Users } from 'lucide-react';
import { SearchBox } from '@/components/ui/search-box';
import { personMatches } from '@/lib/client/people-search';
import { PhoneInput } from '@/components/ui/phone-input';
import Link from 'next/link';
import { usePortal } from '@/lib/client/use-portal';
import { fetchWithTimeout, jsonOrError } from '@/lib/client/fetch-timeout';

interface UserRow extends Record<string, unknown> {
  uid: string;
  phone: string | null;
  altPhone?: string | null;
  displayName: string;
  role: string;
  approvalStatus: string | null;
  isActive: boolean;
  districtId: string | null;
  cfId: string | null;
  createdAt: string;
}

type CfStat = { asms: number; distributors: number; orders30: number; value30: number; pending: number; waiting: number; lastOrderAt: string | null };
const formatRupees = (paise: number) => `\u20B9${Math.round(paise / 100).toLocaleString('en-IN')}`;

const emptyEdit = { phone: '', phoneCode: '+91', displayName: '', approvalStatus: '', districtId: '', avatarUrl: '', isActive: true };

export default function CfsPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCfId, setSelectedCfId] = useState('');
  const [selectedAsmIds, setSelectedAsmIds] = useState<string[]>([]);
  const [editingCf, setEditingCf] = useState<UserRow | null>(null);
  const [editForm, setEditForm] = useState(emptyEdit);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const { base } = usePortal();
  const [cfStats, setCfStats] = useState<Record<string, CfStat>>({});
  useEffect(() => { fetch('/api/admin/team-stats', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((d) => setCfStats(d?.cfStats ?? {})).catch(() => {}); }, []);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/users');
      const data = await res.json();
      const list = Array.isArray(data) ? data : [];
      setUsers(list);
      const firstCf = list.find((u: UserRow) => u.role === 'C_AND_F')?.uid || '';
      setSelectedCfId(current => current || firstCf);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const cfs = useMemo(() => users.filter(u => u.role === 'C_AND_F'), [users]);
  const asms = useMemo(() => users.filter(u => u.role === 'ASM'), [users]);
  const selectedCf = cfs.find(cf => cf.uid === selectedCfId) || null;
  const assignedAsms = asms.filter(asm => asm.cfId === selectedCfId);
  const unassignedAsms = asms.filter(asm => !asm.cfId);
  const [cfSearch, setCfSearch] = useState('');
  const [assignSearch, setAssignSearch] = useState('');
  const shownCfs = cfs.filter((cf) => personMatches(cf, cfSearch));

  function toggleAsm(uid: string) {
    setSelectedAsmIds(ids => ids.includes(uid) ? ids.filter(id => id !== uid) : [...ids, uid]);
  }

  function selectVisible(ids: string[]) {
    setSelectedAsmIds(current => {
      const next = new Set(current);
      ids.forEach(id => next.add(id));
      return Array.from(next);
    });
  }

  async function patchUser(uid: string, updates: Record<string, unknown>) {
    const res = await fetchWithTimeout('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, ...updates }),
    });
    await jsonOrError(res, 'Failed to update user');
  }

  async function assignSelected() {
    if (!selectedCfId || selectedAsmIds.length === 0) return;
    setSaving(true); setMessage('');
    try {
      await Promise.all(selectedAsmIds.map(uid => patchUser(uid, { cfId: selectedCfId })));
      setMessage(`Assigned ${selectedAsmIds.length} ASM(s) to ${selectedCf?.displayName || 'C&F'}`);
      setSelectedAsmIds([]);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Assignment failed');
    } finally {
      setSaving(false);
    }
  }

  async function unassignSelected() {
    if (selectedAsmIds.length === 0) return;
    setSaving(true); setMessage('');
    try {
      await Promise.all(selectedAsmIds.map(uid => patchUser(uid, { cfId: null })));
      setMessage(`Unassigned ${selectedAsmIds.length} ASM(s)`);
      setSelectedAsmIds([]);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unassignment failed');
    } finally {
      setSaving(false);
    }
  }

  function openEdit(cf: UserRow) {
    setEditingCf(cf);
    setEditForm({
      phone: String(cf.phone || '').replace(/^\+91\s*/, ''),
      phoneCode: '+91',
      displayName: cf.displayName || '',
      approvalStatus: cf.approvalStatus || '',
      districtId: cf.districtId || '',
      avatarUrl: '',
      isActive: cf.isActive,
    });
  }

  async function saveCf() {
    if (!editingCf) return;
    setSaving(true); setMessage('');
    try {
      await patchUser(editingCf.uid, {
        phone: `${editForm.phoneCode} ${editForm.phone}` || null,
        displayName: editForm.displayName,
        role: 'C_AND_F',
        approvalStatus: editForm.approvalStatus || undefined,
        districtId: editForm.districtId || null,
        avatarUrl: editForm.avatarUrl || null,
        isActive: editForm.isActive,
      });
      setEditingCf(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="flex items-center gap-2 p-6 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading C&amp;F users...</div>;
  }

  return (
    <div className="space-y-6">
      <p className="text-muted-foreground">Edit C&amp;F users and bulk assign ASMs.</p>

      {message && <div className="rounded-md border bg-muted p-3 text-sm">{message}</div>}

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard title="C&F Users" value={cfs.length} icon={<Users className="h-4 w-4" />} />
        <StatCard title="Assigned ASMs" value={asms.filter(a => a.cfId).length} icon={<CheckSquare className="h-4 w-4" />} />
        <StatCard title="Unassigned ASMs" value={unassignedAsms.length} icon={<Square className="h-4 w-4" />} />
      </div>

      <Card>
        <CardHeader><CardTitle>All C&amp;F Users ({cfSearch ? `${shownCfs.length} of ${cfs.length}` : cfs.length})</CardTitle></CardHeader>
        <CardContent>
          <SearchBox className="mb-4" value={cfSearch} onChange={setCfSearch} placeholder="Search C&F name, phone or district" />
          <DataTable data={shownCfs} columns={[
            { key: 'displayName', header: 'Name', render: u => <Link href={`${base}/cfs/${u.uid}`} className="font-semibold text-blue-600 hover:underline">{u.displayName || u.phone}</Link> },
            { key: 'phone', header: 'Phone', render: u => (
              <div>
                <div>{u.phone || '-'}</div>
                {u.altPhone && <a href={`tel:${u.altPhone}`} className="text-xs text-blue-600 hover:underline">Alt: {u.altPhone}</a>}
              </div>
            ) },
            { key: 'assigned', header: 'ASMs', render: u => asms.filter(a => a.cfId === u.uid).length },
            { key: 'stats', header: 'Last 30 days', render: u => {
              const st = cfStats[u.uid];
              if (!st) return <span className="text-xs text-muted-foreground">-</span>;
              return (
                <div className="flex flex-wrap gap-1 text-xs font-semibold">
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{st.distributors} dist.</span>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">{st.orders30} orders</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{formatRupees(st.value30)}</span>
                  {st.waiting > 0 && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-violet-700">{st.waiting} waiting</span>}
                </div>
              );
            } },
            { key: 'isActive', header: 'Active', render: u => <Badge variant={u.isActive ? 'success' : 'destructive'}>{u.isActive ? 'Yes' : 'No'}</Badge> },
            { key: 'actions', header: 'Actions', render: u => (
              <div className="flex gap-2">
                <Link href={`${base}/cfs/${u.uid}`} className="inline-flex h-8 items-center rounded-md bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-700">Orders &amp; payments</Link>
                <Button size="sm" variant="outline" onClick={() => openEdit(u)}><Edit3 className="h-3 w-3 mr-1" />Edit</Button>
              </div>
            ) },
          ]} emptyMessage={cfSearch ? 'No C&F matches this search.' : 'No C&F users found. Create one from Users first.'} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Bulk Assign ASMs</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[1fr_auto_auto] md:items-end">
            <div>
              <label className="mb-1 block text-sm font-medium">Assign to C&amp;F</label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={selectedCfId} onChange={e => setSelectedCfId(e.target.value)}>
                <option value="">Select C&amp;F</option>
                {cfs.map(cf => <option key={cf.uid} value={cf.uid}>{cf.displayName || cf.phone}</option>)}
              </select>
            </div>
            <Button type="button" variant="outline" onClick={() => selectVisible(unassignedAsms.map(a => a.uid))}>Select all</Button>
            <Button type="button" onClick={assignSelected} disabled={!selectedCfId || selectedAsmIds.length === 0 || saving}>Assign selected</Button>
          </div>

          <SearchBox className="mb-3" value={assignSearch} onChange={setAssignSearch} placeholder="Search ASM to assign" />
          <DataTable data={unassignedAsms.filter((asm) => personMatches(asm, assignSearch))} columns={[
            { key: 'select', header: '', render: asm => <input type="checkbox" checked={selectedAsmIds.includes(asm.uid)} onChange={() => toggleAsm(asm.uid)} className="h-4 w-4" /> },
            { key: 'displayName', header: 'ASM' },
            { key: 'phone', header: 'Phone', render: asm => asm.phone || '-' },
            { key: 'districtId', header: 'District', render: asm => asm.districtId || '-' },
            { key: 'status', header: 'Status', render: asm => <Badge variant={asm.isActive ? 'success' : 'destructive'}>{asm.isActive ? 'Active' : 'Inactive'}</Badge> },
          ]} emptyMessage={assignSearch ? 'No ASM matches this search.' : 'No unassigned ASMs found.'} />
        </CardContent>
      </Card>

      {selectedCf && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>ASMs under {selectedCf.displayName || selectedCf.phone}</CardTitle>
            <Button type="button" variant="destructive" size="sm" onClick={unassignSelected} disabled={selectedAsmIds.length === 0 || saving}>
              Unassign selected
            </Button>
          </CardHeader>
          <CardContent>
            <DataTable data={assignedAsms} columns={[
              { key: 'select', header: '', render: asm => <input type="checkbox" checked={selectedAsmIds.includes(asm.uid)} onChange={() => toggleAsm(asm.uid)} className="h-4 w-4" /> },
              { key: 'displayName', header: 'ASM' },
              { key: 'phone', header: 'Phone', render: asm => asm.phone || '-' },
              { key: 'districtId', header: 'District', render: asm => asm.districtId || '-' },
              { key: 'isActive', header: 'Active', render: asm => <Badge variant={asm.isActive ? 'success' : 'destructive'}>{asm.isActive ? 'Yes' : 'No'}</Badge> },
            ]} emptyMessage="No ASMs assigned to this C&F." />
          </CardContent>
        </Card>
      )}

      <Modal open={!!editingCf} title="Edit C&F User" onClose={() => setEditingCf(null)} className="max-w-3xl">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div><label className="text-sm font-medium block mb-1">Display Name</label><Input value={editForm.displayName} onChange={e => setEditForm({ ...editForm, displayName: e.target.value })} /></div>
            <div><label className="text-sm font-medium block mb-1">Phone</label>
              <PhoneInput
                value={editForm.phone}
                countryCode={editForm.phoneCode}
                onChange={(digits, code) => setEditForm({ ...editForm, phone: digits, phoneCode: code })}
              /></div>
            <div><label className="text-sm font-medium block mb-1">Approval Status</label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={editForm.approvalStatus} onChange={e => setEditForm({ ...editForm, approvalStatus: e.target.value })}><option value="">Not required</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></div>
            <div><label className="text-sm font-medium block mb-1">District ID</label><Input value={editForm.districtId} onChange={e => setEditForm({ ...editForm, districtId: e.target.value })} /></div>
            <div><label className="text-sm font-medium block mb-1">Avatar URL</label><Input value={editForm.avatarUrl} onChange={e => setEditForm({ ...editForm, avatarUrl: e.target.value })} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={editForm.isActive} onChange={e => setEditForm({ ...editForm, isActive: e.target.checked })} className="h-4 w-4" />Active</label>
          <Button onClick={saveCf} disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
        </div>
      </Modal>
    </div>
  );
}
