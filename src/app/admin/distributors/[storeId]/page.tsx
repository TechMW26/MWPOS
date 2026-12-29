import { DistributorInsightsView } from "@/components/distributor-insights-view";

// Distributor profile for Admin: all orders, status and payment.
export default async function AdminDistributorProfile({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ order?: string }> }) {
  const { storeId } = await params;
  const { order } = await searchParams;
  return <DistributorInsightsView storeId={storeId} focusOrderId={typeof order === "string" ? order : null} backHref="/admin/distributors" />;
}
