import { redirect } from "next/navigation"

// Settings — notifications (Tree A: /seller/settings/notifications) is
// an alias door, not a surface: the notification preferences live at
// /seller/account/notifications (the page the account nav points at).
// Redirect so there is exactly one preferences surface.

export default function SettingsNotificationsAlias() {
  redirect("/seller/account/notifications")
}
