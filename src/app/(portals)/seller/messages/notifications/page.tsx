import { redirect } from "next/navigation"

// Messages — notifications (Tree A: /seller/messages/notifications) is
// an alias door, not a surface: the seller notification feed lives at
// /seller/communication/notifications (the page the shell badge, the
// dashboard, and the communication nav all point at). Redirect so
// there is exactly one inbox — one unread count, one mark-read — no
// matter which door a link uses.

export default function MessagesNotificationsAlias() {
  redirect("/seller/communication/notifications")
}
