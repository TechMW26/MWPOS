# One-time patch: clearer approval wording for distributor. Run: powershell -ExecutionPolicy Bypass -File scripts\apply-approval-words.ps1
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
Fix 'src\components\distributor-home.tsx' ('<span className="block text-xl font-bold text-slate-900">Order received</span>') ('<span className="block text-xl font-bold text-slate-900">{order.placedBy?.role === "ASM" ? "ASM order for approval" : "Order for approval"}</span>')
Fix 'src\components\distributor-home.tsx' ('              NEW ORDER' + "`n" + '') ('              NEW' + "`n" + '')
Fix 'src\components\distributor-home.tsx' ('Accept Order</button>') ('Approve Order</button>')
Fix 'src\components\distributor-home.tsx' ('<span className="block text-xl font-bold">Order accepted</span>') ('<span className="block text-xl font-bold">Order approved</span>')
Fix 'src\components\distributor-orders.tsx' ('Accept Order</button>') ('Approve Order</button>')
Fix 'src\components\distributor-track.tsx' ('Accept Order</button>') ('Approve Order</button>')
Fix 'src\components\distributor-track.tsx' ('  OTP_VERIFIED: { label: "Accepted by you", icon: CheckCircleIcon },') ('  OTP_VERIFIED: { label: "Approved by you", icon: CheckCircleIcon },')
Fix 'src\components\distributor-shared.tsx' ('  if (status === "PENDING_OTP") return { label: "Waiting for you",') ('  if (status === "PENDING_OTP") return { label: "Needs your approval",')
Fix 'src\components\distributor-khata.tsx' ('waiting for you ' + [string][char]0x00B7 + ' {rupees(waitingTotal)}</span>') ('waiting for your approval ' + [string][char]0x00B7 + ' {rupees(waitingTotal)}</span>')
Fix 'src\components\distributor-khata.tsx' ('Added to Khata only after you accept</span>') ('Added to Khata only after you approve</span>')
"ALL DONE"