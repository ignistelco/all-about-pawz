'use client';
import { AnnouncementsSurface, ConversationsSurface, NotificationsSurface, CommunityResourcesSurface } from '@/components/pawz/LmsCommsSurfaces';

// LMS admin — Communication. The full Cluster 7 comms surfaces:
// announcements + message templates, conversations, notifications, and
// the community resource directories (also mounted across the LMS
// dashboard console tabs).
export default function LmsCommunicationPage() {
  return (
    <div className="p-6 space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Communication</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — announcements, messaging, notifications, and learner resource directories.</p>
      </div>
      <AnnouncementsSurface />
      <ConversationsSurface />
      <NotificationsSurface />
      <CommunityResourcesSurface />
    </div>
  );
}
