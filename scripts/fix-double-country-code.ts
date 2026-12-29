// Finds users whose mobile was saved with +91 twice by the old Edit form
// (stored as +9191 followed by 10 digits) and puts the right number back (database + login account).
// Dry run (changes nothing):  npx tsx scripts/fix-double-country-code.ts
// Apply:                      npx tsx scripts/fix-double-country-code.ts --apply
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const apply = process.argv.includes("--apply");
  const { adminDb } = await import("../src/lib/db/admin");
  const { getFirebaseAdminAuth } = await import("../src/lib/firebase/admin-auth");

  const users = Object.values(((await adminDb.ref("users").get()).val() as Record<string, any>) ?? {});
  const taken = new Set(users.map((user) => user.phone).filter(Boolean));
  const broken = users.filter((user) => typeof user.phone === "string" && /^\+9191\d{10}$/.test(user.phone));

  console.log(`${users.length} users checked, ${broken.length} with +91 twice.`);
  const fixes: Array<{ uid: string; name: string; from: string; to: string; firebaseUid?: string }> = [];
  for (const user of broken) {
    const to = `+91${user.phone.slice(5)}`;
    if (taken.has(to)) { console.log(`  SKIP ${user.displayName || user.uid}: ${to} already belongs to another user`); continue; }
    fixes.push({ uid: user.uid, name: user.displayName || user.uid, from: user.phone, to, firebaseUid: user.firebaseUid });
    console.log(`  ${user.displayName || user.uid} (${user.role}): ${user.phone} -> ${to}`);
  }
  if (!apply) return console.log("\nDRY RUN - nothing changed. Add --apply to fix them.");

  const auth = getFirebaseAdminAuth();
  for (const fix of fixes) {
    if (fix.firebaseUid) {
      try { await auth.updateUser(fix.firebaseUid, { phoneNumber: fix.to }); }
      catch (error) { console.log(`  login account not changed for ${fix.name}: ${error instanceof Error ? error.message : error}`); }
    }
    await adminDb.ref(`users/${fix.uid}`).update({ phone: fix.to, updatedAt: new Date().toISOString() });
    console.log(`  FIXED ${fix.name} -> ${fix.to}`);
  }
  console.log(`\nDone: ${fixes.length} fixed.`);
}

main().catch((error) => { console.error(error); process.exit(1); });
