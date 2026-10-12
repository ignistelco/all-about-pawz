'use client';

import { useEffect, useState } from 'react';
import { User, Bell, Shield, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

// ============================================================================
// Customer Settings — shell first, backfill later.
//
// Sections: Profile, Notifications, Security. Each section is a card with
// its fields. Save buttons are wired to /api/customer/settings (TODO:
// implement the API route — the shell is here so the IA is complete).
// ============================================================================

export default function CustomerSettingsPage() {
  const [profile, setProfile] = useState({ name: '', email: '', phone: '' });
  const [notifications, setNotifications] = useState({
    orderUpdates: true,
    appointmentReminders: true,
    promotions: false,
    sms: false,
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Load current settings (graceful when API is down)
  useEffect(() => {
    fetch('/api/customer/settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.profile) setProfile(d.profile);
        if (d?.notifications) setNotifications(d.notifications);
      })
      .catch(() => {});
  }, []);

  const saveProfile = async () => {
    setSaving(true);
    try {
      await fetch('/api/customer/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {}
    setSaving(false);
  };

  const saveNotifications = async () => {
    setSaving(true);
    try {
      await fetch('/api/customer/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notifications }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {}
    setSaving(false);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile, notifications, and security.
        </p>
      </div>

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
          </div>
          <div>
            <Label htmlFor="phone">Phone</Label>
            <Input
              id="phone"
              type="tel"
              value={profile.phone}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              placeholder="(555) 123-4567"
            />
          </div>
          <Button onClick={saveProfile} disabled={saving}>
            <Save className="mr-2 size-4" />
            {saved ? 'Saved!' : 'Save profile'}
          </Button>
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
              ['orderUpdates', 'Order updates', 'Get notified when your order ships or is delivered.'],
              ['appointmentReminders', 'Appointment reminders', 'Reminders before grooming and vet visits.'],
              ['promotions', 'Promotions', 'Deals and new product announcements.'],
              ['sms', 'SMS notifications', 'Text messages instead of email for urgent updates.'],
            ] as const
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
          <Button onClick={saveNotifications} disabled={saving}>
            <Save className="mr-2 size-4" />
            {saved ? 'Saved!' : 'Save preferences'}
          </Button>
        </div>
      </section>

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
    </div>
  );
}
