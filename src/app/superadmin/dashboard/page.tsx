import { OperationsDashboard } from "@/components/dashboard/operations-dashboard";
import { AdminOverview } from "@/components/admin-overview";

export default function SuperadminDashboard() {
  return (
    <div className="space-y-6">
      <AdminOverview />
      <OperationsDashboard />
    </div>
  );
}
