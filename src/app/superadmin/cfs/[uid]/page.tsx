import { CfProfileView } from "@/components/cf-profile-view";

// C&F profile: regions, ASMs, orders and payment history.
export default async function CfProfilePage({ params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  return <CfProfileView uid={uid} />;
}
