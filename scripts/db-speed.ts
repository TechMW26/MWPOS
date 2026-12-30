// READ-ONLY speed check: how big and how slow each list the app reads is.
//   npx tsx scripts/db-speed.ts
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { getFirebaseAdminApp } = await import("../src/lib/firebase/admin-auth");
  const base = (process.env.FIREBASE_DATABASE_URL ?? process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ?? "").replace(/\/$/, "");
  const credential = getFirebaseAdminApp().options.credential;
  if (!base || !credential) throw new Error("Firebase settings missing in .env");
  const headers = { Authorization: `Bearer ${(await credential.getAccessToken()).access_token}` };
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const checks: Array<[string, string]> = [
    ["users (all)", "users.json"],
    ["users: ASM", `users.json?orderBy="role"&equalTo="ASM"`],
    ["users: C&F", `users.json?orderBy="role"&equalTo="C_AND_F"`],
    ["users: DISTRIBUTOR", `users.json?orderBy="role"&equalTo="DISTRIBUTOR"`],
    ["stores: DISTRIBUTOR", `stores.json?orderBy="type"&equalTo="DISTRIBUTOR"`],
    ["distributors (all)", "distributors.json"],
    ["orders: last 30 days", `orders.json?orderBy="createdAt"&startAt="${since}"`],
    ["orders (all)", "orders.json"],
    ["ordersByDistributor", "ordersByDistributor.json"],
    ["userStoreMemberships", "userStoreMemberships.json"],
    ["products", "products.json"],
    ["productSkus", "productSkus.json"],
    ["priceRules", "priceRules.json"],
    ["salesRegions", "salesRegions.json"],
    ["notifications (count of people)", "notifications.json?shallow=true"],
    ["auditLogs (count)", "auditLogs.json?shallow=true"],
  ];

  console.log("What                               Time      Size     Items");
  for (const [label, path] of checks) {
    const started = Date.now();
    const response = await fetch(`${base}/${path}`, { headers });
    const text = await response.text();
    const ms = Date.now() - started;
    let items = "";
    try { const data = JSON.parse(text); items = data && typeof data === "object" ? String(Object.keys(data).length) : "0"; } catch { items = "?"; }
    const kb = text.length / 1024;
    const size = kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
    console.log(`${label.padEnd(34)} ${String(ms).padStart(5)} ms ${size.padStart(9)} ${items.padStart(8)}${response.ok ? "" : `  ERROR ${response.status}`}`);
  }

  // The biggest single user record (login tokens can pile up inside it).
  const users = (await (await fetch(`${base}/users.json`, { headers })).json()) as Record<string, any> | null;
  const sizes = Object.values(users ?? {}).map((user) => ({ name: user?.displayName || user?.phone || user?.uid, kb: JSON.stringify(user).length / 1024, tokens: Object.keys(user?.fcmTokens ?? {}).length }));
  sizes.sort((a, b) => b.kb - a.kb);
  console.log("\nBiggest user records:");
  for (const user of sizes.slice(0, 5)) console.log(`  ${String(user.name).padEnd(30)} ${user.kb.toFixed(1)} KB  (${user.tokens} device tokens)`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
