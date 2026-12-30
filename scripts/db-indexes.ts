// Checks the LIVE Firebase database for the indexes the app needs, and adds the missing ones.
// It changes nothing else in the rules (who can read / write stays the same).
//   Check only:  npx tsx scripts/db-indexes.ts
//   Add missing: npx tsx scripts/db-indexes.ts --apply
import { loadEnvConfig } from "@next/env";
import { writeFileSync } from "node:fs";
loadEnvConfig(process.cwd());

async function main() {
  const apply = process.argv.includes("--apply");
  const { getFirebaseAdminApp } = await import("../src/lib/firebase/admin-auth");
  const { mergeIndexes, parseRules, REQUIRED_INDEXES } = await import("../src/lib/db/index-rules");
  const base = (process.env.FIREBASE_DATABASE_URL ?? process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ?? "").replace(/\/$/, "");
  if (!base) throw new Error("FIREBASE_DATABASE_URL is missing in .env");
  const credential = getFirebaseAdminApp().options.credential;
  if (!credential) throw new Error("Firebase Admin credentials are missing in .env");
  const token = (await credential.getAccessToken()).access_token;
  const headers = { Authorization: `Bearer ${token}` };

  const response = await fetch(`${base}/.settings/rules.json`, { headers });
  if (!response.ok) throw new Error(`Could not read database rules: ${response.status} ${await response.text()}`);
  const text = await response.text();
  const current = parseRules(text);
  const { rules, missing } = mergeIndexes(current);

  console.log(`Database: ${base}`);
  if (!missing.length) console.log("All indexes are already there.");
  else { console.log(`${missing.length} index(es) missing:`); for (const item of missing) console.log(`  - ${item}`); }

  if (apply && missing.length) {
    const backup = `rules-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    writeFileSync(backup, text);
    console.log(`\nOld rules saved to ${backup}`);
    const put = await fetch(`${base}/.settings/rules.json`, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(rules, null, 2) });
    if (!put.ok) throw new Error(`Could not save rules: ${put.status} ${await put.text()}`);
    console.log("Indexes added.");
  } else if (missing.length) {
    console.log("\nNothing changed. Run again with --apply to add them.");
  }

  // Ask Firebase for one row through each index: 400 = still missing.
  console.log("\nQuery test:");
  for (const [path, fields] of Object.entries(REQUIRED_INDEXES)) {
    if (path.includes("$")) continue;
    for (const field of fields) {
      const url = `${base}/${path}.json?orderBy=${encodeURIComponent(JSON.stringify(field))}&limitToFirst=1`;
      const test = await fetch(url, { headers });
      console.log(`  ${test.status === 200 ? "OK     " : test.status === 400 ? "MISSING" : `ERR ${test.status}`} ${path}.${field}`);
    }
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
