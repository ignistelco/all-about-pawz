import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  MASTER_TENANT,
  resolveTelemedIdentity,
} from "@/lib/telemedicine/customer"
import {
  listOwnerTelemedNotifications,
  listVetTelemedNotifications,
} from "@/lib/telemedicine/notifications"
import {
  resolvePharmacyActor,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// Telemedicine §20.1 — the telemed parties' notification read face
// (see src/lib/telemedicine/notifications.ts for the census).
//
//   Pet owner → their telemed-scoped rows from customer_notifications
//     (the designed owner inbox; storeExists: true). Empty today —
//     no telemed event writes there yet; the writer seams are named
//     in the lib's header.
//   Vet → their telemedicine SENDS, read from email_messages (every
//     sendEmail leg is recorded there) addressed to the contact email
//     on their linked partner application (storeExists: true). A vet
//     with NO recorded contact email gets storeExists: false — there
//     is no address their notifications could have been sent to, and
//     that is stated rather than faked with an empty inbox.
//   Partner pharmacy → storeExists: false. No notification sends are
//     wired for the pharmacy party yet; stated, not faked.
//   Anyone else → 403 (telemed parties only; staff and sellers have
//     their own notification faces elsewhere).
// ============================================================================

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const identity = await resolveTelemedIdentity(user)
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (vet) {
      const vetFace = await listVetTelemedNotifications(client, vet.id)
      // The no-address state now applies only when there is NOTHING:
      // a vet can hold in-app rows (vet_notifications) without a
      // recorded contact email, and those rows are theirs to see.
      if (!vetFace.email && vetFace.notifications.length === 0) {
        return {
          kind: "no_store" as const,
          party: { type: "vet" as const, name: vet.displayName },
        }
      }
      return {
        kind: "ok" as const,
        party: { type: "vet" as const, name: vet.displayName },
        notifications: vetFace.notifications,
      }
    }
    const pharmacy = await resolvePharmacyActor(client, user.authUserId)
    if (pharmacy) {
      return {
        kind: "no_store" as const,
        party: { type: "pharmacy" as const, name: pharmacy.pharmacyName },
      }
    }
    if (identity && (identity.shopCustomerId || identity.crmCustomerId)) {
      const notifications = await listOwnerTelemedNotifications(
        client,
        MASTER_TENANT(),
        identity.shopCustomerId,
        identity.crmCustomerId,
      )
      return {
        kind: "ok" as const,
        party: { type: "pet_owner" as const },
        notifications,
      }
    }
    return { kind: "not_party" as const }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_party") {
    return NextResponse.json(
      { error: "This account is not a telemedicine party." },
      { status: 403 },
    )
  }
  if (result.kind === "no_store") {
    return NextResponse.json({
      party: result.party,
      storeExists: false,
      notifications: [],
      unreadCount: 0,
    })
  }
  return NextResponse.json({
    party: result.party ?? { type: "pet_owner" },
    storeExists: true,
    notifications: result.notifications,
    unreadCount: result.notifications.filter((n) => !n.readAt).length,
  })
}
