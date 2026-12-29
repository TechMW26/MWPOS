"use client";

import { cn } from "@/lib/cn";

interface DataTableProps<T> {
  data: T[];
  columns: {
    key: string;
    header: string;
    render?: (item: T) => React.ReactNode;
    className?: string;
  }[];
  emptyMessage?: string;
  className?: string;
  onRowClick?: (item: T) => void;
}

export function DataTable<T extends Record<string, unknown>>({
  data,
  columns,
  emptyMessage = "No data found.",
  className,
  onRowClick,
}: DataTableProps<T>) {
  if (data.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-4 text-center shadow-sm">
        <p className="text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
    {/* Phone: each row is a card (label left, value right) so nothing is squeezed or cut. */}
    <div className={cn("space-y-2 md:hidden", className)}>
      {data.map((item, idx) => (
        <div
          key={idx}
          className={cn("min-w-0 rounded-lg border bg-card p-3 shadow-sm", onRowClick && "cursor-pointer active:bg-muted/50")}
          onClick={() => onRowClick?.(item)}
        >
          {columns.map((col, colIndex) => {
            const value = col.render ? col.render(item) : String(item[col.key] ?? "");
            if (!col.header) return <div key={col.key} className="mt-2 flex flex-wrap justify-end gap-2 border-t pt-2 first:mt-0 first:border-t-0 first:pt-0">{value}</div>;
            return (
              <div key={col.key} className={cn("flex min-w-0 items-start justify-between gap-3 py-1 text-sm", colIndex === 0 && "pb-2 text-base font-semibold")}>
                {colIndex > 0 && <span className="shrink-0 pt-0.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{col.header}</span>}
                <div className={cn("min-w-0 break-words", colIndex > 0 && "text-right")}>{value}</div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
    <div className={cn("hidden rounded-lg border bg-card shadow-sm overflow-hidden md:block", className)}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px]">
          <thead>
            <tr className="border-b bg-muted/50">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    "px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider",
                    col.className
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.map((item, idx) => (
              <tr
                key={idx}
                className={cn(
                  "transition-colors odd:bg-background even:bg-muted/20",
                  onRowClick && "cursor-pointer hover:bg-muted/50"
                )}
                onClick={() => onRowClick?.(item)}
              >
                {columns.map((col) => (
                  <td key={col.key} className={cn("px-4 py-3 text-sm align-middle", col.className)}>
                    {col.render ? col.render(item) : String(item[col.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
    </>
  );
}
