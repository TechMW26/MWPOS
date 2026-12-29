import { DistributorInsightsView } from "@/components/distributor-insights-view";

// One distributor's orders and payments for its C&F.
export default async function CfDistributorProfile({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ order?: string }> }) {
  const { storeId } = await params;
  const { order } = await searchParams;
  return <DistributorInsightsView storeId={storeId} focusOrderId={typeof order === "string" ? order : null} backHref="/cf/distributors" />;
}
