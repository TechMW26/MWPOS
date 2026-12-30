import { cn } from "@/lib/cn";

type Tone = "blue" | "violet" | "amber" | "rose" | "emerald" | "slate";

interface StatCardProps {
  title: string;
  value: string | number;
  description?: string;
  icon?: React.ReactNode;
  trend?: "up" | "down" | "neutral";
  className?: string;
  tone?: Tone;
  exact?: string; // full amount shown on hover / long press
}

const TONE: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-600",
  violet: "bg-violet-50 text-violet-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  emerald: "bg-emerald-50 text-emerald-600",
  slate: "bg-slate-100 text-slate-600",
};

export function StatCard({ title, value, description, icon, trend, className, tone, exact }: StatCardProps) {
  return (
    <div className={cn("min-w-0 rounded-xl border bg-card p-3 shadow-sm animate-in hover-lift sm:p-4", className)} title={exact}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground sm:text-sm">{title}</p>
        {icon && <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tone ? TONE[tone] : "text-muted-foreground")}>{icon}</div>}
      </div>
      <p className={cn("mt-2 font-bold leading-tight tracking-tight tabular-nums [overflow-wrap:anywhere]", String(value).length > 11 ? "text-base sm:text-xl xl:text-2xl" : "text-xl sm:text-2xl xl:text-3xl")}>{value}</p>
      {description && (
        <p className={cn("mt-1 truncate text-xs", {
          "text-green-600": trend === "up",
          "text-red-600": trend === "down",
          "text-muted-foreground": trend === "neutral" || !trend,
        })}>
          {description}
        </p>
      )}
    </div>
  );
}
