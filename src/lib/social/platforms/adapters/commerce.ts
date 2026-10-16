// Shopify adapter — store_content, not a social feed.
//
// "Publishing" to Shopify means creating store content. v1 creates a blog
// article via the GraphQL Admin API (public apps must be GraphQL-only
// since 2025; REST Admin is legacy). platformAccountId is the shop domain
// (e.g. my-store.myshopify.com), accessToken is the per-shop offline
// access token, sent as X-Shopify-Access-Token.
//
// The article needs a blog: metadata.blogId (numeric id or full
// gid://shopify/Blog/{id}) is required — there is no default blog on a
// fresh store — so its absence is a validation error, not a guess.
import {
  httpJson,
  PublishError,
  type AccountContext,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
} from "../types";

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function blogGid(account: AccountContext): string | undefined {
  const raw = account.metadata.blogId;
  if (typeof raw === "number" && Number.isFinite(raw)) return `gid://shopify/Blog/${raw}`;
  const s = str(raw);
  if (!s) return undefined;
  return s.startsWith("gid://") ? s : `gid://shopify/Blog/${s}`;
}

function shopDomain(account: AccountContext): string {
  return account.platformAccountId.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

const CREATE_ARTICLE = /* GraphQL */ `
  mutation CreateBlogArticle($article: ArticleCreateInput!) {
    blogArticleCreate(article: $article) {
      article { id legacyResourceId }
      userErrors { field message code }
    }
  }
`;

export const shopifyAdapter: PlatformAdapter = {
  platform: "shopify",

  validate(_input: PublishInput, account: AccountContext): string[] {
    const problems: string[] = [];
    if (!blogGid(account)) {
      problems.push("No Shopify blog set on this account (metadata.blogId) — choose the blog articles should be published to.");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const blogId = blogGid(account);
    if (!blogId) {
      throw new PublishError("shopify_no_blog", "Shopify account metadata.blogId is required to create a blog article.");
    }
    const shop = shopDomain(account);
    const authorName = str(account.metadata.authorName) ?? "All About Pawz";

    const json = await httpJson(`https://${shop}/admin/api/2024-10/graphql.json`, {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": account.accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: CREATE_ARTICLE,
        variables: {
          article: {
            blogId,
            title: input.title ?? input.body.slice(0, 100),
            body: input.body,
            author: { name: authorName },
            isPublished: true,
          },
        },
      }),
    });

    // GraphQL-level errors (bad query / auth) arrive as top-level `errors`.
    if (Array.isArray(json?.errors) && json.errors.length > 0) {
      const msg = json.errors.map((e: any) => e?.message ?? "unknown").join("; ");
      throw new PublishError("shopify_graphql_error", `Shopify GraphQL error: ${msg}`);
    }
    const result = json?.data?.blogArticleCreate;
    const userErrors: any[] = result?.userErrors ?? [];
    if (userErrors.length > 0) {
      const msg = userErrors
        .map((e: any) => `${Array.isArray(e?.field) ? e.field.join(".") : "article"}: ${e?.message ?? "invalid"}`)
        .join("; ");
      throw new PublishError("shopify_user_error", `Shopify rejected the article: ${msg}`);
    }
    const article = result?.article;
    if (!article?.id) {
      throw new PublishError("shopify_publish_failed", "Shopify did not return an article id.", true);
    }
    return {
      platformPostId: String(article.legacyResourceId ?? article.id),
      note: `Shopify blog article created (${article.id}) on ${shop}.`,
    };
  },
};
