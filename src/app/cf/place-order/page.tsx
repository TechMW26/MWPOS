import Link from "next/link";

// C&F no longer places orders for distributors. Ordering stock from the company comes next.
export default function CfPlaceOrderPage() {
  return <div className="mx-auto max-w-lg space-y-4 rounded-3xl border bg-white p-6 text-center shadow-sm">
    <h1 className="text-2xl font-bold">Orders now come from ASMs and distributors</h1>
    <p className="text-slate-600">Distributor orders reach you after the distributor accepts them. Open each one and forward it to an Admin.</p>
    <p className="text-sm text-slate-500">Ordering your own stock from the company will be added here soon.</p>
    <Link href="/cf/orders" className="inline-flex h-12 items-center justify-center rounded-xl bg-blue-700 px-6 font-bold text-white">Go to orders</Link>
  </div>;
}
