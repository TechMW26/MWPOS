# One-time patch: split Completed into Delivered and Cancelled. Run: powershell -ExecutionPolicy Bypass -File scripts\apply-order-tabs.ps1
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
function Fix($rel, $old, $new) {
  $f = Join-Path $root $rel
  $raw = [IO.File]::ReadAllText($f)
  $crlf = $raw.Contains("`r`n")
  $c = $raw.Replace("`r`n", "`n")
  if ($c.Contains($new)) { "ALREADY  $rel"; return }
  $n = ([regex]::Matches($c, [regex]::Escape($old))).Count
  if ($n -ne 1) { throw "NOT FOUND ($n) in $rel -> $($old.Split("`n")[0].Trim())" }
  $c = $c.Replace($old, $new)
  if ($crlf) { $c = $c.Replace("`n", "`r`n") }
  [IO.File]::WriteAllText($f, $c)
  "PATCHED  $rel"
}
Fix 'src\components\distributor-orders.tsx' ('type Tab = "active" | "done" | "all";') ('type Tab = "active" | "delivered" | "cancelled" | "all";')
Fix 'src\components\distributor-orders.tsx' ('  const done = list.filter((order) => DONE.includes(order.status));' + "`n" + '  const shown = tab === "active" ? active : tab === "done" ? done : list;') ('  const delivered = list.filter((order) => order.status === "DELIVERED");' + "`n" + '  const cancelled = list.filter((order) => DONE.includes(order.status) && order.status !== "DELIVERED");' + "`n" + '  const shown = tab === "active" ? active : tab === "delivered" ? delivered : tab === "cancelled" ? cancelled : list;')
Fix 'src\components\distributor-orders.tsx' ('    { id: "done", label: "Completed", count: done.length },') ('    { id: "delivered", label: "Delivered", count: delivered.length },' + "`n" + '    { id: "cancelled", label: "Cancelled", count: cancelled.length },')
Fix 'src\components\distributor-orders.tsx' ('<div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">') ('<div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1">')
Fix 'src\components\distributor-orders.tsx' ('{tab === "active" ? "No active orders right now" : "No orders here yet"}') ('{tab === "active" ? "No active orders right now" : tab === "delivered" ? "No delivered orders yet" : tab === "cancelled" ? "No cancelled orders" : "No orders here yet"}')
Fix 'src\components\distributor-orders.tsx' ('className={`dx-press h-11 rounded-xl text-sm font-bold transition-colors ${tab === item.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>' + "`n" + '        {item.label} <span className={tab === item.id ? "text-blue-700" : "text-slate-400"}>{orders ? item.count : ""}</span>') ('className={`dx-press flex h-14 flex-col items-center justify-center rounded-xl text-[13px] font-bold leading-tight transition-colors ${tab === item.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>' + "`n" + '        <span>{item.label}</span><span className={`text-sm ${tab === item.id ? "text-blue-700" : "text-slate-400"}`}>{orders ? item.count : "' + [string][char]0x00A0 + '"}</span>')
"ALL DONE"