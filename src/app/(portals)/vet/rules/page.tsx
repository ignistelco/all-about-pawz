'use client';

// Telemedicine §16.3 + §6.8 + §21.3 — the verification, substitution,
// controlled-substance, and extra-label/compounding rules, stated
// EXACTLY as the code enforces them (lib/telemedicine/prescriptions.ts,
// fulfillment.ts, regulatory.ts, action-gate.ts). This page grants
// nothing and relaxes nothing: where the code enforces no rule, the
// page says so instead of inventing one.

function Rule({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6 rounded-lg border border-neutral-200 p-4">
      <h2 className="text-sm font-semibold text-neutral-900">{title}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-neutral-700">
        {children}
      </div>
    </section>
  );
}

export default function TelemedRulesPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">
        Verification &amp; prescribing rules
      </h1>
      <p className="mt-1 text-sm text-neutral-500">
        What the platform actually enforces, in plain language. If a rule
        isn&rsquo;t enforced in code, it isn&rsquo;t stated here as if it were.
      </p>

      <Rule title="Verification before dispensing (§16.3)">
        <p>
          Verification is a recorded act by the fulfillment partner: when a
          pharmacist verifies a prescription, the act is written to the
          pharmacy audit log (<em>prescription.fulfillment_verified</em>) and
          the standing verification shows on the fulfillment record.
        </p>
        <p>
          A prescription can be verified while it is <strong>transmitted</strong>{' '}
          or <strong>accepted</strong>. Verifying again doesn&rsquo;t duplicate
          the record — the standing verification is returned. The platform
          enforces <strong>no verify-before-accept ordering</strong>:
          verification is recorded and visible, and the queue does not block
          acceptance on it.
        </p>
      </Rule>

      <Rule title="Substitution (§16.3)">
        <p>
          There is <strong>no substitution mechanism</strong> in this platform:
          no telemedicine store carries a dispensed-as or substituted-with
          field, and no queue action substitutes one product for another.
          Dispense exactly what the prescription says. If a substitution seems
          necessary, stop and contact the prescriber — the prescription itself
          must change, not the dispense.
        </p>
      </Rule>

      <Rule title="Fulfillment progression (§16.4)">
        <p>
          A routed prescription moves <strong>transmitted → accepted →
          shipped → delivered</strong>. Shipping requires a tracking number,
          which is recorded as data — the platform calls no carrier. Delivery
          completes the prescription (status <em>fulfilled</em>). Every step is
          written to the pharmacy audit log with the acting partner&rsquo;s
          identity.
        </p>
        <p>
          Pick-up has no representation in the platform: the fulfillment
          partner ships (overnight courier), and the tracking number is the
          delivery record both the vet and the pet owner read.
        </p>
      </Rule>

      <Rule title="Controlled substances (§6.2)">
        <p>
          A controlled-substance prescription may be{' '}
          <strong>transmitted only to a DEA-verified pharmacy</strong>.
          DEA-verified is read from the partner&rsquo;s onboarding packet: a
          DEA number on file, a DEA number present, and its registration
          unexpired. The gate is enforced at transmission — the only point a
          pharmacy is involved.
        </p>
        <p>
          At authoring, the prescribed-under state&rsquo;s rule (including its
          controlled-substances flag) is shown to the prescriber as data; the
          transmission gate above does not invoke that flag, and authoring
          itself is the veterinarian&rsquo;s clinical act under the
          consult&rsquo;s VCPR.
        </p>
      </Rule>

      <Rule title="Extra-label use & compounding (§6.8 · §21.3)">
        <p>
          Both flags are captured on the prescription at authoring:{' '}
          <em>is_extra_label_use</em> and <em>is_compounded</em> ride the record
          through routing and fulfillment, so every party handling the
          prescription can see them.
        </p>
        <p>
          State posture comes from the state VCPR rules table: compounding is
          allowed in exactly one state (California) and extra-label use in
          none, as those rules are currently recorded. The platform publishes
          no separate FDA-guidance document for either party — this page is
          the statement of what the code gates, and the flags on the
          prescription are the record.
        </p>
      </Rule>

      <Rule title="Who may work the queue (§16.2)">
        <p>
          Queue actions (verify, accept, ship, deliver) require the{' '}
          <em>pharmacy.dispense</em> action permission. It is native to the
          partner&rsquo;s staff accounts and can be revoked per user by an
          admin (Settings → Users); a recorded grant or denial always wins
          over the default. The same gate is enforced by the API, not just
          the buttons.
        </p>
      </Rule>
    </div>
  );
}
