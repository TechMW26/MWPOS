'use client'

import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { distributorMatches } from '@/lib/client/distributor-search'
import { Badge } from '@/components/ui/badge'
import type { Distributor } from '@/types/models'

export default function AdminDistributorsPage() {
  const [distributors, setDistributors] = useState<Distributor[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const shown = useMemo(() => distributors.filter((d) => distributorMatches(d, search)), [distributors, search])

  useEffect(() => {
    fetch('/api/distributors')
      .then(r => r.ok ? r.json() : [])
      .then(setDistributors)
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="space-y-6">
      <p className="text-muted-foreground">All registered distributors across districts</p>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" placeholder="Search by code (MWD-0733 or 733), name, city or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {!loading && search.trim() && <p className="text-sm text-muted-foreground">{shown.length} of {distributors.length} distributors</p>}

      {loading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : shown.length === 0 ? (
        <Card className="p-4 text-center">
          <p className="text-muted-foreground">{search.trim() ? 'No distributor matches this search.' : 'No distributors found.'}</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {shown.map((d) => (
            <Card key={d.id} className="p-4">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-semibold">{d.name}</h3>
                  {d.code && <p className="font-mono text-xs text-muted-foreground">{d.code}</p>}
                  <p className="text-sm text-muted-foreground">{d.city}, {d.state}</p>
                  <p className="text-sm">{d.phone}</p>
                  {d.email && <p className="text-sm text-muted-foreground">{d.email}</p>}
                </div>
                <Badge variant={d.approvalStatus === 'APPROVED' ? 'default' : 'secondary'}>
                  {d.approvalStatus}
                </Badge>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
