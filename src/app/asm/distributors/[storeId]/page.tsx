import { DistributorInsightsView } from "@/components/distributor-insights-view";

export default async function AsmDistributorDetailPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ order?: string }> }) {
  const { storeId } = await params;
  const { order } = await searchParams;
  return <DistributorInsightsView storeId={storeId} focusOrderId={typeof order === "string" ? order : null} backHref="/asm/distributors" />;
}
