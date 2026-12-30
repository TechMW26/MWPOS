'use client';

import { usePageSearch } from '@/lib/client/page-search';
import { useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog, Modal } from '@/components/ui/modal';
import { fetchWithTimeout, jsonOrError } from '@/lib/client/fetch-timeout';
import { UserPlus, Loader2, X, Check, Trash2, Edit3 } from 'lucide-react';
import { SearchBox } from '@/components/ui/search-box';
import { personMatches } from '@/lib/client/people-search';
import { useRealtimeList } from '@/lib/hooks/use-realtime-list';
import { usePortal } from '@/lib/client/use-portal';
import { PhoneInput } from '@/components/ui/phone-input';
import type { SalesRegion } from '@/lib/regions/region-types';
import { createUserChecked, regionResultText, RegionPicker, regionRowsToIds, RegionTakeoverDialog, type RegionConflict, type RegionRow } from '@/components/region-takeover';

const roleColors: Record<string, "default" | "success" | "warning" | "destructive" | "outline"> = {
  SUPERADMIN: "destructive", ADMIN: "default", ASM: "warning", C_AND_F: "outline", DISTRIBUTOR: "success",
};

export default function UsersPage() {
  const [showAddUser, setShowAddUser] = useState(false);
  const [addForm, setAddForm] = useState({ phone: '', phoneCode: '+91', displayName: '', role: 'ASM', altPhone: '' });
  const [adding, setAdding] = useState(false);
  // ASM / C&F get regions (State + District). One region = one ASM and one C&F.
  const [regionRows, setRegionRows] = useState<RegionRow[]>([{ key: 1, state: '', regionId: '' }]);
  const [salesRegions, setSalesRegions] = useState<SalesRegion[]>([]);
  useEffect(() => { fetch('/api/regions?lite=1', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((d) => setSalesRegions(Array.isArray(d?.regions) ? d.regions : [])).catch(() => {}); }, []);
  const [takeover, setTakeover] = useState<{ body: Record<string, unknown>; conflicts: RegionConflict[] } | null>(null);
  const [takeoverBusy, setTakeoverBusy] = useState(false);
  const needsRegion = addForm.role === 'ASM' || addForm.role === 'C_AND_F';
  const [actionMsg, setActionMsg] = useState('');
  const [editingUser, setEditingUser] = useState<any>(null);
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({ phone: '', phoneCode: '+91', displayName: '', role: 'ASM', approvalStatus: '', districtId: '', cfId: '', avatarUrl: '', isActive: true, altPhone: '' });

  const { data: allUsers, loading, error, live } = useRealtimeList({ path: 'users', fallbackUrl: '/api/users' });
  const { base, isAdmin } = usePortal();
  // Admin only manages ASM, C&F and Distributor users; other accounts are not shown.
  const users = isAdmin ? allUsers.filter((u: any) => ['ASM', 'C_AND_F', 'DISTRIBUTOR'].includes(u.role)) : allUsers;
  const { query: userSearch, setQuery: setUserSearch, inHeader } = usePageSearch('Search users by name, phone or district');
  const [roleFilter, setRoleFilter] = useState('');
  const shownUsers = users.filter((u: any) => (!roleFilter || u.role === roleFilter) && personMatches(u, userSearch));

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    if (!addForm.phone) { setActionMsg('Phone number required'); return; }
    const regionIds = needsRegion ? regionRowsToIds(regionRows) : [];
    if (needsRegion && (regionIds.length === 0 || regionIds.length !== regionRows.length)) { setActionMsg('Choose State and Region for every row'); return; }
    setAdding(true); setActionMsg('');
    try {
      const body: Record<string, unknown> = {
        phone: `${addForm.phoneCode} ${addForm.phone}`,
        displayName: addForm.displayName || addForm.phone,
        role: addForm.role,
        ...(addForm.altPhone.trim() ? { altPhone: addForm.altPhone.trim() } : {}),
        ...(needsRegion ? { regionIds } : {}),
      };
      const result = await createUserChecked(body);
      // Region already taken: close the form and show the big warning instead.
      if (!result.ok) { setShowAddUser(false); setTakeover({ body, conflicts: result.conflicts }); return; }
      finishAddUser(String(body.role), result.user.region);
    } catch (e: any) {
      setActionMsg('Error: ' + (e.message || 'Failed'));
    } finally { setAdding(false); }
  }

  function finishAddUser(role: string, region: Record<string, unknown> | null | undefined) {
    setActionMsg(['User created successfully', regionResultText(role, region)].filter(Boolean).join(' \u00B7 '));
    setShowAddUser(false);
    setAddForm({ phone: '', phoneCode: '+91', displayName: '', role: 'ASM', altPhone: '' });
    setRegionRows([{ key: Date.now(), state: '', regionId: '' }]);
  }

  async function confirmTakeover() {
    if (!takeover) return;
    setTakeoverBusy(true); setActionMsg('');
    try {
      const result = await createUserChecked(takeover.body, true);
      if (result.ok) { const role = String(takeover.body.role); setTakeover(null); finishAddUser(role, result.user.region); }
    } catch (e: any) { setTakeover(null); setShowAddUser(true); setActionMsg('Error: ' + (e.message || 'Failed')); }
    finally { setTakeoverBusy(false); }
  }

  async function handleRoleChange(uid: string, newRole: string) {
    try {
      const response = await fetchWithTimeout('/api/users', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, role: newRole }),
      });
      await jsonOrError(response, 'Could not change role');
      setActionMsg('Role updated');
    } catch (e: any) { setActionMsg('Error: ' + (e.message || 'Failed')); }
  }

  async function handleApproval(uid: string, approvalStatus: 'APPROVED' | 'REJECTED') {
    try {
      const response = await fetchWithTimeout('/api/users', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, approvalStatus }),
      });
      await jsonOrError(response, 'Could not update approval');
      setActionMsg('Approval updated');
    } catch (e: any) { setActionMsg('Error: ' + (e.message || 'Failed')); }
  }

  function openEdit(user: any) {
    setEditingUser(user);
    setEditForm({
      // Show only the 10-digit number; +91 is in the code box.
      phone: String(user.phone || '').replace(/^\+91\s*/, ''),
      phoneCode: '+91',
      displayName: user.displayName || '',
      role: user.role || 'ASM',
      approvalStatus: user.approvalStatus || '',
      districtId: user.districtId || '',
      cfId: user.cfId || '',
      avatarUrl: user.avatarUrl || '',
      isActive: user.isActive,
      altPhone: user.altPhone || '',
    });
  }

  async function handleEditSave() {
    if (!editingUser || savingEdit) return;
    setSavingEdit(true);
    try {
    const response = await fetchWithTimeout('/api/users', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid: editingUser.uid,
        email: null,
        phone: `${editForm.phoneCode} ${editForm.phone}` || null,
        displayName: editForm.displayName,
        role: editForm.role,
        approvalStatus: editForm.approvalStatus || undefined,
        districtId: editForm.districtId || null,
        cfId: editForm.cfId || null,
        avatarUrl: editForm.avatarUrl || null,
        isActive: editForm.isActive,
        altPhone: editForm.altPhone.trim() || null,
      }),
    });
    await jsonOrError(response, 'Could not update user');
    setActionMsg('User updated');
    setEditingUser(null);
    } catch (e: any) {
      setActionMsg('Error: ' + (e.message || 'Could not update user'));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete() {
    if (!deleteUserId) return;
    const uid = deleteUserId;
    setDeleteUserId(null);
    setActionMsg('Deleting...');
    try {
      const response = await fetchWithTimeout('/api/users?uid=' + uid, { method: 'DELETE' });
      await jsonOrError(response, 'Could not delete user');
      setActionMsg('User deleted');
    } catch (e: any) { setActionMsg('Error: ' + (e.message || 'Could not delete user')); }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{live ? 'Live updates on' : 'Auto refresh on'}</p>
        <Button className="w-full sm:w-auto" onClick={() => { setActionMsg(''); setShowAddUser(true); }}><UserPlus className="h-4 w-4 mr-2" />Add User</Button>
      </div>

      {actionMsg && (
        <div className="flex items-center gap-2 p-3 rounded-md bg-muted text-sm">
          <span>{actionMsg}</span><button onClick={() => setActionMsg('')} className="ml-auto"><X className="h-3 w-3" /></button>
        </div>
      )}

      <RegionTakeoverDialog open={Boolean(takeover)} role={takeover?.body.role === 'C_AND_F' ? 'C_AND_F' : 'ASM'} newName={addForm.displayName || addForm.phone} conflicts={takeover?.conflicts ?? []} busy={takeoverBusy} onYes={confirmTakeover} onNo={() => { setTakeover(null); setShowAddUser(true); }} />

      <Modal open={showAddUser} title="Add New User" onClose={() => setShowAddUser(false)} className="max-w-2xl">
            <form onSubmit={handleAddUser} className="space-y-4">
              {actionMsg && !actionMsg.startsWith('User created') && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionMsg}</p>}
              <div>
                <label className="text-sm font-medium block mb-1">Phone Number</label>
                <PhoneInput
                  value={addForm.phone}
                  countryCode={addForm.phoneCode}
                  onChange={(digits, code) => setAddForm({ ...addForm, phone: digits, phoneCode: code })}
                />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Alternate mobile <span className="font-normal text-muted-foreground">(optional, for calls only)</span></label>
                <Input type="tel" inputMode="tel" placeholder="98765 43210" value={addForm.altPhone}
                  onChange={e => setAddForm({ ...addForm, altPhone: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Display Name</label>
                <Input placeholder="John Doe" value={addForm.displayName}
                  onChange={e => setAddForm({ ...addForm, displayName: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Role</label>
                <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={addForm.role} onChange={e => setAddForm({ ...addForm, role: e.target.value })}>
                  <option value="ASM">ASM (Area Sales Manager)</option>
                  <option value="C_AND_F">C&amp;F (Carry &amp; Forward)</option>
                  <option value="DISTRIBUTOR">Distributor Owner</option>
                  {!isAdmin && <option value="ADMIN">Admin</option>}
                  {!isAdmin && <option value="SUPERADMIN">Superadmin</option>}
                </select>
              </div>
              {needsRegion && <div className="border-t pt-4">
                <RegionPicker rows={regionRows} onChange={setRegionRows} regions={salesRegions} manageHref={`${base}/regions`} />
                <p className="mt-2 text-xs text-muted-foreground">One region can have only one {addForm.role === 'ASM' ? 'ASM' : 'C&F'}. {addForm.role === 'ASM' ? 'The C&F of this region is linked automatically.' : 'ASMs of this region are linked automatically.'}</p>
              </div>}
              <Button className="w-full sm:w-auto" type="submit" disabled={adding}>
                {adding && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {adding ? 'Creating...' : 'Create User'}
              </Button>
            </form>
      </Modal>

      <Modal open={!!editingUser} title={`Edit: ${editingUser?.phone || editingUser?.displayName || editingUser?.uid || 'User'}`} onClose={() => setEditingUser(null)} className="max-w-3xl">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="text-sm font-medium block mb-1">Display Name</label>
              <Input value={editForm.displayName} onChange={e => setEditForm({ ...editForm, displayName: e.target.value })} />
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">Phone</label>
              <PhoneInput
                value={editForm.phone}
                countryCode={editForm.phoneCode}
                onChange={(digits, code) => setEditForm({ ...editForm, phone: digits, phoneCode: code })}
              />
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">Alternate mobile <span className="font-normal text-muted-foreground">(for calls only)</span></label>
              <Input type="tel" inputMode="tel" placeholder="Optional" value={editForm.altPhone} onChange={e => setEditForm({ ...editForm, altPhone: e.target.value })} />
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">Role</label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={editForm.role} onChange={e => setEditForm({ ...editForm, role: e.target.value })}>
                <option value="ASM">ASM</option>
                <option value="C_AND_F">C&amp;F</option>
                <option value="DISTRIBUTOR">Distributor</option>
                {!isAdmin && <option value="ADMIN">Admin</option>}
                {!isAdmin && <option value="SUPERADMIN">Superadmin</option>}
              </select>
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">Approval Status</label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={editForm.approvalStatus} onChange={e => setEditForm({ ...editForm, approvalStatus: e.target.value })}>
                <option value="">Not required</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">District ID</label>
              <Input value={editForm.districtId} onChange={e => setEditForm({ ...editForm, districtId: e.target.value })} />
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">C&amp;F ID</label>
              <Input value={editForm.cfId} onChange={e => setEditForm({ ...editForm, cfId: e.target.value })} />
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">Avatar URL</label>
              <Input value={editForm.avatarUrl} onChange={e => setEditForm({ ...editForm, avatarUrl: e.target.value })} />
            </div>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium">Active</label>
              <input type="checkbox" checked={editForm.isActive} onChange={e => setEditForm({ ...editForm, isActive: e.target.checked })} className="h-4 w-4" />
            </div>
            <Button onClick={handleEditSave} disabled={savingEdit}>{savingEdit ? 'Saving...' : 'Save Changes'}</Button>
          </div>
      </Modal>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          <span className="ml-3 text-muted-foreground">Loading users...</span>
        </div>
      ) : error ? (
        <Card className="border-destructive"><CardContent className="p-4 text-center">
          <p className="text-destructive font-medium">{error}</p>
        </CardContent></Card>
      ) : (
        <Card><CardHeader><CardTitle>All Users ({userSearch || roleFilter ? `${shownUsers.length} of ${users.length}` : users.length})</CardTitle></CardHeader><CardContent>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            {!inHeader && <SearchBox className="flex-1" value={userSearch} onChange={setUserSearch} placeholder="Search name, phone or district" />}
            <select aria-label="Filter by role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="h-11 rounded-lg border bg-background px-3 text-sm sm:w-48">
              <option value="">All roles</option>
              <option value="ASM">ASM</option>
              <option value="C_AND_F">C&amp;F</option>
              <option value="DISTRIBUTOR">Distributor</option>
              {!isAdmin && <option value="ADMIN">Admin</option>}
            </select>
          </div>
          <DataTable data={shownUsers} columns={[
            { key: 'phone', header: 'Phone', render: (u) => <div><p>{u.phone || '\u2014'}</p>{u.altPhone && <a href={`tel:${u.altPhone}`} className="text-xs text-primary hover:underline">Alt: {u.altPhone}</a>}</div> },
            { key: 'displayName', header: 'Name' },
            { key: 'role', header: 'Role', render: (u) => (
              <select className="h-8 rounded border px-2 text-xs font-medium bg-background" value={u.role}
                onChange={(e) => handleRoleChange(u.uid, e.target.value)} onClick={(e) => e.stopPropagation()}>
                <option value="ASM">ASM</option>
                <option value="C_AND_F">C&amp;F</option>
                <option value="DISTRIBUTOR">Distributor</option>
                {!isAdmin && <option value="ADMIN">Admin</option>}
                {!isAdmin && <option value="SUPERADMIN">Superadmin</option>}
              </select>
            )},
            { key: 'approvalStatus', header: 'Approval', render: (u) => u.approvalStatus
              ? (
                <div className="flex items-center gap-1">
                  <Badge variant={u.approvalStatus === 'APPROVED' ? 'success' : u.approvalStatus === 'REJECTED' ? 'destructive' : 'warning'}>{u.approvalStatus}</Badge>
                  {u.approvalStatus === 'PENDING' && (
                    <>
                      <Button size="sm" variant="outline" className="text-green-600 h-7 px-1.5" onClick={() => handleApproval(u.uid, 'APPROVED')}><Check className="h-3 w-3" /></Button>
                      <Button size="sm" variant="outline" className="text-red-600 h-7 px-1.5" onClick={() => handleApproval(u.uid, 'REJECTED')}><X className="h-3 w-3" /></Button>
                    </>
                  )}
                </div>
              ) : <span className="text-muted-foreground text-xs">—</span> },
            { key: 'isActive', header: 'Active', render: (u) => u.isActive ? <Badge variant="success">Yes</Badge> : <Badge variant="destructive">No</Badge> },
            { key: 'createdAt', header: 'Joined', render: (u) => new Date(u.createdAt).toLocaleDateString() },
            { key: 'actions', header: '', render: (u) => (
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" className="h-7 px-1.5" onClick={() => openEdit(u)}><Edit3 className="h-3 w-3" /></Button>
                {!isAdmin && <Button size="sm" variant="ghost" className="h-7 px-1.5 text-destructive" onClick={() => setDeleteUserId(u.uid)}><Trash2 className="h-3 w-3" /></Button>}
              </div>
            )},
          ]} emptyMessage={userSearch || roleFilter ? 'No user matches this search.' : "No users found. Click 'Add User' to create one."} />
        </CardContent></Card>
      )}
      <ConfirmDialog open={Boolean(deleteUserId)} title="Delete user?" message="This permanently deletes the user account and cannot be undone." confirmLabel="Delete user" danger onClose={() => setDeleteUserId(null)} onConfirm={handleDelete} />
    </div>
  );
}
