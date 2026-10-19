'use client';

// Support — the customer center's support home (Sunny, 2026-10-13):
// one place to (1) write to the shop team and read replies — the real
// crm_messages thread the admin customer profile reads, (2) jump into
// the Help Center (/docs, Domain 3), and (3) reach the shop by phone,
// email, or in person.
//
// HONEST MODEL: this is an asynchronous inbox, NOT live chat. There is
// no "agent online" state and no response-time promise — the shop team
// replies in this same thread, and a portal notification lands in the
// bell when a staff reply is written to the thread.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BookOpen, Clock, LifeBuoy, Mail, MapPin, Phone } from 'lucide-react';
import { SupportThread } from '@/components/pawz/customer/support-thread';
import { PrivacyRequests } from '@/components/pawz/customer/privacy-requests';

interface HelpSection {
  number: string;
  title: string;
  slug: string;
  description: string | null;
}

interface ShopLocation {
  name: string;
  address: string;
}

function formatAddress(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') {
    const a = raw as Record<string, unknown>;
    const line = [a.line1, a.line2].filter(Boolean).join(', ');
    const cityState = [a.city, a.state].filter(Boolean).join(', ');
    const tail = [cityState, a.postal_code].filter(Boolean).join(' ');
    return [line, tail].filter(Boolean).join(', ');
  }
  return '';
}

function prettyPhone(raw: string): string {
  const m = raw.replace(/\D/g, '').match(/^1?(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : raw;
}

export default function CustomerSupportPage() {
  const [sections, setSections] = useState<HelpSection[]>([]);
  const [location, setLocation] = useState<ShopLocation | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  // Help Center topics — the live Domain 3 (Help) table of contents.
  useEffect(() => {
    let live = true;
    fetch('/api/docs/sections?domain=help', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        const rows = (Array.isArray(j.data) ? j.data : []).filter(
          (s: HelpSection & { parent_id?: string | null }) => !s.parent_id,
        );
        setSections(rows);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Real contact facts — the tenant's own location row and published
  // settings (never hardcoded copies that can drift from the shop's data).
  useEffect(() => {
    let live = true;
    fetch('/api/locations', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        const first = (Array.isArray(j.locations) ? j.locations : [])[0];
        if (first) {
          setLocation({ name: String(first.name || ''), address: formatAddress(first.address) });
        }
      })
      .catch(() => {});
    fetch('/api/cms/settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        if (j && typeof j.phone === 'string' && j.phone.trim()) setPhone(j.phone.trim());
        if (j && typeof j.email === 'string' && j.email.trim()) setEmail(j.email.trim());
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const telHref = phone ? `tel:+1${phone.replace(/\D/g, '').replace(/^1/, '')}` : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <LifeBuoy className="size-6 text-primary" /> Support
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1 max-w-2xl">
          Write to the All About Pawz team here — about a groom, a booking, an order, or anything else.
          This inbox isn&apos;t live chat: the shop team reads every message and replies in this same
          conversation, and you&apos;ll see a notification in the bell at the top of your portal when
          we&apos;ve answered.
        </p>
      </div>

      <SupportThread />

      <PrivacyRequests />

      {/* Portal Guides: the customer-portal how-tos live HERE, inside the
          portal where support lives (the owner's separation — never public). */}
      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
          <BookOpen className="size-4 text-primary" /> Portal Guides
        </h2>
        <p className="text-[13px] text-muted-foreground mt-1">
          How-to guides for this portal: orders and deliveries, appointments, pets,
          memberships, invoices and account settings.
        </p>
        <Link
          href="/customer/support/docs"
          className="inline-flex items-center gap-1.5 mt-4 px-4 py-2 rounded-lg border border-border text-[13px] font-semibold text-foreground hover:bg-muted cursor-pointer"
        >
          <BookOpen className="size-4" /> Browse the guides
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Help Center — public shopping and order guides. */}
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
            <BookOpen className="size-4 text-primary" /> Help Center
          </h2>
          <p className="text-[13px] text-muted-foreground mt-1">
            Public guides and policies: shopping, orders, deliveries and returns.
          </p>
          {sections.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {sections.map((s) => (
                <li key={s.slug}>
                  <Link href="/docs/help" className="text-[13px] text-primary hover:underline">
                    {s.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/docs/help"
            className="inline-flex items-center gap-1.5 mt-4 px-4 py-2 rounded-lg border border-border text-[13px] font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <BookOpen className="size-4" /> Open the Help Center
          </Link>
        </div>

        {/* Contact the shop — the tenant's real location + published phone/email. */}
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
            <Phone className="size-4 text-primary" /> Contact the shop
          </h2>
          <p className="text-[13px] text-muted-foreground mt-1">
            Rather talk to a person? Call us, email us, or stop by.
          </p>
          <div className="mt-3 space-y-2.5 text-[13px] text-foreground">
            {location && (
              <p className="flex items-start gap-2">
                <MapPin className="size-4 text-muted-foreground mt-0.5 shrink-0" />
                <span>
                  {location.name}
                  {location.address && (
                    <>
                      <br />
                      <span className="text-muted-foreground">{location.address}</span>
                    </>
                  )}
                </span>
              </p>
            )}
            {phone && telHref && (
              <p className="flex items-center gap-2">
                <Phone className="size-4 text-muted-foreground shrink-0" />
                <a href={telHref} className="text-primary hover:underline">
                  {prettyPhone(phone)}
                </a>
              </p>
            )}
            {email && (
              <p className="flex items-center gap-2">
                <Mail className="size-4 text-muted-foreground shrink-0" />
                <a href={`mailto:${email}`} className="text-primary hover:underline">
                  {email}
                </a>
              </p>
            )}
            <p className="flex items-start gap-2 text-muted-foreground">
              <Clock className="size-4 mt-0.5 shrink-0" />
              <span>
                Support messages are answered by the shop team from this inbox — write any time,
                and we&apos;ll reply here.
              </span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
