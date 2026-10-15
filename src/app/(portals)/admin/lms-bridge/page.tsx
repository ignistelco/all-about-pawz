'use client';
import { BridgeSyncSurface, RolesAccessSurface } from '@/components/pawz/LmsBridgeSurfaces';

// LMS admin — Platform Bridge. The full Cluster 9 surfaces: bridge
// sync queues and logs, and roles/access/integration (also mounted as
// the Platform Bridge tab in the LMS dashboard console).
export default function LmsBridgePage() {
  return (
    <div className="p-6 space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Platform Bridge</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — commerce/CRM sync, conversions, licenses, roles, credentials, and cross-tenant access.</p>
      </div>
      <BridgeSyncSurface />
      <RolesAccessSurface />
    </div>
  );
}
