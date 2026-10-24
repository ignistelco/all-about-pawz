import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import {
  AffiliateSocialError,
  disconnectAffiliateSocialAccount,
  listAffiliateSocialAccounts,
  listAffiliateSocialPlatforms,
  listAffiliateSocialPosts,
  publishAffiliateSocialPost,
} from "@/lib/affiliate-social";

export const dynamic = "force-dynamic";

async function profileIdForUser(): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user?.email) return null;
  const profiles = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [user.email.toLowerCase()],
  );
  return profiles[0]?.id ?? null;
}

function fail(e: unknown) {
  if (e instanceof AffiliateSocialError) {
    return NextResponse.json(
      { error: e.code, message: e.message },
      { status: e.code === "NOT_FOUND" ? 404 : 400 },
    );
  }
  return NextResponse.json({ error: "social_unavailable" }, { status: 503 });
}

/**
 * GET /api/affiliates/social — everything the Social Promotion and
 * Channels views render: connectable platforms (with operator
 * configuration state), the affiliate's connected accounts, and their
 * recent posts with per-platform outcomes.
 */
export async function GET() {
  const profileId = await profileIdForUser().catch(() => null);
  if (!profileId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const [platforms, accounts, posts] = await Promise.all([
      listAffiliateSocialPlatforms(),
      listAffiliateSocialAccounts(profileId),
      listAffiliateSocialPosts(profileId),
    ]);
    return NextResponse.json({ platforms, accounts, posts });
  } catch (e) {
    return fail(e);
  }
}

/**
 * POST /api/affiliates/social { accountId, body, linkUrl?, mediaUrl?,
 * mediaMime? } — publish now to one connected account through the
 * platform adapter. The response carries the post row with its
 * platform outcome (published / failed / unknown).
 */
export async function POST(req: Request) {
  const profileId = await profileIdForUser().catch(() => null);
  if (!profileId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as {
    accountId?: string;
    body?: string;
    linkUrl?: string | null;
    mediaUrl?: string | null;
    mediaMime?: string | null;
  } | null;
  if (!body?.accountId || !body?.body) {
    return NextResponse.json({ error: "account_and_body_required" }, { status: 400 });
  }
  try {
    const post = await publishAffiliateSocialPost(profileId, {
      accountId: body.accountId,
      body: body.body,
      linkUrl: body.linkUrl ?? null,
      mediaUrl: body.mediaUrl ?? null,
      mediaMime: body.mediaMime ?? null,
    });
    return NextResponse.json({ post });
  } catch (e) {
    return fail(e);
  }
}

/** DELETE /api/affiliates/social?accountId=… — disconnect an account
 *  (row + vaulted tokens removed). */
export async function DELETE(req: Request) {
  const profileId = await profileIdForUser().catch(() => null);
  if (!profileId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const accountId = new URL(req.url).searchParams.get("accountId");
  if (!accountId) {
    return NextResponse.json({ error: "account_required" }, { status: 400 });
  }
  try {
    await disconnectAffiliateSocialAccount(profileId, accountId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
