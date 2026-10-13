import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

// ============================================================================
// GET /api/admin/crm/pets/profiles — the admin Pets page's real data source.
//
// One row per crm_pets record for the tenant, shaped for the PetsView cards:
//   - owner name      ← crm_customers via primary_customer_id
//   - breed/weight/age ← crm_pets first, falling back to the linked shop
//     `dogs` row (source_pet_id) — the CRM record is the projection of the
//     booking-side dog, and some fields only ever landed on one side
//   - vaccinationStatus ← rolled up from crm_pet_vaccinations rows:
//     any expired → 'Expired'; any expiring within 30 days → 'Expiring Soon';
//     any current/waived → 'Up to date'; NO rows at all → 'No record'
//     (an honest state — never an invented "Up to date")
//   - lastGroomDate   ← most recent COMPLETED crm_appointments for the pet
// The generic /api/admin/crm/pets list stays untouched for its other
// consumers (quick-action pet pickers read raw rows from it).
// ============================================================================

type VaxStatus = "Up to date" | "Expiring Soon" | "Expired" | "No record";

function ageLabel(dob: string | null, approxYears: number | null, dogAge: string | null): string {
  if (dob) {
    const born = new Date(`${String(dob).slice(0, 10)}T12:00:00`);
    if (!Number.isNaN(born.getTime())) {
      const now = new Date();
      let years = now.getFullYear() - born.getFullYear();
      let months = now.getMonth() - born.getMonth();
      if (now.getDate() < born.getDate()) months -= 1;
      if (months < 0) { years -= 1; months += 12; }
      if (years >= 1) return `${years} year${years === 1 ? "" : "s"}`;
      return `${Math.max(0, months)} month${months === 1 ? "" : "s"}`;
    }
  }
  if (approxYears != null && Number.isFinite(approxYears) && approxYears > 0) {
    const n = Math.round(approxYears * 10) / 10;
    return `≈ ${Number.isInteger(n) ? String(Math.trunc(n)) : String(n)} years`;
  }
  if (dogAge && String(dogAge).trim()) return String(dogAge).trim();
  return "—";
}

function weightLabel(weight: number | null, unit: string | null, dogWeightLbs: string | null): string {
  if (weight != null && Number.isFinite(weight) && weight > 0) {
    const n = Math.round(weight * 10) / 10;
    const u = (unit || "lb").trim();
    return `${Number.isInteger(n) ? String(Math.trunc(n)) : String(n)} ${u === "lb" ? "lbs" : u}`;
  }
  if (dogWeightLbs && String(dogWeightLbs).trim()) return `${String(dogWeightLbs).trim()} lbs`;
  return "—";
}

function vaxStatus(total: number, expired: number, expiring: number, ok: number): VaxStatus {
  if (!total) return "No record";
  if (expired > 0) return "Expired";
  if (expiring > 0) return "Expiring Soon";
  if (ok > 0) return "Up to date";
  return "No record";
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("customers", "read"); if (gate) return gate;
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const r = await client.query(
      `SELECT p.id::text AS id, p.name, p.breed, p.species,
              p.date_of_birth::text AS dob, p.approximate_age_years::float8 AS approx_age,
              p.weight::float8 AS weight, p.weight_unit,
              p.permanent_alert, p.medical_notes, p.service_notes, p.behavioral_notes, p.handling_notes,
              d."breedName" AS dog_breed_name, d.breed AS dog_breed,
              d."weightLbs" AS dog_weight_lbs, d."birthDate" AS dog_birth_date, d.age AS dog_age,
              c.first_name AS owner_first, c.last_name AS owner_last,
              s.display_name AS groomer_name,
              (SELECT count(*)::int FROM public.crm_pet_vaccinations v
                WHERE v.tenant_id = p.tenant_id AND v.pet_id = p.id) AS vax_total,
              (SELECT count(*)::int FROM public.crm_pet_vaccinations v
                WHERE v.tenant_id = p.tenant_id AND v.pet_id = p.id
                  AND (v.status = 'expired'
                       OR (v.status = 'current' AND v.expires_on IS NOT NULL AND v.expires_on < CURRENT_DATE))) AS vax_expired,
              (SELECT count(*)::int FROM public.crm_pet_vaccinations v
                WHERE v.tenant_id = p.tenant_id AND v.pet_id = p.id
                  AND v.status = 'current' AND v.expires_on IS NOT NULL
                  AND v.expires_on >= CURRENT_DATE AND v.expires_on <= CURRENT_DATE + 30) AS vax_expiring,
              (SELECT count(*)::int FROM public.crm_pet_vaccinations v
                WHERE v.tenant_id = p.tenant_id AND v.pet_id = p.id
                  AND (v.status = 'waived'
                       OR (v.status = 'current' AND (v.expires_on IS NULL OR v.expires_on > CURRENT_DATE + 30)))) AS vax_ok,
              (SELECT max(a.starts_at) FROM public.crm_appointments a
                 JOIN public.crm_appointment_pets ap ON ap.appointment_id = a.id
                WHERE ap.pet_id = p.id AND a.tenant_id = p.tenant_id AND a.status = 'completed') AS last_groom_at
         FROM public.crm_pets p
         LEFT JOIN public.dogs d ON d.id = p.source_pet_id
         LEFT JOIN public.crm_customers c ON c.id = p.primary_customer_id AND c.tenant_id = p.tenant_id
         LEFT JOIN public.crm_staff s ON s.id = p.preferred_groomer_id AND s.tenant_id = p.tenant_id
        WHERE p.tenant_id = $1
        ORDER BY p.name ASC`,
      [tenant],
    );

    const pets = r.rows.map((row: any) => {
      const notes = [row.permanent_alert, row.medical_notes, row.service_notes, row.behavioral_notes, row.handling_notes]
        .map((v: any) => (v == null ? "" : String(v).trim()))
        .find((v: string) => v.length > 0);
      return {
        id: String(row.id),
        name: row.name ?? "—",
        breed: row.breed || row.dog_breed_name || row.dog_breed || "—",
        age: ageLabel(row.dob || row.dog_birth_date, row.approx_age != null ? Number(row.approx_age) : null, row.dog_age),
        weight: weightLabel(row.weight != null ? Number(row.weight) : null, row.weight_unit, row.dog_weight_lbs),
        ownerName: [row.owner_first, row.owner_last].filter(Boolean).join(" ").trim() || "—",
        // No per-pet emoji exists in real data — the view renders a paw icon.
        emoji: "",
        vaccinationStatus: vaxStatus(Number(row.vax_total || 0), Number(row.vax_expired || 0), Number(row.vax_expiring || 0), Number(row.vax_ok || 0)),
        specialNotes: notes || "No notes on file.",
        lastGroomDate: row.last_groom_at
          ? new Date(row.last_groom_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
          : "—",
        preferredGroomer: row.groomer_name || undefined,
      };
    });

    return NextResponse.json({ pets, total: pets.length });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
