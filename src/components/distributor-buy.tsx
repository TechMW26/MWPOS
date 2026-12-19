"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, ArrowRightIcon, ArrowsClockwiseIcon, CheckCircleIcon, CircleNotchIcon, CubeIcon, MinusIcon, PackageIcon, PlusIcon } from "@phosphor-icons/react";
import { invalidateJson } from "@/lib/client/api-cache";
import { Box3D, buzz, MotionStyles, orderNumber, rupees } from "@/components/distributor-shared";
import type { Product, ProductSku, Store } from "@/types/models";

type Line = { sku: ProductSku; product: Product | undefined; perBox: number; boxPaise: number };
type Delivery = { name: string; mobile: string; address: string; city: string; pin: string; state: string; notes: string };

const field = "h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100";

// Screens "Create an order" and "Checkout": choose boxes, then confirm delivery and place a Khata order.
export function DistributorBuy() {
  const router = useRouter();
  const [data, setData] = useState<{ skus: ProductSku[]; products: Product[]; stores: Store[] } | null>(null);
  const [error, setError] = useState("");
  const [boxes, setBoxes] = useState<Record<string, number>>({});
  const [step, setStep] = useState<"choose" | "checkout">("choose");
  const [storeId, setStoreId] = useState("");
  const [delivery, setDelivery] = useState<Delivery>({ name: "", mobile: "", address: "", city: "", pin: "", state: "", notes: "" });
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<{ id: string; total: number } | null>(null);
  const [reordered, setReordered] = useState(false);

  useEffect(() => {
    fetch("/api/marketplace?storeType=DISTRIBUTOR", { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body?.message || "Could not load products"); return body; })
      .then((body) => {
        setData(body);
        const store: Store | undefined = body.stores?.[0];
        if (store) {
          setStoreId(store.id);
          setDelivery((d) => ({ ...d, name: store.name || "", mobile: String(store.phone || "").replace(/\D/g, "").slice(-10), address: store.address || "", city: store.city || "", pin: store.pincode || "", state: store.state || "" }));
        }
        // "Order again": /storefront/marketplace?reorder=<orderId> fills the same boxes and opens checkout.
        const reorderId = new URLSearchParams(window.location.search).get("reorder");
        if (!reorderId) return;
        fetch(`/api/orders?orderId=${encodeURIComponent(reorderId)}`, { cache: "no-store" })
          .then((response) => (response.ok ? response.json() : null))
          .then((old) => {
            if (!old?.items) return;
            const skus = new Map((body.skus as ProductSku[]).map((sku) => [sku.id, sku]));
            const next: Record<string, number> = {};
            for (const item of Object.values(old.items as Record<string, { skuId: string; quantity: number }>)) {
              const sku = skus.get(item.skuId);
              if (!sku) continue;
              const perBox = Math.max(1, Math.round(Number(sku.piecesPerBox) || 1));
              next[sku.id] = (next[sku.id] || 0) + Math.max(1, Math.round(Number(item.quantity) / perBox));
            }
            if (Object.keys(next).length === 0) return;
            setBoxes(next);
            if ((body.stores as Store[] | undefined)?.some((s) => s.id === old.distributorId)) {
              const store = (body.stores as Store[]).find((s) => s.id === old.distributorId)!;
              setStoreId(store.id);
              setDelivery((d) => ({ ...d, name: store.name || d.name, mobile: String(store.phone || "").replace(/\D/g, "").slice(-10) || d.mobile, address: store.address || d.address, city: store.city || d.city, pin: store.pincode || d.pin, state: store.state || d.state }));
            }
            setReordered(true);
            setStep("checkout");
          })
          .catch(() => {});
      })
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : "Could not load products"));
  }, []);

  const lines: Line[] = useMemo(() => {
    if (!data) return [];
    const products = new Map(data.products.map((product) => [product.id, product]));
    return data.skus.map((sku) => {
      const perBox = Math.max(1, Math.round(Number(sku.piecesPerBox) || 1));
      return { sku, product: products.get(sku.productId), perBox, boxPaise: perBox * Math.round(Number(sku.sellingPrice) || 0) };
    });
  }, [data]);

  const chosen = lines.filter((line) => (boxes[line.sku.id] || 0) > 0);
  const totalPieces = chosen.reduce((sum, line) => sum + boxes[line.sku.id]! * line.perBox, 0);
  const subtotal = chosen.reduce((sum, line) => sum + boxes[line.sku.id]! * line.boxPaise, 0);
  const tax = chosen.reduce((sum, line) => sum + Math.round(boxes[line.sku.id]! * line.boxPaise * (Number(line.sku.taxRate) || 0) / 100), 0);
  const total = subtotal + tax;

  const setBox = (id: string, value: number) => setBoxes((current) => ({ ...current, [id]: Math.max(0, Math.min(999, Math.round(value) || 0)) }));

  const deliveryError =
    !delivery.name.trim() ? "Enter the recipient's name." :
    !/^\d{10}$/.test(delivery.mobile) ? "Enter a 10-digit mobile number." :
    !delivery.address.trim() ? "Enter the delivery address." :
    !delivery.city.trim() ? "Enter the city." :
    !/^\d{6}$/.test(delivery.pin) ? "Enter a 6-digit PIN code." :
    !delivery.state.trim() ? "Enter the state." : "";

  async function placeOrder() {
    if (deliveryError || !storeId || chosen.length === 0) return;
    setPlacing(true);
    setError("");
    const notes = [
      `Deliver to: ${delivery.name.trim()}, ${delivery.mobile}`,
      `${delivery.address.trim()}, ${delivery.city.trim()} - ${delivery.pin}, ${delivery.state.trim()}`,
      delivery.notes.trim() ? `Note: ${delivery.notes.trim()}` : "",
    ].filter(Boolean).join(" | ").slice(0, 500);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          distributorId: storeId,
          paymentMode: "PAY_LATER",
          notes,
          items: chosen.map((line) => ({ skuId: line.sku.id, productId: line.sku.productId, quantity: boxes[line.sku.id]! * line.perBox })),
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || "Order not placed. Please try again.");
      invalidateJson("/api/orders");
      invalidateJson("/api/dashboard");
      const orderId = payload.orderId || payload.id;
      if (!orderId) { router.push("/storefront/orders"); return; }
      buzz([40, 60, 40]);
      window.scrollTo({ top: 0 });
      setPlaced({ id: orderId, total });
    } catch (placeError) {
      setError(placeError instanceof Error ? placeError.message : "Order not placed. Please try again.");
      setPlacing(false);
    }
  }

  if (placed) {
    return <div className="flex min-h-[70vh] flex-col items-center justify-center px-2 pt-6 text-center">
      <MotionStyles />
      <div className="relative">
        <div className="dx-drop"><Box3D className="h-40 w-40" animateTape /></div>
        <CheckCircleIcon className="dx-pop absolute -right-2 top-2 h-14 w-14 rounded-full bg-white text-emerald-600" weight="fill" style={{ animationDelay: "1.1s" }} />
      </div>
      <h1 className="dx-rise mt-6 text-4xl font-black tracking-tight text-slate-900" style={{ animationDelay: "1.2s" }}>Order placed!</h1>
      <p className="dx-rise mt-2 text-lg text-slate-600" style={{ animationDelay: "1.3s" }}><span className="font-bold text-slate-900">{rupees(placed.total)}</span> added to your Khata</p>
      <p className="dx-rise text-slate-500" style={{ animationDelay: "1.35s" }}>Order {orderNumber(placed.id)} · C&F will pack it next</p>
      <div className="dx-rise mt-8 w-full max-w-sm space-y-3" style={{ animationDelay: "1.45s" }}>
        <button type="button" onClick={() => router.push(`/storefront/orders/${placed.id}`)} className="dx-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 text-lg font-bold text-white shadow-sm">Track order<ArrowRightIcon className="h-5 w-5" weight="bold" /></button>
        <button type="button" onClick={() => router.push("/storefront/dashboard")} className="dx-press h-12 w-full rounded-2xl font-semibold text-blue-700">Back to home</button>
      </div>
    </div>;
  }

  if (!data && !error) return <div className="space-y-5" aria-label="Loading products">
    <div className="h-10 w-2/3 animate-pulse rounded-xl bg-slate-200/70" />
    <div className="h-64 animate-pulse rounded-3xl bg-slate-200/70" />
    <div className="h-40 animate-pulse rounded-3xl bg-slate-200/70" />
  </div>;

  const summary = <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
    <h2 className="text-2xl font-black text-slate-900">Order summary</h2>
    <div className="mt-4 space-y-3">
      {(chosen.length ? chosen : lines.slice(0, 1)).map((line) => <div key={line.sku.id} className="flex justify-between gap-3">
        <span className="truncate font-bold text-slate-900">{line.product?.name || line.sku.sku}</span>
        <span className="shrink-0 text-slate-900">{boxes[line.sku.id] || 0} box{(boxes[line.sku.id] || 0) === 1 ? "" : "es"}</span>
      </div>)}
      <div className="flex justify-between text-slate-500"><span>Total pieces</span><span className="font-bold text-slate-900">{totalPieces}</span></div>
      {chosen.length <= 1 && lines[0] && <div className="flex justify-between text-slate-500"><span>Price per box</span><span className="text-slate-900">{rupees((chosen[0] || lines[0]).boxPaise)}</span></div>}
      {tax > 0 && <div className="flex justify-between text-slate-500"><span>GST</span><span className="text-slate-900">{rupees(tax)}</span></div>}
    </div>
    <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
      <span className="text-2xl font-black text-slate-900">Order total</span>
      <span className="text-2xl font-black text-slate-900">{rupees(total)}</span>
    </div>
  </section>;

  if (step === "checkout") {
    const set = (key: keyof Delivery) => (event: { target: { value: string } }) => setDelivery((d) => ({ ...d, [key]: key === "mobile" ? event.target.value.replace(/\D/g, "").slice(0, 10) : key === "pin" ? event.target.value.replace(/\D/g, "").slice(0, 6) : event.target.value }));
    return <div className="space-y-5 pb-6">
      <button type="button" onClick={() => setStep("choose")} className="flex items-center gap-2 px-1 text-lg font-semibold text-blue-700"><ArrowLeftIcon className="h-5 w-5" weight="bold" />Edit order</button>
      <MotionStyles />
      <h1 className="px-1 text-4xl font-black tracking-tight text-slate-900">Checkout</h1>
      {reordered && <p className="dx-rise flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 font-semibold text-emerald-800"><ArrowsClockwiseIcon className="h-5 w-5 shrink-0" weight="bold" />Same boxes as your last order. Tap Edit order to change.</p>}
      <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <h2 className="text-2xl font-black text-slate-900">Delivery details</h2>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block"><span className="mb-1 block font-semibold text-slate-900">Full name</span><input className={field} placeholder="Recipient's name" value={delivery.name} onChange={set("name")} autoComplete="name" /></label>
          <label className="block"><span className="mb-1 block font-semibold text-slate-900">Mobile number</span><input className={field} placeholder="10-digit number" inputMode="numeric" value={delivery.mobile} onChange={set("mobile")} autoComplete="tel-national" /></label>
          <label className="col-span-2 block"><span className="mb-1 block font-semibold text-slate-900">Delivery address</span><input className={field} placeholder="Building, street and locality" value={delivery.address} onChange={set("address")} autoComplete="street-address" /></label>
          <label className="block"><span className="mb-1 block font-semibold text-slate-900">City</span><input className={field} value={delivery.city} onChange={set("city")} autoComplete="address-level2" /></label>
          <label className="block"><span className="mb-1 block font-semibold text-slate-900">PIN code</span><input className={field} inputMode="numeric" value={delivery.pin} onChange={set("pin")} autoComplete="postal-code" /></label>
          <label className="col-span-2 block"><span className="mb-1 block font-semibold text-slate-900">State</span><input className={field} value={delivery.state} onChange={set("state")} autoComplete="address-level1" /></label>
          <label className="col-span-2 block"><span className="mb-1 block font-semibold text-slate-900">Delivery notes (optional)</span><textarea className={`${field} h-auto min-h-[3rem] py-3`} rows={2} placeholder="Landmark or delivery instructions" value={delivery.notes} onChange={set("notes")} /></label>
        </div>
      </section>
      {summary}
      <div className="space-y-3">
        <div className="rounded-2xl bg-blue-50 px-4 py-3 text-lg font-bold text-slate-900">Pay later (Khata)</div>
        {(error || deliveryError) && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error || deliveryError}</p>}
        <button type="button" disabled={placing || Boolean(deliveryError)} onClick={placeOrder} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 text-lg font-bold text-white shadow-sm disabled:bg-blue-300">
          {placing ? <CircleNotchIcon className="h-5 w-5 animate-spin" weight="bold" /> : null}Place order<ArrowRightIcon className="h-5 w-5" weight="bold" />
        </button>
        <p className="text-center text-sm text-slate-500">The amount is added to your Khata</p>
      </div>
    </div>;
  }

  return <div className="space-y-5 pb-6">
    <MotionStyles />
    <header className="dx-rise px-1">
      <h1 className="text-4xl font-black tracking-tight text-slate-900">Create an order</h1>
      <p className="mt-1 text-lg text-slate-500">Choose the number of boxes to order.</p>
    </header>
    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    {data && data.stores.length === 0 && <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Your account is not linked to a store yet. Ask your admin to link it.</p>}
    {data && data.stores.length > 1 && <select aria-label="Order for store" className={field} value={storeId} onChange={(event) => setStoreId(event.target.value)}>{data.stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>}

    {lines.map((line) => {
      const count = boxes[line.sku.id] || 0;
      return <section key={line.sku.id} className={`dx-rise rounded-3xl bg-white p-5 shadow-sm ring-1 transition-shadow ${count > 0 ? "ring-2 ring-blue-500 shadow-md" : "ring-slate-200"}`}>
        <div className="flex gap-4">
          {line.product?.imageUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={line.product.imageUrl} alt="" className="h-36 w-32 shrink-0 rounded-2xl object-contain" />
            : <span className="flex h-36 w-32 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><PackageIcon className="h-12 w-12" /></span>}
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-black text-slate-900">{line.product?.name || line.sku.sku}</h2>
            <p className="truncate text-slate-500">{[line.product?.brand, line.sku.sku].filter(Boolean).join(" · ")}</p>
            <p className="mt-2 flex items-center gap-1.5 text-slate-700"><CubeIcon className="h-5 w-5 text-blue-700" />1 box = {line.perBox} pieces</p>
            <p className="mt-2 whitespace-nowrap text-2xl font-black text-slate-900">{rupees(line.boxPaise)} <span className="text-base font-normal text-slate-500">/ box</span></p>
            <p className="text-slate-500">{rupees(Number(line.sku.sellingPrice) || 0)} per piece</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
          <div><p className="text-lg font-bold text-slate-900">Boxes</p><p key={count} className={`font-semibold text-blue-700 ${count > 0 ? "dx-pop" : ""}`}>{count * line.perBox} pieces</p></div>
          <div className="flex items-center gap-1 rounded-2xl bg-blue-50 p-1.5">
            <button type="button" aria-label="One box less" disabled={count === 0} onClick={() => setBox(line.sku.id, count - 1)} className="dx-press flex h-12 w-12 items-center justify-center rounded-xl text-blue-700 disabled:text-blue-200"><MinusIcon className="h-6 w-6" weight="bold" /></button>
            <input aria-label="Boxes" inputMode="numeric" value={count} onChange={(event) => setBox(line.sku.id, Number(event.target.value.replace(/\D/g, "")))} className="h-12 w-16 rounded-xl bg-white text-center text-2xl font-bold text-slate-900 focus:outline-none" />
            <button type="button" aria-label="One box more" onClick={() => setBox(line.sku.id, count + 1)} className="dx-press flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700 text-white shadow-sm"><PlusIcon className="h-6 w-6" weight="bold" /></button>
          </div>
        </div>
      </section>;
    })}

    {data && lines.length === 0 && <p className="rounded-2xl bg-white px-4 py-8 text-center text-slate-500 ring-1 ring-slate-200">No products available yet.</p>}

    {lines.length > 0 && <>
      {summary}
      <button type="button" disabled={chosen.length === 0 || !storeId} onClick={() => { setStep("checkout"); window.scrollTo({ top: 0 }); }} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 text-lg font-bold text-white shadow-sm disabled:bg-blue-300">
        Proceed to checkout<ArrowRightIcon className="h-5 w-5" weight="bold" />
      </button>
      {chosen.length === 0 && <p className="text-center text-slate-500">Add at least one box to continue</p>}
    </>}
  </div>;
}