import { findSeoCopy, type SeoCopyBlock } from '../shop/seo-copy';
import type { ArticleSection, GuidePageData } from './types';

// ---------------------------------------------------------------------------
// Written guide bodies for Pawzsly U.
//
// 77 guide topics carry a full written article in SHOP_SEO_COPY
// (type: "guide", keyed by /guides/<slug>) — H1, meta, and 6–9 paragraphs
// of authored copy averaging ~3,400 chars. Those bodies were orphaned:
// findSeoCopy() was never called with a /guides/ path, so the Pawzsly U
// pages for these topics rendered resolver-generated copy instead.
//
// Here the written body becomes the article's content: it supplies the
// page title/meta, the H1, the intro, and the longform sections. The
// resolver's supporting blocks (takeaways, FAQs, testimonials, related
// products) are NOT body copy and are preserved untouched — for the
// topics that also carry a profile overlay (or the one SAMPLE_PAGES
// entry), the profile's own sections are superseded by the written body
// so the article never carries two parallel bodies.
// ---------------------------------------------------------------------------

/** The written SEO body for a guide slug, or null when the topic has none. */
export function getWrittenGuideBody(slug: string): SeoCopyBlock | null {
  const block = findSeoCopy(`/guides/${slug}`);
  return block && block.type === 'guide' ? block : null;
}

function firstSentence(text: string): string {
  const match = text.match(/^.*?[.!?](?=\s|$)/);
  return (match ? match[0] : text).trim();
}

/**
 * Section heading from the author's own words: the paragraph's first
 * sentence when it reads as a heading, else its first clause. Returns ''
 * when neither works — the paragraph then flows as continuous prose
 * under the previous heading (ArticleBodyView skips empty titles).
 */
function sectionTitle(paragraph: string): string {
  const sentence = firstSentence(paragraph);
  if (sentence.length >= 12 && sentence.length <= 110) return sentence;
  for (const delim of [' — ', ': ', '; ']) {
    const idx = paragraph.indexOf(delim);
    if (idx >= 20 && idx <= 100) return paragraph.slice(0, idx).trim();
  }
  return '';
}

/** Parse a flattened markdown pipe table ("| A | B | |---|---| | 1 | 2 |"). */
function parsePipeTable(paragraph: string): { headers: string[]; rows: string[][] } | null {
  const cells = paragraph
    .split('|')
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  const sepIdx = cells.findIndex((c) => /^-+$/.test(c.replace(/\s/g, '')));
  if (sepIdx < 1) return null;
  const ncol = sepIdx;
  const headers = cells.slice(0, ncol);
  const rest = cells.slice(sepIdx + ncol);
  if (rest.length === 0 || rest.length % ncol !== 0) return null;
  const rows: string[][] = [];
  for (let i = 0; i < rest.length; i += ncol) rows.push(rest.slice(i, i + ncol));
  return { headers, rows };
}

/** A paragraph that is entirely a dash list ("- item - item - item"). */
function parseDashList(paragraph: string): string[] | null {
  const trimmed = paragraph.trim();
  if (!trimmed.startsWith('- ')) return null;
  const items = trimmed
    .split(/\s+-\s+/)
    .map((item) => item.replace(/^-\s+/, '').trim())
    .filter(Boolean);
  return items.length >= 2 ? items : null;
}

function tocFallbackLabel(section: ArticleSection, paragraph: string): string {
  if (section.tableData) return section.tableData.headers.join(' & ');
  const words = paragraph.replace(/^-\s+/, '').split(/\s+/).slice(0, 6).join(' ');
  return `${words}…`;
}

/**
 * Return `data` with the written guide body as the article content when
 * the topic has one; otherwise return `data` unchanged.
 */
export function applyWrittenGuideBody(data: GuidePageData, slug: string): GuidePageData {
  const block = getWrittenGuideBody(slug);
  if (!block || block.copyParagraphs.length === 0) return data;

  const [intro, ...rest] = block.copyParagraphs;

  const sections: ArticleSection[] = rest.map((paragraph, i) => {
    const id = `written-guide-${i + 1}`;
    const table = paragraph.includes('|---') ? parsePipeTable(paragraph) : null;
    if (table) return { id, title: '', content: '', tableData: table };
    const tips = parseDashList(paragraph);
    if (tips) return { id, title: '', content: '', tips };
    return { id, title: sectionTitle(paragraph), content: paragraph };
  });

  const tableOfContents = sections.map((section, i) => ({
    id: section.id,
    label: `${i + 1}. ${section.title || tocFallbackLabel(section, rest[i])}`,
  }));

  const wordCount = block.copyParagraphs.join(' ').split(/\s+/).length;
  const readTime = `${Math.max(2, Math.round(wordCount / 200))} min read`;

  return {
    ...data,
    metaTitle: block.title,
    metaDescription: block.metaDescription,
    heroTitle: block.h1,
    introSummary: intro,
    sections,
    tableOfContents,
    readTime,
  };
}
