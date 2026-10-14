import { redirect } from "next/navigation"

export default function MessagesIndexPage() {
  redirect("/seller/messages/inbox")
}
