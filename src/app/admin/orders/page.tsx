import { OrderHistory } from "@/components/order-history";
import { AdminForwardedOrders } from "@/components/order-flow-actions";
export default function AdminOrdersPage() { return <div className="space-y-6"><AdminForwardedOrders /><OrderHistory basePath="/admin/orders" /></div>; }
