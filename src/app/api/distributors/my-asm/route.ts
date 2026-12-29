import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { asmCoversStore } from "@/lib/auth/authorization";
import { getStore } from "@/lib/services/store-service";
import { getUser, listUsers } from "@/lib/services/user-service";

// Tells a distributor which ASM looks after them (name + phone to call).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "DISTRIBUTOR") return NextResponse.json({ message: "Forbidden" }, { status: 403 });

  try {
    const stores = (await Promise.all(session.storeIds.map((id) => getStore(id))))
      .filter((store) => store && store.type === "DISTRIBUTOR");
    const store = stores[0];
    if (!store) return NextResponse.json({ code: null, storeName: null, assigned: false, asms: [] });

    let asms: { name: string; phone: string | null; altPhone: string | null }[] = [];
    let assigned = false;
    if (store.asmId) {
      const asm = await getUser(store.asmId);
      if (asm) {
        asms = [{ name: asm.displayName, phone: asm.phone ?? null, altPhone: asm.altPhone ?? null }];
        assigned = true;
      }
    } else {
      const all = await listUsers({ role: "ASM" });
      asms = all
        .filter((asm) => asm.approvalStatus !== "PENDING" && asm.approvalStatus !== "REJECTED")
        .filter((asm) => asmCoversStore(asm, store))
        .map((asm) => ({ name: asm.displayName, phone: asm.phone ?? null, altPhone: asm.altPhone ?? null }));
    }

    return NextResponse.json({ code: store.code ?? null, storeName: store.name, assigned, asms });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not load your ASM" }, { status: 500 });
  }
}