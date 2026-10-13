import { redirect } from 'next/navigation';

// "Need Help?" grew into Support: /customer/support now carries the
// conversation with the shop team, the Help Center entry, and the
// shop's real contact details in one place. This route redirects so
// the tree's help entry (and every existing link to it) lands there.
export default function NeedHelpPage() {
  redirect('/customer/support');
}
