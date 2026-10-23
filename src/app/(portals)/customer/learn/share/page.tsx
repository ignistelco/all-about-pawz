'use client';

// ============================================================================
// Learn Share (Customer Portal Tree §6.16.14) — the sharing hub over
// lms.shared_links + lms.peer_study_groups: create a real share link
// for a note, reading list, or notebook page you own (the token is
// shown once, at creation — links resolve publicly at /shared/[token]
// and count their views), your existing links' metadata, your study
// groups, group creation, and inviting a real contact into a group.
// Invites land as group membership the invitee sees in their own
// Share page; there is no email send wired here, and none is faked.
// ============================================================================

import { useState } from 'react';
import { Check, Copy, Link2, Share2, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface ShareableItem {
  id: string;
  label: string;
}

interface SharePayload {
  sharedLinks: {
    id: string;
    resourceType: string | null;
    shareType: string | null;
    expiresAt: string | null;
    accessCount: number;
    createdAt: string | null;
  }[];
  studyGroups: {
    id: string;
    groupName: string;
    description: string | null;
    currentMembers: number;
    maxMembers: number | null;
    myRole: string | null;
  }[];
  shareable: {
    notes: ShareableItem[];
    readingLists: ShareableItem[];
    notebookPages: ShareableItem[];
  };
}

interface Contact {
  userId: string;
  name: string | null;
  context: string | null;
}

const RESOURCE_LABEL: Record<string, string> = {
  note: 'Note',
  reading_list: 'Reading list',
  notebook_page: 'Notebook page',
};

export default function LearnSharePage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<SharePayload>('share');
  const shares = data?.sharedLinks ?? [];
  const groups = data?.studyGroups ?? [];
  const shareable = data?.shareable ?? { notes: [], readingLists: [], notebookPages: [] };
  const blocked = unauthorized || !!pageError || loading;

  const [resourceKey, setResourceKey] = useState('');
  const [expiry, setExpiry] = useState('never');
  const [creating, setCreating] = useState(false);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [inviteGroup, setInviteGroup] = useState('');
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [inviteUser, setInviteUser] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteDone, setInviteDone] = useState(false);

  const resourceOptions: { key: string; label: string }[] = [
    ...shareable.notes.map((n) => ({ key: `note:${n.id}`, label: `Note — ${n.label}` })),
    ...shareable.readingLists.map((n) => ({ key: `reading_list:${n.id}`, label: `Reading list — ${n.label}` })),
    ...shareable.notebookPages.map((n) => ({ key: `notebook_page:${n.id}`, label: `Notebook page — ${n.label}` })),
  ];
  const hasShareable = resourceOptions.length > 0;

  const post = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/customer/learn/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 'share', ...payload }),
    }).catch(() => null);
    if (!res) return { ok: false, data: null as Record<string, unknown> | null };
    const d = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok && !!d?.ok, data: d };
  };

  const createLink = async () => {
    const [resourceType, resourceId] = resourceKey.split(':');
    if (!resourceType || !resourceId) {
      setActionError('Choose something to share first.');
      return;
    }
    setCreating(true);
    setActionError(null);
    setCreatedUrl(null);
    setCopied(false);
    const r = await post({
      action: 'create_link',
      resourceType,
      resourceId,
      expiresDays: expiry === 'never' ? null : Number(expiry),
    });
    setCreating(false);
    if (r.ok && typeof r.data?.url === 'string') {
      setCreatedUrl(r.data.url);
      reload();
    } else {
      setActionError('That link could not be created. Please try again.');
    }
  };

  const copyCreated = () => {
    if (!createdUrl || typeof navigator === 'undefined') return;
    const full = createdUrl.startsWith('http')
      ? createdUrl
      : `${window.location.origin}${createdUrl}`;
    navigator.clipboard
      ?.writeText(full)
      .then(() => setCopied(true))
      .catch(() => undefined);
  };

  const createGroup = async () => {
    if (!groupName.trim()) {
      setActionError('Give the group a name first.');
      return;
    }
    setCreatingGroup(true);
    setActionError(null);
    const r = await post({ action: 'create_group', name: groupName, description: groupDesc });
    setCreatingGroup(false);
    if (r.ok) {
      setGroupName('');
      setGroupDesc('');
      reload();
    } else {
      setActionError('That group could not be created. Please try again.');
    }
  };

  const loadContacts = () => {
    if (contacts !== null) return;
    fetch('/api/customer/learn/sections?section=messages')
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => setContacts((d?.contacts as Contact[]) ?? []))
      .catch(() => setActionError('Could not load your contacts. Please try again.'));
  };

  const sendInvite = async () => {
    if (!inviteGroup || !inviteUser) {
      setActionError('Choose a group and a person to invite.');
      return;
    }
    setInviting(true);
    setActionError(null);
    setInviteDone(false);
    const r = await post({ action: 'invite', groupId: inviteGroup, inviteeUserId: inviteUser });
    setInviting(false);
    if (r.ok) {
      setInviteDone(true);
      reload();
    } else {
      setActionError('That invite could not be sent. You can only invite your course contacts.');
    }
  };

  return (
    <LearnSectionShell
      active="share"
      title="Share"
      intro="Share your work with a link, and study together in groups."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}
      {!blocked && (
        <div className="space-y-8">
          {/* Create a share link (§6.16.14.1) */}
          <section aria-label="Create a share link" className="space-y-3 rounded-xl border bg-card p-5 shadow-sm">
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
              <Link2 className="size-4 text-primary" /> Share a link
            </h2>
            {!hasShareable ? (
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                You don&apos;t have anything shareable yet. Notes you write,
                reading lists you keep, and notebook pages you make can be
                shared from here.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={resourceKey}
                    onChange={(e) => setResourceKey(e.target.value)}
                    aria-label="What to share"
                    className="h-10 min-w-64 flex-1 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                  >
                    <option value="">Choose what to share…</option>
                    {resourceOptions.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value)}
                    aria-label="Link expiry"
                    className="h-10 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                  >
                    <option value="never">Never expires</option>
                    <option value="7">Expires in 7 days</option>
                    <option value="30">Expires in 30 days</option>
                    <option value="90">Expires in 90 days</option>
                  </select>
                  <Button
                    onClick={createLink}
                    disabled={creating}
                    className="h-10 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]"
                  >
                    {creating ? 'Creating…' : 'Create link'}
                  </Button>
                </div>
                {createdUrl && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-primary/5 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate text-[12.5px] text-foreground">
                      {createdUrl}
                    </code>
                    <Button variant="outline" onClick={copyCreated} className="h-8 rounded-lg px-3 text-[12px] font-semibold">
                      {copied ? <Check className="mr-1.5 size-3.5" /> : <Copy className="mr-1.5 size-3.5" />}
                      {copied ? 'Copied' : 'Copy link'}
                    </Button>
                    <p className="w-full text-[11.5px] text-muted-foreground">
                      This link is shown once — copy it now. Anyone with it
                      can view the resource until it expires or is turned off.
                    </p>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Existing links */}
          <section aria-label="Your share links" className="space-y-2.5">
            <h2 className="text-[15px] font-semibold text-foreground">Your share links</h2>
            {shares.length === 0 ? (
              <LearnEmptyState icon={Share2} title="No share links yet">
                You haven&apos;t shared anything. Create a link above and
                it will be tracked here.
              </LearnEmptyState>
            ) : (
              shares.map((s) => (
                <article key={s.id} className="flex flex-wrap items-baseline justify-between gap-3 rounded-xl border bg-card px-5 py-4 shadow-sm">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-foreground">
                      {RESOURCE_LABEL[s.resourceType || ''] || 'Shared resource'}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">
                      {s.shareType ? `${s.shareType.replace(/_/g, ' ')} access · ` : ''}
                      {s.accessCount} view{s.accessCount === 1 ? '' : 's'}
                      {s.createdAt ? ` · Created ${prettyDate(s.createdAt)}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px] font-medium text-muted-foreground">
                    {s.expiresAt ? `Expires ${prettyDateTime(s.expiresAt)}` : 'No expiry'}
                  </span>
                </article>
              ))
            )}
          </section>

          {/* Study groups + invite (§6.16.14.2 / 14.4) */}
          <section aria-label="Study groups" className="space-y-4">
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
              <Users className="size-4 text-primary" /> Study groups
            </h2>
            {groups.length === 0 ? (
              <LearnEmptyState icon={Users} title="No study groups yet">
                You&apos;re not in any study groups. Create one below, or
                accept an invite from a classmate.
              </LearnEmptyState>
            ) : (
              <div className="space-y-2.5">
                {groups.map((g) => (
                  <article key={g.id} className="rounded-xl border bg-card px-5 py-4 shadow-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h3 className="text-[14px] font-semibold text-foreground">{g.groupName}</h3>
                      <span className="text-[12px] font-medium text-muted-foreground">
                        {g.currentMembers}
                        {g.maxMembers ? ` / ${g.maxMembers}` : ''} members
                        {g.myRole ? ` · You: ${g.myRole}` : ''}
                      </span>
                    </div>
                    {g.description && (
                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{g.description}</p>
                    )}
                  </article>
                ))}
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border bg-card p-5 shadow-sm">
                <h3 className="text-[13.5px] font-semibold text-foreground">Create a group</h3>
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group name"
                  maxLength={120}
                  aria-label="Group name"
                  className="h-10 w-full rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                />
                <input
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="What is this group for? (optional)"
                  maxLength={500}
                  aria-label="Group description"
                  className="h-10 w-full rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                />
                <Button
                  onClick={createGroup}
                  disabled={creatingGroup}
                  className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]"
                >
                  {creatingGroup ? 'Creating…' : 'Create group'}
                </Button>
              </div>

              <div className="space-y-2 rounded-xl border bg-card p-5 shadow-sm">
                <h3 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
                  <UserPlus className="size-4 text-primary" /> Invite to a group
                </h3>
                {groups.length === 0 ? (
                  <p className="text-[12.5px] text-muted-foreground">
                    Create a group first, then invite your classmates here.
                  </p>
                ) : (
                  <>
                    <select
                      value={inviteGroup}
                      onChange={(e) => setInviteGroup(e.target.value)}
                      onFocus={loadContacts}
                      aria-label="Group"
                      className="h-10 w-full rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                    >
                      <option value="">Choose a group…</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.groupName}
                        </option>
                      ))}
                    </select>
                    <select
                      value={inviteUser}
                      onChange={(e) => setInviteUser(e.target.value)}
                      onFocus={loadContacts}
                      aria-label="Person to invite"
                      className="h-10 w-full rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                    >
                      <option value="">Choose a contact…</option>
                      {(contacts ?? []).map((c) => (
                        <option key={c.userId} value={c.userId}>
                          {c.name || 'Contact'}
                          {c.context ? ` — ${c.context}` : ''}
                        </option>
                      ))}
                    </select>
                    <Button
                      onClick={sendInvite}
                      disabled={inviting}
                      className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]"
                    >
                      {inviting ? 'Inviting…' : 'Invite'}
                    </Button>
                    {inviteDone && (
                      <p className="text-[12.5px] font-medium text-primary">
                        Invited — they&apos;ll see the group in their Share page.
                      </p>
                    )}
                    <p className="text-[11.5px] text-muted-foreground">
                      Invites add the person to the group in Learn. No email
                      is sent from here.
                    </p>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </LearnSectionShell>
  );
}
