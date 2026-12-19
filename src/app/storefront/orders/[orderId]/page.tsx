import { DistributorTrack } from "@/components/distributor-track";

export default async function StorefrontOrderTrackPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return <DistributorTrack orderId={orderId} />;
}