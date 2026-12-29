import { MobileRoleHome } from "@/components/mobile-role-home";
import { PendingDistributorsBanner } from "@/components/pending-distributors-banner";

export default function CfDashboard() {
  return (
    <>
      <PendingDistributorsBanner />
      <MobileRoleHome role="C_AND_F" />
    </>
  );
}
