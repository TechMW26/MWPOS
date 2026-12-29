import { cn } from "@/lib/cn";

interface StatCardProps {
  title: string;
  value: string | number;
  description?: string;
  icon?: React.ReactNode;
  trend?: "up" | "down" | "neutral";
  className?: string;
}

export function StatCard({ title, value, description, icon, trend, className }: StatCardProps) {
  return (
    <div className={cn("min-w-0 rounded-lg border bg-card p-3 shadow-sm animate-in hover-lift sm:p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground sm:text-sm">{title}</p>
        {icon && <div className="shrink-0 text-muted-foreground">{icon}</div>}
      </div>
      {/* Big rupee values must stay inside the card on a phone */}
      <p className={cn("mt-2 font-bold leading-tight tracking-tight [overflow-wrap:anywhere]", String(value).length > 11 ? "text-base sm:text-xl xl:text-2xl" : "text-lg sm:text-2xl xl:text-3xl")}>{value}</p>
      {description && (
        <p className={cn("mt-1 break-words text-xs", {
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
