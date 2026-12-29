// WRITES: creates one user with the app's own createUser. Run: npx tsx scripts/create-user.ts 8889149998 "Anshu Jain" ADMIN
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { createUser, findUserByPhone } = await import("../src/lib/services/user-service");
  const { normalizePhoneNumber } = await import("../src/lib/auth/phone");
  const [phone, name, role] = process.argv.slice(2);
  if (!phone || !name || !role || !["ADMIN", "C_AND_F", "DISTRIBUTOR", "ASM"].includes(role)) throw new Error('Usage: <phone> "<name>" ADMIN|C_AND_F|DISTRIBUTOR|ASM');
  const existing = await findUserByPhone(normalizePhoneNumber(phone));
  if (existing) return console.log(`EXISTS ${existing.phone} "${existing.displayName}" role=${existing.role} active=${existing.isActive} — no new user made`);
  const user = await createUser({ email: null, phone, displayName: name, role, districtId: null, createdByRole: "SUPERADMIN" });
  console.log(`CREATED ${user.phone} "${user.displayName}" role=${user.role} uid=${user.uid}`);
}
main().then(() => process.exit(0)).catch((e) => { console.error("FAIL", e instanceof Error ? e.stack || e.message : e); process.exit(1); });