import { redirect } from 'next/navigation';

// Messages moved: Support (/customer/support) is now the one
// customer-facing home for the crm_messages conversation — same thread,
// same store, presented as Support. This route redirects so existing
// links, bookmarks, and older notification deep links keep landing on
// the live conversation instead of a second, competing inbox.
export default function CustomerMessagesPage() {
  redirect('/customer/support');
}
