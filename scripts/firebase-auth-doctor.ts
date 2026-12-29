// Diagnose/fix "auth/invalid-app-credential" using the admin service account.
// Read-only:  npx tsx scripts/firebase-auth-doctor.ts
// Apply fix:  npx tsx scripts/firebase-auth-doctor.ts --apply localhost your-app.vercel.app
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { getFirebaseAdminApp } = await import("../src/lib/firebase/admin-auth");
  const app = getFirebaseAdminApp();
  const project = app.options.projectId!;
  const token = (await app.options.credential!.getAccessToken()).access_token;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const base = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;

  const res = await fetch(base, { headers });
  const cfg = await res.json();
  if (!res.ok) throw new Error(`Read config failed (${res.status}): ${JSON.stringify(cfg.error?.message ?? cfg)}`);

  const domains: string[] = cfg.authorizedDomains ?? [];
  console.log("Project:", project);
  console.log("Phone sign-in enabled:", cfg.signIn?.phoneNumber?.enabled ?? false);
  console.log("Authorized domains:", domains.join(", ") || "(none)");
  console.log("reCAPTCHA phone enforcement:", cfg.recaptchaConfig?.phoneEnforcementState ?? "not configured");

  // Check whether the browser API key blocks localhost / your site.
  const key = (process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "").replace(/["'\s]/g, "");
  for (const referer of ["http://localhost:3000/", process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/` : ""].filter(Boolean)) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/recaptchaParams?key=${key}`, { headers: { Referer: referer } });
    console.log(`API key from ${referer}:`, r.ok ? "OK" : `BLOCKED (${r.status}) ${(await r.json().catch(() => ({}))).error?.message ?? ""}`);
  }

  const applyIndex = process.argv.indexOf("--apply");
  if (applyIndex === -1) return console.log("\nRead-only run. Re-run with --apply <domain> ... to fix.");

  const wanted = process.argv.slice(applyIndex + 1).map((d) => d.replace(/^https?:\/\//, "").replace(/[:/].*$/, "")).filter(Boolean);
  const nextDomains = Array.from(new Set([...domains, "localhost", ...wanted]));
  const body: Record<string, unknown> = { authorizedDomains: nextDomains };
  const mask = ["authorizedDomains", "signIn.phoneNumber.enabled"];
  body.signIn = { phoneNumber: { enabled: true } };
  if (cfg.recaptchaConfig?.phoneEnforcementState === "ENFORCE") {
    body.recaptchaConfig = { phoneEnforcementState: "AUDIT" };
    mask.push("recaptchaConfig.phoneEnforcementState");
  }
  const patch = await fetch(`${base}?updateMask=${mask.join(",")}`, { method: "PATCH", headers, body: JSON.stringify(body) });
  const out = await patch.json();
  if (!patch.ok) throw new Error(`Update failed (${patch.status}): ${JSON.stringify(out.error?.message ?? out)}`);
  console.log("\nUpdated. Authorized domains:", (out.authorizedDomains ?? []).join(", "));
  console.log("reCAPTCHA phone enforcement:", out.recaptchaConfig?.phoneEnforcementState ?? "unchanged");
  console.log("Wait ~2 minutes, then Ctrl+Shift+R the login page and try again.");
}

main().catch((error) => { console.error("\n❌", error instanceof Error ? error.message : error); process.exit(1); });