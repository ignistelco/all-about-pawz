'use client';
import { StorageAdminSurface } from '@/components/pawz/LmsWorkspaceSurfaces';

// LMS admin — Learner Workspace. The admin side of Cluster 10: per-learner
// storage usage. Folders, uploads, and shared links live in the learner's
// portal workspace (customer Learn page).
export default function LmsWorkspacePage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Learner Workspace</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — learner file storage usage across the academy.</p>
      </div>
      <StorageAdminSurface />
    </div>
  );
}
