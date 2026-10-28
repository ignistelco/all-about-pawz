import { withPg } from "@/lib/crm/enterprise"
import { getAuthorizationRequestByToken } from "@/lib/telemedicine/vet-authorization"
import RespondForm from "./respond-form"

export const dynamic = "force-dynamic"

// /vet-authorize/[token] — where an off-platform vet lands from the
// authorization email/SMS (Sunny, 2026-10-28). No account, no sign-in:
// the token is the credential. The page shows only what the vet needs
// to answer — the medication and the pet — and the response form while
// the request is open. Once answered (or expired), it says so plainly.
export default async function VetAuthorizePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const info = await withPg((client) => getAuthorizationRequestByToken(client, token)).catch(() => null)

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#fafafa",
        padding: 24,
        fontFamily: "system-ui, sans-serif",
        color: "#171717",
      }}
    >
      <section
        style={{
          background: "#fff",
          border: "1px solid #e5e5e5",
          borderRadius: 16,
          padding: 32,
          maxWidth: 560,
          width: "100%",
        }}
      >
        <p style={{ fontSize: 13, letterSpacing: 1, textTransform: "uppercase", color: "#737373", margin: "0 0 8px" }}>
          All About Pawz — Prescription Authorization
        </p>
        {!info ? (
          <>
            <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>This link isn’t valid</h1>
            <p style={{ fontSize: 16, lineHeight: 1.6 }}>
              We couldn’t find an authorization request for this link. If you received it from us, it may have been
              replaced by a newer one — reply to the most recent email or text from All About Pawz.
            </p>
          </>
        ) : !info.open ? (
          <>
            <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>Already answered</h1>
            <p style={{ fontSize: 16, lineHeight: 1.6 }}>
              The authorization request for <strong>{info.medicationName}</strong>
              {info.petName ? <> for <strong>{info.petName}</strong></> : null} has been recorded as{" "}
              <strong>{info.status}</strong>. Nothing more is needed — thank you.
            </p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>Authorization requested</h1>
            <p style={{ fontSize: 16, lineHeight: 1.6 }}>
              Your client uploaded a prescription for <strong>{info.medicationName}</strong>
              {info.petName ? <> for <strong>{info.petName}</strong></> : null} to All About Pawz and named you as
              the prescribing veterinarian. A pharmacy partner can fill it only with your authorization on record.
            </p>
            <RespondForm token={token} />
          </>
        )}
      </section>
    </main>
  )
}
