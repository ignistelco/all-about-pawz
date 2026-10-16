'use client';

import { useState } from 'react';
import Link from 'next/link';
import { 
  ChevronDown, 
  ChevronUp, 
  MapPin, 
  Phone, 
  Mail, 
  ArrowUp, 
  Dog, 
  Cat, 
  Package, 
  LayoutGrid, 
  CalendarDays, 
  ShieldCheck 
} from 'lucide-react';
import { BUSINESS } from '@/lib/business';

// Real social media SVG icons
function FacebookIcon() { 
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
      <path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.25h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z"/>
    </svg>
  ); 
}

function InstagramIcon() { 
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
      <path d="M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.43.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.43.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41-.56-.22-.96-.48-1.38-.9-.42-.42-.68-.82-.9-1.38-.16-.43-.36-1.06-.41-2.23C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.43-.16 1.06-.36 2.23-.41C8.42 2.17 8.8 2.16 12 2.16M12 0C8.74 0 8.33.01 7.05.07 5.78.13 4.9.33 4.14.63c-.79.31-1.46.72-2.13 1.39C1.35 2.69.94 3.36.63 4.14.33 4.9.13 5.78.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.06 1.27.26 2.15.56 2.91.31.79.72 1.46 1.39 2.13.67.67 1.34 1.08 2.13 1.39.76.3 1.64.5 2.91.56C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c1.27-.06 2.15-.26 2.91-.56.79-.31 1.46-.72 2.13-1.39.67-.67 1.08-1.34 1.39-2.13.3-.76.5-1.64.56-2.91.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.06-1.27-.26-2.15-.56-2.91-.31-.79-.72-1.46-1.39-2.13C20.31 1.35 19.64.94 18.86.63 18.1.33 17.22.13 15.95.07 14.67.01 14.26 0 12 0z"/>
      <path d="M12 5.84A6.16 6.16 0 1 0 18.16 12 6.16 6.16 0 0 0 12 5.84M12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"/>
      <circle cx="18.41" cy="5.59" r="1.44"/>
    </svg>
  ); 
}

function TikTokIcon() { 
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.83 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 1 0 15.73 16v-3.66a8.16 8.16 0 0 0 4.82 1.55V8.45a4.85 4.85 0 0 1-.96-.1v.34z"/>
    </svg>
  ); 
}

function PinterestIcon() { 
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.08 3.16 9.43 7.63 11.18-.11-.95-.2-2.4.04-3.44.22-.93 1.4-5.94 1.4-5.94s-.36-.72-.36-1.78c0-1.67.97-2.92 2.18-2.92 1.03 0 1.53.77 1.53 1.7 0 1.04-.66 2.59-1 4.03-.28 1.2.6 2.18 1.78 2.18 2.14 0 3.78-2.26 3.78-5.52 0-2.88-2.07-4.9-5.03-4.9-3.43 0-5.44 2.57-5.44 5.23 0 1.04.4 2.15.9 2.75.1.12.11.22.08.34l-.33 1.37c-.05.22-.17.27-.4.16-1.5-.7-2.44-2.88-2.44-4.65 0-3.78 2.75-7.26 7.93-7.26 4.16 0 7.4 2.97 7.4 6.93 0 4.14-2.6 7.47-6.21 7.47-1.21 0-2.35-.63-2.74-1.38l-.75 2.85c-.27 1.04-1 2.35-1.49 3.15A12 12 0 1 0 12 0z"/>
    </svg>
  ); 
}

// Real payment SVG logos
function VisaLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#1A1F71"/>
      <text x="40" y="18" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="bold" fontFamily="Arial">VISA</text>
    </svg>
  ); 
}

function MastercardLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#16161D"/>
      <circle cx="32" cy="13" r="9" fill="#EB001B"/>
      <circle cx="48" cy="13" r="9" fill="#F79E1B"/>
      <path d="M40 6.5a9 9 0 0 0 0 13 9 9 0 0 0 0-13" fill="#FF5F00"/>
    </svg>
  ); 
}

function AmexLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#2E77BB"/>
      <text x="40" y="18" textAnchor="middle" fill="#fff" fontSize="10" fontWeight="bold" fontFamily="Arial">AMEX</text>
    </svg>
  ); 
}

function ApplePayLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#16161D"/>
      <text x="40" y="18" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600" fontFamily="Arial">Pay</text>
    </svg>
  ); 
}

function GooglePayLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#16161D"/>
      <text x="40" y="18" textAnchor="middle" fill="#fff" fontSize="10" fontWeight="600" fontFamily="Arial">G Pay</text>
    </svg>
  ); 
}

function PayPalLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#16161D"/>
      <text x="40" y="18" textAnchor="middle" fill="#009CDE" fontSize="11" fontWeight="bold" fontStyle="italic" fontFamily="Arial">PayPal</text>
    </svg>
  ); 
}

function StripeLogo() { 
  return (
    <svg viewBox="0 0 80 26" className="h-6 w-auto">
      <rect width="80" height="26" rx="4" fill="#635BFF"/>
      <text x="40" y="18" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="bold" fontFamily="Arial">stripe</text>
    </svg>
  ); 
}

// Payment marks, each deep-linked to the network's own terms page
// (URLs verified reachable 2026-10-15). Brand marks keep their own
// network colors — functional third-party marks, never recolored.
const PAYMENT_MARKS: { label: string; termsHref: string; Logo: () => React.ReactNode }[] = [
  { label: "Visa", termsHref: "https://usa.visa.com/legal.html", Logo: VisaLogo },
  { label: "Mastercard", termsHref: "https://mastercard.com/us/en/terms-of-use.html", Logo: MastercardLogo },
  { label: "American Express", termsHref: "https://www.americanexpress.com/icc/website-rules-and-regulations.html", Logo: AmexLogo },
  { label: "PayPal", termsHref: "https://www.paypal.com/us/legalhub/paypal/useragreement-full", Logo: PayPalLogo },
  { label: "Google Pay", termsHref: "https://payments.google.com/payments/apis-secure/u/0/get_legal_document?ldo=0&ldt=buyertos&ldr=us", Logo: GooglePayLogo },
  { label: "Apple Pay", termsHref: "https://www.apple.com/legal/", Logo: ApplePayLogo },
  { label: "Stripe", termsHref: "https://stripe.com/legal/ssa", Logo: StripeLogo },
];

// Pipe divider between items in the legal row
function Pipe() { 
  return <span className="text-orange-700/40 mx-2">|</span>; 
}

// Expandable — FLAT on black canvas, no box/border/container. Pushes content DOWN inline.
// Chevron icons are WHITE and accents are brand orange (NOT black — black is invisible on the
// dark footer background, and black hover text is unreadable).
function Expandable({ label, href, subItems }: { label: string; href?: string; subItems: { label: string; href: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button 
        type="button"
        onClick={() => setOpen(o => !o)} 
        className="flex items-center gap-1 text-base text-neutral-400 hover:text-white transition-colors cursor-pointer"
      >
        <span>{label}</span>
        {open ? <ChevronUp size={14} className="text-white" /> : <ChevronDown size={14} className="text-white" />}
      </button>
      {open && (
        <div className="mt-2 space-y-1">
          {subItems.map(s => (
            <div key={s.href} className="py-1">
              <Link href={s.href} className="text-sm text-neutral-500 hover:text-white transition-colors">
                › {s.label}
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// DropdownBar — INLINE ACCORDION (push down), NOT popup/overlay. No box, no border.
// Flat text on black canvas, just like the Expandable component. Chevron icons
// are WHITE (not black) so they're visible on the dark footer background.
function DropdownBar({ icon: Icon, label, items }: { icon: React.ComponentType<{ className?: string; size?: number }>; label: string; items: { label: string; href: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button 
        type="button"
        onClick={() => setOpen(o => !o)} 
        className="flex items-center gap-1.5 text-sm font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
      >
        <Icon size={14} className="text-white" /> 
        <span>{label}</span>
        {open ? <ChevronUp size={12} className="text-white" /> : <ChevronDown size={12} className="text-white" />}
      </button>
      {open && (
        <div className="mt-2 space-y-1">
          {items.map(item => (
            <Link 
              key={item.href} 
              href={item.href} 
              onClick={() => setOpen(false)} 
              className="block py-1 text-sm text-neutral-500 hover:text-white whitespace-nowrap transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="bg-black text-white w-full border-t border-neutral-900 font-sans">
      <div className="w-full px-8 lg:px-12">
        {/* ===== TIER 1: 6-COLUMN GRID WITH VERTICAL DIVIDING LINES BETWEEN COLUMNS =====
            Brand · Customer Care · Services · Education · Partners · Corporate */}
        <div className="grid grid-cols-2 lg:grid-cols-6 items-start gap-0 py-16">
          {/* Column 1: Brand */}
          <div className="px-6 border-r border-orange-600/15">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img 
              src="/seopages/brand/footer-logo.png" 
              alt="All About Pawz — Luxury Pet Grooming, Memphis, TN" 
              width={1021} 
              height={729} 
              className="h-16 w-auto" 
            />
            <p className="mt-3 text-sm font-bold tracking-[0.15em] text-orange-600">LUXURY PET GROOMING</p>
            <p className="mt-3 text-sm leading-relaxed text-neutral-400">Premium grooming, wellness and care for your beloved pets. Because they deserve the very best.</p>
            <div className="mt-5 space-y-2 text-sm text-neutral-400">
              <p className="flex items-center gap-2">
                <MapPin size={14} className="text-orange-600" /> {BUSINESS.address.street}, {BUSINESS.address.city}, {BUSINESS.address.region} {BUSINESS.address.postalCode}
              </p>
              <p className="flex items-center gap-2">
                <Phone size={14} className="text-orange-600" /> <a href={`tel:${BUSINESS.phone}`} className="hover:text-orange-600">{BUSINESS.phoneDisplay}</a>
              </p>
              <p className="flex items-center gap-2">
                <Mail size={14} className="text-orange-600" /> <a href={`mailto:${BUSINESS.email}`} className="hover:text-orange-600">{BUSINESS.email}</a>
              </p>
            </div>
            <div className="mt-5 flex items-center gap-4">
              <a href="https://www.facebook.com/allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on Facebook" className="text-neutral-400 hover:text-orange-600"><FacebookIcon /></a>
              <a href="https://www.instagram.com/allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on Instagram" className="text-neutral-400 hover:text-orange-600"><InstagramIcon /></a>
              <a href="https://www.tiktok.com/@allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on TikTok" className="text-neutral-400 hover:text-orange-600"><TikTokIcon /></a>
              <a href="https://www.pinterest.com/allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on Pinterest" className="text-neutral-400 hover:text-orange-600"><PinterestIcon /></a>
            </div>
          </div>

          {/* Column 2: Customer Care */}
          <div className="px-6 border-r border-orange-600/15">
            <h3 className="font-display text-[17px] font-bold tracking-[0.06em] text-orange-600">CUSTOMER CARE</h3>
            <div className="mt-4 space-y-3">
              <Link href="/policies/refunds-returns" className="block text-base text-neutral-400 hover:text-orange-600">Returns</Link>
              <Link href="/policies/shipping-delivery" className="block text-base text-neutral-400 hover:text-orange-600">Shipping Info</Link>
              <Link href="/account" className="block text-base text-neutral-400 hover:text-orange-600">Order Lookup</Link>
              <Link href="/faq#recalls" className="block text-base text-neutral-400 hover:text-orange-600">Recalls</Link>
              <Link href="/docs/help/contact/contact-us" className="block text-base text-neutral-400 hover:text-orange-600">Store Locator</Link>
              <Expandable label="Help" href="/docs" subItems={[
                { label: "Contact Us", href: "/docs/help/contact/contact-us" },
                { label: "Website Accessibility Policy", href: "/docs/help/accessibility/website-accessibility" },
              ]} />
            </div>
          </div>

          {/* Column 3: Services */}
          <div className="px-6 border-r border-orange-600/15">
            <h3 className="font-display text-[17px] font-bold tracking-[0.06em] text-orange-600">SERVICES</h3>
            <div className="mt-4 space-y-3">
              <Link href="/customer/subscriptions" className="block text-base text-neutral-400 hover:text-orange-600">Subscription Perks</Link>
              <Link href="/services" className="block text-base text-neutral-400 hover:text-orange-600">Dog Grooming</Link>
            </div>
          </div>

          {/* Column 4: Education — Pawzsly U paired with the Learning Center */}
          <div className="px-6 border-r border-orange-600/15">
            <h3 className="font-display text-[17px] font-bold tracking-[0.06em] text-orange-600">EDUCATION</h3>
            <div className="mt-4 space-y-3">
              <Expandable label="Learning Academy" href="/learn" subItems={[
                { label: "Animal Behavior Technician", href: "/learn/courses/animal-behavior-technician" },
                { label: "Animal Care Assistant", href: "/learn/courses/animal-care-assistant" },
                { label: "Equine Nursing Technicians", href: "/learn/courses/equine-nursing-technicians" },
                { label: "Felines & Health", href: "/learn/courses/felines-and-health" },
                { label: "Pet Grooming", href: "/learn/courses/pet-grooming" },
                { label: "Grooming Salon Practice Management", href: "/learn/courses/grooming-salon-practice-management" },
                { label: "Professional Trainer", href: "/learn/courses/professional-trainer" },
                { label: "Pre-Veterinary Medicine", href: "/learn/courses/pre-veterinary-medicine" },
                { label: "Veterinary Assistant", href: "/learn/courses/veterinary-assistant" },
                { label: "Veterinary Practice Management", href: "/learn/courses/veterinary-practice-management" },
                { label: "Veterinary Pathology Technician", href: "/learn/courses/veterinary-pathology-technician" },
                { label: "Veterinary Surgical Technician", href: "/learn/courses/veterinary-surgical-technician" },
                { label: "Veterinary Technician", href: "/learn/courses/veterinary-technician" },
                { label: "Veterinary Technology", href: "/learn/courses/veterinary-technology" },
                { label: "Zookeeper Assistant", href: "/learn/courses/zookeeper-assistant" },
              ]} />
              <Link href="/pawzsly-u" className="block text-base text-neutral-400 hover:text-orange-600">Pawzsly U</Link>
              <Expandable label="Pet Education Center" href="/pet-education" subItems={[
                { label: "Articles By Pets", href: "/pet-education/articles" },
                { label: "Pet Care Sheets", href: "/pet-education/care-sheets" },
                { label: "SEO Pet Care Library (167+ Guides)", href: "/guides" },
              ]} />
            </div>
          </div>

          {/* Column 5: Partners — every partner type */}
          <div className="px-6 border-r border-orange-600/15">
            <h3 className="font-display text-[17px] font-bold tracking-[0.06em] text-orange-600">PARTNERS</h3>
            <div className="mt-4 space-y-3">
              <Link href="/veterinary-partners" className="block text-base text-neutral-400 hover:text-orange-600">Veterinary Partners</Link>
              <Link href="/partners/grooming" className="block text-base text-neutral-400 hover:text-orange-600">Grooming Partners &amp; Franchises</Link>
              <Link href="/partners/pharmacy" className="block text-base text-neutral-400 hover:text-orange-600">Pharmacy Partners</Link>
              <Link href="/partners" className="block text-base text-neutral-400 hover:text-orange-600">Partner With Us</Link>
              <Link href="/pet-insurance" className="block text-base text-neutral-400 hover:text-orange-600">Pet Insurance</Link>
            </div>
          </div>

          {/* Column 6: Corporate — no right border */}
          <div className="px-6">
            <h3 className="font-display text-[17px] font-bold tracking-[0.06em] text-orange-600">CORPORATE</h3>
            <div className="mt-4 space-y-3">
              <Expandable label="About Us" href="/about" subItems={[
                { label: "Code of Ethics", href: "/about#code-of-ethics" },
              ]} />
              <Expandable label="Sellers" href="/seller" subItems={[
                { label: "Seller Program", href: "/seller" },
              ]} />
              <Link href="/gift-cards" className="block text-base text-neutral-400 hover:text-orange-600">Gift Cards</Link>
              <Link href="/offers" className="block text-base text-neutral-400 hover:text-orange-600">Coupons and Promos</Link>
              <Link href="/docs/help/contact/contact-us" className="block text-base text-neutral-400 hover:text-orange-600">Investors</Link>
              <Link href="/policies/sustainability" className="block text-base text-neutral-400 hover:text-orange-600">Sustainability</Link>
              <Link href="/docs" className="block text-base text-neutral-400 hover:text-orange-600">Help Center</Link>
              <Link href="/feedback" className="block text-base text-neutral-400 hover:text-orange-600">Feedback</Link>
              <Link href="/docs/help/contact/contact-us" className="block text-base text-neutral-400 hover:text-orange-600">Advertise with Us</Link>
              <Link href="/policies" className="block text-base text-neutral-400 hover:text-orange-600">Policies</Link>
            </div>
          </div>
        </div>

        {/* ===== TIER 2: SECONDARY NAV BAR =====
            The old text-link row (Pricing / Services / Contact / Our Process)
            is REMOVED per owner spec. What remains: Shop, Booking, Serving,
            Policies — groups separated by TALL VERTICAL LINES.
            Expandable sections push DOWN within their column. No box/border
            around expanded content — flat on black canvas. */}
        <div className="mt-10 flex flex-wrap items-start justify-evenly border-t border-orange-600/15 pt-8 pb-10 gap-6">
          {/* Group 1: Pet type nav — /shop leads: it is the shop root
              (parent of Dog/Cat/Collections). */}
          <div className="flex items-center gap-3">
            <Link href="/shop" className="text-sm font-semibold text-neutral-400 hover:text-orange-600">/shop</Link>
            <Link href="/shop/dog" className="flex items-center gap-1 text-sm font-semibold text-neutral-400 hover:text-orange-600"><Dog size={14} className="text-orange-600" /> Dog</Link>
            <Link href="/shop/cat" className="flex items-center gap-1 text-sm font-semibold text-neutral-400 hover:text-orange-600"><Cat size={14} className="text-orange-600" /> Cat</Link>
            <Link href="/shop" className="flex items-center gap-1 text-sm font-semibold text-neutral-400 hover:text-orange-600"><Package size={14} className="text-orange-600" /> Product</Link>
            <Link href="/shop/collections" className="flex items-center gap-1 text-sm font-semibold text-neutral-400 hover:text-orange-600"><LayoutGrid size={14} className="text-orange-600" /> Collections</Link>
            <Link href="/shop/collections/pets-in-the-classroom" className="text-sm font-semibold text-neutral-400 hover:text-orange-600">Pets in the Classroom</Link>
          </div>

          {/* Group 2: Booking — tall vertical line on left, expands DOWN */}
          <div className="border-l border-orange-600/30 pl-6">
            <DropdownBar icon={CalendarDays} label="Booking" items={[
              { label: "Booking Overview", href: "/book" },
              { label: "Book Appointment", href: "/book/appointment" },
              { label: "Free Consultation", href: "/book/consultation" },
            ]} />
          </div>

          {/* Group 3: Serving — tall vertical line on left, expands DOWN */}
          <div className="border-l border-orange-600/30 pl-6">
            <DropdownBar icon={MapPin} label="Serving" items={[
              { label: "Dog Grooming in Arlington, TN", href: "/grooming/arlington-tn" },
              { label: "Dog Grooming in Bartlett, TN", href: "/grooming/bartlett-tn" },
              { label: "Dog Grooming in Collierville, TN", href: "/grooming/collierville-tn" },
              { label: "Dog Grooming in Memphis, TN", href: "/grooming/memphis-tn" },
              { label: "Dog Grooming in Millington, TN", href: "/grooming/millington-tn" },
              { label: "Dog Grooming in Shelby County, TN", href: "/grooming/shelby-county-tn" },
            ]} />
          </div>

          {/* Group 4: Policies — tall vertical line on left, expands DOWN */}
          <div className="border-l border-orange-600/30 pl-6">
            <DropdownBar icon={ShieldCheck} label="Policies" items={[
              { label: "All Policies", href: "/policies" },
              { label: "Cancellations", href: "/policies/cancellations" },
              { label: "Late Arrivals", href: "/policies/late-arrivals" },
              { label: "Matted Coats", href: "/policies/matted-coats" },
              { label: "Privacy Policy", href: "/policies/privacy-policy" },
              { label: "Refunds & Returns", href: "/policies/refunds-returns" },
              { label: "Shipping & Delivery", href: "/policies/shipping-delivery" },
              { label: "Terms of Service", href: "/policies/terms-of-service" },
              { label: "Terms of Use", href: "/policies/terms-of-use" },
              { label: "Your Privacy Choices", href: "/policies/privacy-policy#choices" },
              { label: "Vaccinations", href: "/policies/vaccinations" },
            ]} />
          </div>
        </div>

        {/* ===== TIER 3: COPYRIGHT + LEGAL (Sitemap · Brand Opt-Out, quietly)
              + PAYMENT MARKS (each deep-links to the network's terms) + SCROLL TOP ===== */}
        <div className="flex flex-col items-center justify-between gap-6 border-t border-orange-600/15 py-10 sm:flex-row">
          <div className="flex items-center gap-3">
            <p className="text-sm text-neutral-400">© {new Date().getFullYear()} {BUSINESS.legalName}. All rights reserved.</p>
            <span className="text-orange-700/40">|</span>
            <Link href="/sitemap" className="text-sm text-neutral-400 hover:text-orange-600">Sitemap</Link>
            <Pipe />
            <Link href="/brand-opt-out" className="text-sm text-neutral-500 hover:text-orange-600">Brand Opt-Out</Link>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {PAYMENT_MARKS.map(({ label, termsHref, Logo }) => (
              <a key={label} href={termsHref} target="_blank" rel="noopener noreferrer" aria-label={`${label} — terms and conditions`} className="transition-opacity hover:opacity-80">
                <Logo />
              </a>
            ))}
            <button 
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} 
              aria-label="Scroll to top"
              className="flex h-9 w-9 items-center justify-center rounded border border-orange-700/50 text-orange-600 hover:border-orange-700 hover:bg-orange-700 hover:text-white cursor-pointer transition-colors"
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}

export const Footer = SiteFooter;
