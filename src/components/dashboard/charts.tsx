'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatCompactCurrency } from '@/lib/utils';

export function CollapsibleSection({
  title,
  subtitle,
  defaultOpen = true,
  children,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card>
      <CardHeader className="cursor-pointer select-none flex flex-row items-center justify-between gap-3 py-3" onClick={() => setOpen(!open)}>
        <div className="min-w-0">
          <CardTitle className="text-base">{title}</CardTitle>
          {subtitle && <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <Button variant="ghost" size="sm" className="h-7 w-7 shrink-0 p-0" aria-label={open ? 'Collapse' : 'Expand'}>
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>
      </CardHeader>
      {open && <CardContent className="pt-0">{children}</CardContent>}
    </Card>
  );
}

// Daily order value as bars: empty days stay flat, busy days stand out, tap/hover shows the day.
export function RevenueLineChart({
  data,
}: {
  data: Array<{ label: string; value: number; orders?: number }>;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (!data.length) return null;
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const busyDays = data.filter((d) => d.value > 0).length;
  const shown = active !== null ? data[active] : null;
  const step = Math.max(1, Math.ceil(data.length / 6));
  const H = 168;

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-2xl font-bold tracking-tight">{formatCompactCurrency(shown ? shown.value : total)}</p>
          <p className="text-xs text-muted-foreground">
            {shown ? `${shown.label}${typeof shown.orders === 'number' ? ` \u00B7 ${shown.orders} order${shown.orders === 1 ? '' : 's'}` : ''}` : `Total \u00B7 orders on ${busyDays} of ${data.length} days`}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">Peak {formatCompactCurrency(max)}</p>
      </div>
      <div className="relative" style={{ height: H }} onMouseLeave={() => setActive(null)}>
        {[0.25, 0.5, 0.75, 1].map((line) => (
          <div key={line} className="absolute inset-x-0 border-t border-dashed border-border" style={{ bottom: `${line * 100}%` }} />
        ))}
        <div className="absolute inset-0 flex items-end gap-[2px] sm:gap-1">
          {data.map((d, i) => {
            const height = d.value > 0 ? Math.max(6, Math.round((d.value / max) * H)) : 2;
            return (
              <button
                key={i}
                type="button"
                aria-label={`${d.label}: ${formatCompactCurrency(d.value)}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onClick={() => setActive(active === i ? null : i)}
                className="flex h-full min-w-0 flex-1 items-end"
              >
                <span
                  className={`block w-full rounded-t-[3px] transition-colors ${d.value > 0 ? (active === i ? 'bg-blue-700' : 'bg-blue-500') : 'bg-slate-200'}`}
                  style={{ height }}
                />
              </button>
            );
          })}
        </div>
      </div>
      {/* Dates under the bars; first sits on the left edge, last on the right edge, so none is cut off. */}
      <div className="relative mt-2 h-4">
        {data.map((d, i) => {
          const last = i === data.length - 1;
          if (!last && (i % step !== 0 || data.length - 1 - i < step)) return null;
          const style = i === 0 ? { left: 0 } : last ? { right: 0 } : { left: `${((i + 0.5) / data.length) * 100}%`, transform: 'translateX(-50%)' };
          return <span key={i} className="absolute whitespace-nowrap text-[10px] text-muted-foreground" style={style}>{d.label}</span>;
        })}
      </div>
    </div>
  );
}

const STAGE_NAMES: Record<string, string> = {
  'DRAFT': 'Draft',
  'PENDING OTP': 'With distributor',
  'OTP VERIFIED': 'Distributor accepted',
  'PENDING CF APPROVAL': 'With C&F',
  'CF APPROVED': 'Sent to company',
  'CF REJECTED': 'Rejected by C&F',
  'ALLOCATED': 'Allocated',
  'PICKING': 'Picking',
  'PACKED': 'Packed',
  'SHIPPED': 'Shipped',
  'DELIVERED': 'Delivered',
  'CANCELLED': 'Cancelled',
  'REJECTED': 'Rejected',
};

// Order pipeline: one row per stage, in flow order, with a bar sized by count.
export function OrderBarChart({
  data,
}: {
  data: Array<{ label: string; value: number; color?: string }>;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  return (
    <div className="w-full space-y-2.5">
      {data.map((d, i) => {
        const name = STAGE_NAMES[d.label.toUpperCase()] ?? d.label.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
        const share = total ? Math.round((d.value / total) * 100) : 0;
        return (
          <div key={i} className="grid grid-cols-[minmax(0,8.5rem)_1fr_auto] sm:grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
            <span className="truncate text-muted-foreground" title={name}>{name}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full" style={{ width: `${Math.max(3, (d.value / max) * 100)}%`, backgroundColor: d.color || '#2563eb' }} />
            </span>
            <span className="w-16 text-right tabular-nums"><span className="font-semibold">{d.value}</span><span className="ml-1 text-xs text-muted-foreground">{share}%</span></span>
          </div>
        );
      })}
      <p className="pt-1 text-xs text-muted-foreground">{total} orders in this period</p>
    </div>
  );
}
