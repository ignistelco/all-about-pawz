import { permanentRedirect } from "next/navigation"

// /go-live — the Go Live & Discover face is the Partner Directory and
// lives at /partners/directory (owner ruling 2026-10-20: the discovery
// page IS the partner directory; partner_discovery.html and
// go_live_seller_vet_groomer_discovery.html are the same file). This
// route redirects there so every existing link keeps working.
export default function GoLiveRedirect() {
  permanentRedirect("/partners/directory")
}
