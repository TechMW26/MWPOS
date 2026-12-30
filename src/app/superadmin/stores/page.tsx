'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { useState, useEffect, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/modal';
import { Plus, Check, X, Trash2, Edit3, Search } from 'lucide-react';
import { distributorMatches } from '@/lib/client/distributor-search';
import Link from 'next/link';
import { usePortal } from '@/lib/client/use-portal';
import { OnboardingChecklist } from '@/components/onboarding-checklist';
import { EMPTY_ONBOARDING, onboardingProblem, onboardingSummary, type DistributorOnboarding } from '@/lib/distributor-onboarding';
import { PhoneInput } from '@/components/ui/phone-input';
import { INDIAN_STATES, getDistrictsForState } from '@/lib/indian-districts';
import { invalidateJson } from '@/lib/client/api-cache';
import { PendingDistributorsPanel } from '@/components/pending-distributors-panel';
import { APPROVAL_TONE_CLASS, approvalBadge, creatorText } from '@/lib/distributor-approval';

export default function DistributorsPage() {
  const { isAdmin } = usePortal();
  const [distributors, setDistributors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [deleteDistributorId, setDeleteDistributorId] = useState<string | null>(null);
  const [form, setForm] = useState({ name:'', state:'', district:'', city:'', ward:'', address:'', pincode:'', phone:'', phoneCode:'+91', gstin:'', ownerName:'', ownerPhone:'', ownerPhoneCode:'+91', altPhone:'' });
  const [onboarding, setOnboarding] = useState<DistributorOnboarding>(EMPTY_ONBOARDING);
  const [editError, setEditError] = useState('');
  const [wardOptions, setWardOptions] = useState<string[]>([]);
  const [wardsLoading, setWardsLoading] = useState(false);
  const [asms, setAsms] = useState<Array<{ uid: string; displayName?: string; phone?: string }>>([]);
  const asmName = (uid?: string | null) => { const asm = asms.find((item) => item.uid === uid); return asm ? asm.displayName || asm.phone || 'ASM' : ''; };
  const [cfs, setCfs] = useState<Array<{ uid: string; displayName?: string; phone?: string }>>([]);
  const cfName = (uid?: string | null) => { const cf = cfs.find((item) => item.uid === uid); return cf ? cf.displayName || cf.phone || 'C&F' : ''; };
  useEffect(() => { fetch('/api/users?role=C_AND_F', { cache: 'no-store' }).then((r) => r.ok ? r.json() : []).then((list) => setCfs(Array.isArray(list) ? list.filter((u: { role?: string }) => u.role === 'C_AND_F') : [])).catch(() => {}); }, []);
  const { query: search, setQuery: setSearch, inHeader } = usePageSearch('Search distributors by code (733), name, city, phone or ASM');
  const shown = useMemo(() => distributors.filter((d) => distributorMatches(d, search, asmName(d.asmId))), [distributors, search, asms]);

  // Edit form sits under a long list: bring it into view when it opens.
  useEffect(() => {
    if (!editing?.id) return;
    const timer = window.setTimeout(() => document.getElementById('edit-distributor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    return () => window.clearTimeout(timer);
  }, [editing?.id]);

  const districtsForState = useMemo(() => getDistrictsForState(form.state), [form.state]);

  useEffect(() => {
    if (!form.state || !form.city) { setWardOptions([]); return; }
    const controller = new AbortController();
    setWardsLoading(true);
    fetch(`/api/geo/areas?state=${encodeURIComponent(form.state)}&city=${encodeURIComponent(form.city)}`, { signal: controller.signal })
      .then(r => r.ok ? r.json() : [])
      .then(data => setWardOptions(Array.isArray(data) ? data : []))
      .catch(() => setWardOptions([]))
      .finally(() => setWardsLoading(false));
    return () => controller.abort();
  }, [form.state, form.city]);

  async function load() {
    try {
      const res = await fetch('/api/distributors');
      const data = await res.json();
      setDistributors(Array.isArray(data) ? data : []);
    } catch(e){} finally { setLoading(false); }
  }
  useEffect(() => { load(); fetch('/api/users?role=ASM').then((r) => r.json()).then((d) => setAsms(Array.isArray(d) ? d : [])).catch(() => {}); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError('');
    if (!form.state || !form.district || !form.city || !form.ward) { setCreateError('Please fill all location fields: State, District, City and Ward'); return; }
    const onboardingIssue = onboardingProblem(onboarding);
    if (onboardingIssue) { setCreateError(onboardingIssue); return; }
    setCreating(true);
    try {
      const districtId = `${form.state}|${form.district}|${form.city}|${form.ward}`;
      const res = await fetch('/api/stores', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...form, phone: form.phoneCode && form.phone ? `${form.phoneCode} ${form.phone}` : form.phone, ownerPhone: form.ownerPhoneCode && form.ownerPhone ? `${form.ownerPhoneCode} ${form.ownerPhone}` : form.ownerPhone, districtId, type: 'DISTRIBUTOR', onboarding, altPhone: form.altPhone.trim() || null }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const fieldErrors = data?.errors?.fieldErrors
          ? Object.entries(data.errors.fieldErrors).flatMap(([field, errors]) => (errors as string[]).map(error => `${field}: ${error}`)).join(', ')
          : '';
        throw new Error(fieldErrors || data?.message || 'Failed to create distributor');
      }
      invalidateJson('/api/stores');
      invalidateJson('/api/marketplace');
      invalidateJson('/api/dashboard');
      setShowForm(false);
      setForm({ name:'', state:'', district:'', city:'', ward:'', address:'', pincode:'', phone:'', phoneCode:'+91', gstin:'', ownerName:'', ownerPhone:'', ownerPhoneCode:'+91', altPhone:'' });
      setOnboarding(EMPTY_ONBOARDING);
      await load();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Failed to create distributor');
    } finally {
      setCreating(false);
    }
  }

  async function handleApproval(id: string, approvalStatus: 'APPROVED' | 'REJECTED') {
    await fetch('/api/stores', { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ storeId: id, approvalStatus }) });
    invalidateJson('/api/stores'); invalidateJson('/api/marketplace'); invalidateJson('/api/dashboard');
    load();
  }

  async function handleDelete() {
    if (!deleteDistributorId) return;
    await fetch('/api/stores?storeId=' + deleteDistributorId, { method:'DELETE' });
    invalidateJson('/api/stores'); invalidateJson('/api/marketplace'); invalidateJson('/api/dashboard');
    load();
  }

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setEditError('');
    // Older distributors may not have a checklist yet: only send it once it is complete.
    const checklist: DistributorOnboarding = editing.onboarding || EMPTY_ONBOARDING;
    const checklistIssue = onboardingProblem(checklist);
    const touched = JSON.stringify(checklist) !== JSON.stringify(EMPTY_ONBOARDING);
    if (checklistIssue && touched) { setEditError(checklistIssue); return; }
    const response = await fetch('/api/stores', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeId: editing.id, name: editing.name, address: editing.address,
        city: editing.city, state: editing.state, pincode: editing.pincode,
        phone: editing.phone, gstin: editing.gstin, altPhone: (editing.altPhone || '').trim() || null,
        isActive: editing.isActive,
        ...(checklistIssue ? {} : { onboarding: checklist }),
      }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      setEditError(data?.message || 'Could not save changes');
      return;
    }
    // ASM assignment is saved separately (it changes who can see this distributor).
    const before = distributors.find((item) => item.id === editing.id);
    if ((before?.asmId || null) !== (editing.asmId || null)) {
      await fetch('/api/stores/asm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storeId: editing.id, asmId: editing.asmId || null }) });
    }
    invalidateJson('/api/stores'); invalidateJson('/api/marketplace'); invalidateJson('/api/dashboard'); invalidateJson('/api/distributors');
    setEditing(null); load();
  }

  if (loading) return <div className="p-6 text-muted-foreground">Loading...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button className="w-full sm:w-auto" onClick={() => { setCreateError(''); setShowForm(true); }}>
          <Plus className="h-4 w-4 mr-2"/>Add Distributor
        </Button>
      </div>

      <PendingDistributorsPanel stores={distributors} cfName={cfName} onDone={() => { invalidateJson('/api/stores'); invalidateJson('/api/marketplace'); invalidateJson('/api/dashboard'); load(); }} />

      {showForm && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>New Distributor</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => { setCreateError(''); setShowForm(false); }}><X className="h-4 w-4" /></Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-5">
              {createError && <div className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{createError}</div>}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Input placeholder="Distributor Name *" value={form.name} onChange={e => setForm({...form, name:e.target.value})} required />
                <div>
                  <PhoneInput
                    value={form.phone}
                    countryCode={form.phoneCode}
                    onChange={(digits, code) => setForm({...form, phone: digits, phoneCode: code})}
                  />
                </div>
                <Input placeholder="GSTIN (optional)" value={form.gstin} onChange={e => setForm({...form, gstin:e.target.value})} />
                <Input type="tel" inputMode="tel" placeholder="Alternate mobile (optional, for calls)" value={form.altPhone} onChange={e => setForm({...form, altPhone:e.target.value})} />
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="text-sm font-medium block mb-1">State</label>
                  <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.state} onChange={e => setForm({...form, state:e.target.value, district:'', city:'', ward:''})} required>
                    <option value="">Select State *</option>
                    {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-sm font-medium block mb-1">District</label>
                  <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.district} onChange={e => setForm({...form, district:e.target.value, city:'', ward:''})} required disabled={!form.state}>
                    <option value="">{form.state ? 'Select District *' : 'Select state first'}</option>
                    {districtsForState.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-sm font-medium block mb-1">City</label>
                  <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.city} onChange={e => setForm({...form, city:e.target.value, ward:''})} required disabled={!form.district}>
                    <option value="">{form.district ? 'Select City *' : 'Select district first'}</option>
                    {districtsForState.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-sm font-medium block mb-1">Ward / Area</label>
                  <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.ward} onChange={e => setForm({...form, ward:e.target.value})} required disabled={!form.city}>
                    <option value="">{wardsLoading ? 'Loading...' : form.city ? 'Select Ward *' : 'Select city first'}</option>
                    {wardOptions.map(w => <option key={w} value={w}>{w}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1fr]">
                <Input placeholder="Address *" value={form.address} onChange={e => setForm({...form, address:e.target.value})} required />
                <Input placeholder="Pincode *" value={form.pincode} onChange={e => setForm({...form, pincode:e.target.value})} required />
              </div>
              <div className="md:col-span-2 border-t pt-3">
                <p className="text-sm font-medium mb-2">Owner Details (for OTP login)</p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Input placeholder="Owner name" value={form.ownerName} onChange={e => setForm({...form, ownerName:e.target.value})} />
                  <div>
                    <PhoneInput
                      value={form.ownerPhone}
                      countryCode={form.ownerPhoneCode}
                      onChange={(digits, code) => setForm({...form, ownerPhone: digits, ownerPhoneCode: code})}
                    />
                  </div>
                </div>
              </div>
              <OnboardingChecklist value={onboarding} onChange={setOnboarding} />
              <div><Button className="w-full sm:w-auto" type="submit" disabled={creating}>{creating ? 'Creating...' : 'Create Distributor'}</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>All Distributors ({search.trim() ? `${shown.length} of ${distributors.length}` : distributors.length})</CardTitle></CardHeader>
        <CardContent>
          {!inHeader && <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search by code (MWD-0733 or 733), name, city, phone or ASM" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>}
          <DataTable
            emptyMessage={search.trim() ? 'No distributor matches this search.' : 'No data found.'}
            data={shown}
            columns={[
              { key: 'code', header: 'Code', render: (d) => <span className="font-mono text-xs">{d.code || '—'}</span> },
              { key: 'name', header: 'Name', render: (d) => <Link href={`${isAdmin ? '/admin/distributors' : '/superadmin/stores'}/${d.id}`} className="font-semibold text-primary hover:underline">{d.name}</Link> },
              { key: 'asmId', header: 'ASM', render: (d) => <span className="text-sm">{d.asmId ? asmName(d.asmId) : <span className="text-muted-foreground">By district</span>}</span> },
              { key: 'districtId', header: 'District', render: (d) => {
                const parts = (d.districtId || '').split('|');
                return <span className="text-sm">{parts[1] || parts[0] || d.districtId}</span>;
              }},
              { key: 'city', header: 'City' },
              { key: 'phone', header: 'Phone', render: (d) => <div><p>{d.phone}</p>{d.altPhone && <a href={`tel:${d.altPhone}`} className="text-xs text-primary hover:underline">Alt: {d.altPhone}</a>}</div> },
              { key: 'onboarding', header: 'Checklist', render: (d) => {
                const summary = onboardingSummary(d.onboarding);
                return <div className="max-w-[220px]"><Badge variant={summary.complete ? 'success' : 'warning'}>{summary.complete ? 'Complete' : 'Pending'}</Badge>{d.onboarding && <p className="mt-1 text-[11px] text-muted-foreground">{summary.text}</p>}</div>;
              }},
              { key: 'approvalStatus', header: 'Status', render: (d) => (
                <div className="max-w-[200px]">
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${APPROVAL_TONE_CLASS[approvalBadge(d).tone]}`}>{approvalBadge(d).label}</span>
                  {d.approvalStatus !== 'APPROVED' && creatorText(d) && <p className="mt-1 text-[11px] text-muted-foreground">{creatorText(d)}</p>}
                  {d.approvalStatus === 'REJECTED' && d.rejectReason && <p className="mt-1 text-[11px] text-red-600">{d.rejectReason}</p>}
                </div>
              )},
              { key: 'actions', header: 'Actions', render: (d) => (
                <div className="flex gap-1">
                  {d.approvalStatus === 'PENDING' && (
                    <Button size="sm" variant="outline" className="text-green-600 h-8 px-2" title="Confirm" onClick={() => handleApproval(d.id, 'APPROVED')}><Check className="h-3 w-3" /></Button>
                  )}
                  <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => setEditing(d)}><Edit3 className="h-3 w-3" /></Button>
                  {!isAdmin && <Button size="sm" variant="outline" className="text-destructive h-8 px-2" onClick={() => setDeleteDistributorId(d.id)}><Trash2 className="h-3 w-3" /></Button>}
                </div>
              )},
            ]}
          />
        </CardContent>
      </Card>

      {editing && (
        <Card id="edit-distributor" className="scroll-mt-24">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Edit: {editing.name}{editing.code ? ` (${editing.code})` : ''}</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => { setEditError(''); setEditing(null); }}><X className="h-4 w-4" /></Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleEditSave} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium block mb-1">Name</label>
                <Input value={editing.name || ''} onChange={e => setEditing({ ...editing, name: e.target.value })} required />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Phone</label>
                <Input value={editing.phone || ''} onChange={e => setEditing({ ...editing, phone: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Alternate mobile <span className="font-normal text-muted-foreground">(for calls)</span></label>
                <Input type="tel" inputMode="tel" placeholder="Optional" value={editing.altPhone || ''} onChange={e => setEditing({ ...editing, altPhone: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">GSTIN</label>
                <Input value={editing.gstin || ''} onChange={e => setEditing({ ...editing, gstin: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">City</label>
                <Input value={editing.city || ''} onChange={e => setEditing({ ...editing, city: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">State</label>
                <Input value={editing.state || ''} onChange={e => setEditing({ ...editing, state: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Pincode</label>
                <Input value={editing.pincode || ''} onChange={e => setEditing({ ...editing, pincode: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Address</label>
                <Input value={editing.address || ''} onChange={e => setEditing({ ...editing, address: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">ASM</label>
                <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={editing.asmId || ''} onChange={e => setEditing({ ...editing, asmId: e.target.value || null })}>
                  <option value="">No ASM (follows district)</option>
                  {asms.map((asm) => <option key={asm.uid} value={asm.uid}>{asm.displayName || asm.phone}</option>)}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm font-medium">Active</label>
                <input type="checkbox" checked={editing.isActive !== false} onChange={e => setEditing({ ...editing, isActive: e.target.checked })} className="h-4 w-4" />
              </div>
              <div className="md:col-span-2"><OnboardingChecklist value={editing.onboarding || EMPTY_ONBOARDING} onChange={(next) => setEditing({ ...editing, onboarding: next })} /></div>
              {editError && <p className="md:col-span-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{editError}</p>}
              <div className="md:col-span-2"><Button type="submit">Save Changes</Button></div>
            </form>
          </CardContent>
        </Card>
      )}
      <ConfirmDialog open={Boolean(deleteDistributorId)} title="Delete distributor?" message="This permanently removes the distributor and its direct assignments." confirmLabel="Delete distributor" danger onClose={() => setDeleteDistributorId(null)} onConfirm={handleDelete} />
    </div>
  );
}
