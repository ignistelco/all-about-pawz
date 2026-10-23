'use client';

import { useEffect, useState } from 'react';
import { User, Bell, Shield, Save, Repeat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { PortalThemeSetting } from '@/components/pawz/settings/PortalThemeSetting';
import PrivacyAppealsSection from '@/components/pawz/customer/privacy-appeals';

// ============================================================================
// Customer Settings — wired to the real account endpoints:
//   Profile        GET/PATCH /api/customer/account (name + phone; the
//                  sign-in email changes through the same PATCH's email
//                  leg — Supabase Auth + the CRM record + a re-signed
//                  session, §6.3.6)
//   Notifications  GET/PATCH /api/customer/preferences (the four real
//                  opt-in columns on the customer record)
//   Appearance     the shared PortalThemeSetting (GET/PUT
//                  /api/account/theme — the user's band + sidebar color)
//   Security       sign-out; password changes go through the sign-in
//                  page's recovery flow.
// "Saved" shows only when the server confirms; failures surface.
// ============================================================================

interface Comms {
  transactionalEmail: boolean;
  transactionalSms: boolean;
  marketingEmail: boolean;
  marketingSms: boolean;
}

export default function CustomerSettingsPage() {
  const [profile, setProfile] = useState({ name: '', email: '', phone: '', dateOfBirth: '', preferredLanguage: '' });
  const [notifications, setNotifications] = useState<Comms>({
    transactionalEmail: true,
    transactionalSms: false,
    marketingEmail: false,
    marketingSms: false,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingNotifs, setSavingNotifs] = useState(false);
  const [notifsSaved, setNotifsSaved] = useState(false);
  const [notifsError, setNotifsError] = useState<string | null>(null);
  const [emailOnFile, setEmailOnFile] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);
  const [emailNote, setEmailNote] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [acctRes, prefRes] = await Promise.all([
          fetch('/api/customer/account', { cache: 'no-store' }),
          fetch('/api/customer/preferences', { cache: 'no-store' }),
        ]);
        const acct = await acctRes.json().catch(() => ({}));
        if (!acctRes.ok) throw new Error(acct.error || 'Could not load your account');
        // Identity fields live on acct.profile (crm_customers);
        // acct.account is the commerce record and has none of them —
        // reading it left this form permanently blank (census fix
        // 2026-10-23).
        const a = acct.profile;
        setProfile({
          name: [a.firstName, a.lastName].filter(Boolean).join(' ').trim(),
          email: a.email || '',
          phone: a.phone || '',
          dateOfBirth: a.dateOfBirth || '',
          preferredLanguage: a.preferredLanguage || '',
        });
        setEmailOnFile(a.email || '');
        const prefs = await prefRes.json().catch(() => ({}));
        if (prefRes.ok && prefs.comms) setNotifications(prefs.comms);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Could not load your settings');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const saveProfile = async () => {
    setSavingProfile(true);
    setProfileSaved(false);
    setProfileError(null);
    try {
      const parts = profile.name.trim().split(/\s+/).filter(Boolean);
      const firstName = parts[0] || '';
      const lastName = parts.slice(1).join(' ');
      const res = await fetch('/api/customer/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName,
          lastName,
          phone: profile.phone,
          dateOfBirth: profile.dateOfBirth || undefined,
          preferredLanguage: profile.preferredLanguage || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save your profile');
      setProfileSaved(true);
    } catch (e) {
      setProfileError(e instanceof Error ? e.message : 'Could not save your profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const changeEmail = async () => {
    setChangingEmail(true);
    setEmailNote(null);
    setEmailError(null);
    try {
      const res = await fetch('/api/customer/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: profile.email.trim() }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not change your email');
      setEmailOnFile(profile.email.trim().toLowerCase());
      setEmailNote(`Your sign-in email is now ${profile.email.trim().toLowerCase()} — use it next time you sign in.`);
    } catch (e) {
      setEmailError(e instanceof Error ? e.message : 'Could not change your email');
    } finally {
      setChangingEmail(false);
    }
  };

  const saveNotifications = async () => {
    setSavingNotifs(true);
    setNotifsSaved(false);
    setNotifsError(null);
    try {
      const res = await fetch('/api/customer/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comms: notifications }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save your preferences');
      setNotifsSaved(true);
    } catch (e) {
      setNotifsError(e instanceof Error ? e.message : 'Could not save your preferences');
    } finally {
      setSavingNotifs(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile, notifications, and security.
        </p>
      </div>
      {loading && <p className="text-sm text-muted-foreground">Loading your settings…</p>}
      {loadError && <p className="text-sm text-destructive">{loadError}</p>}

      {/* Profile */}
      <section className="rounded-lg border bg-card p-6">
        <div className="mb-4 flex items-center gap-2">
          <User className="size-5" />
          <h2 className="text-lg font-semibold">Profile</h2>
        </div>
        <div className="space-y-4">
          <div>
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              value={profile.name}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              placeholder="Your name"
            />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              placeholder="you@example.com"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Your email is your sign-in — changing it updates your login and where your
              receipts and reminders go.
            </p>
            {profile.email.trim().toLowerCase() !== emailOnFile.toLowerCase() && (
              <div className="mt-2 flex items-center gap-3">
                <Button type="button" variant="outline" onClick={changeEmail} disabled={changingEmail || loading}>
                  {changingEmail ? 'Changing…' : 'Change email'}
                </Button>
              </div>
            )}
            {emailNote && <p className="text-xs text-emerald-700 mt-1">{emailNote}</p>}
            {emailError && <p className="text-xs text-destructive mt-1">{emailError}</p>}
          </div>
          <div>
            <Label htmlFor="phone">Phone</Label>
            <Input
              id="phone"
              type="tel"
              value={profile.phone}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              placeholder="(901) 555-0100"
            />
          </div>
          <div>
            <Label htmlFor="dateOfBirth">Date of birth</Label>
            <Input
              id="dateOfBirth"
              type="date"
              value={profile.dateOfBirth}
              onChange={(e) => setProfile({ ...profile, dateOfBirth: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="preferredLanguage">Preferred language</Label>
            <Input
              id="preferredLanguage"
              value={profile.preferredLanguage}
              onChange={(e) => setProfile({ ...profile, preferredLanguage: e.target.value })}
              placeholder="English"
            />
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={saveProfile} disabled={savingProfile || loading}>
              <Save className="mr-2 size-4" />
              {profileSaved ? 'Saved!' : 'Save profile'}
            </Button>
            {profileError && <span className="text-sm text-destructive">{profileError}</span>}
          </div>
        </div>
      </section>

      {/* Notifications */}
      <section className="rounded-lg border bg-card p-6">
        <div className="mb-4 flex items-center gap-2">
          <Bell className="size-5" />
          <h2 className="text-lg font-semibold">Notifications</h2>
        </div>
        <div className="space-y-4">
          {(
            [
              ['transactionalEmail', 'Order & appointment emails', 'Confirmations, reminders, receipts, and shipping updates.'],
              ['transactionalSms', 'Appointment reminders by text', 'The same reminders as a text message.'],
              ['marketingEmail', 'Promotions by email', 'Deals and new product announcements.'],
              ['marketingSms', 'Promotions by text', 'Occasional offers by SMS.'],
            ] as [keyof Comms, string, string][]
          ).map(([key, label, desc]) => (
            <div key={key} className="flex items-center justify-between">
              <div>
                <p className="font-medium">{label}</p>
                <p className="text-sm text-muted-foreground">{desc}</p>
              </div>
              <Switch
                checked={notifications[key]}
                onCheckedChange={(v) => setNotifications({ ...notifications, [key]: v })}
              />
            </div>
          ))}
          <div className="flex items-center gap-3">
            <Button onClick={saveNotifications} disabled={savingNotifs || loading}>
              <Save className="mr-2 size-4" />
              {notifsSaved ? 'Saved!' : 'Save preferences'}
            </Button>
            {notifsError && <span className="text-sm text-destructive">{notifsError}</span>}
          </div>
        </div>
      </section>

      {/* Appearance — the shared per-user portal theme (band + sidebar) */}
      <PortalThemeSetting />

      {/* Security */}
      <section className="rounded-lg border bg-card p-6">
        <div className="mb-4 flex items-center gap-2">
          <Shield className="size-5" />
          <h2 className="text-lg font-semibold">Security</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          To change your password or manage sign-in methods, use the account
          recovery flow from the sign-in page.
        </p>
        <Button variant="outline" className="mt-4" asChild>
          <a href="/api/auth/logout">Sign out of all devices</a>
        </Button>
      </section>

      {/* My Subscriptions — the platform subscription system lives in
          My Account for every user type (Sunny, 2026-10-14). */}
      <section className="rounded-lg border bg-card p-6">
        <div className="mb-4 flex items-center gap-2">
          <Repeat className="size-5" />
          <h2 className="text-lg font-semibold">My Subscriptions</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Platform subscriptions — shipping services, AI services, gift cards,
          and the All About Pawz subscription — live in your account.
        </p>
        <Button variant="outline" className="mt-4" asChild>
          <a href="/customer/subscriptions">View my subscriptions</a>
        </Button>
      </section>

      {/* Privacy appeals (Admin tree F2) — contest a privacy request's outcome */}
      <PrivacyAppealsSection />
    </div>
  );
}
