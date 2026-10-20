# WRITING SPEC — Original Pawzsly U Blog Articles (BINDING CONTRACT)

You are writing original blog articles for **All About Pawz**, a global pet marketplace
(shop every kind of pet + book grooming/veterinary care + education network). These
articles replace off-topic or thin "buying guide" pages that Google refused to index.
The owner's directive, verbatim intent:

> "I need all of the content pages to be original… at least 6 paragraphs of authentic
> and useful content… there are no petcare guides or buyers guides — they are all blog
> topics that happen to reinforce buying and checking out products similar in our
> marketplace."

So: write a **helpful blog article about the topic**, in a warm expert voice, that
**naturally** makes the reader better at choosing products like the ones our
marketplace sells. Never a spec sheet. Never a hard sell.

---

## 1. HARD REQUIREMENTS — every article, no exceptions

### On-topic discipline
- Every paragraph, tip, callout, and FAQ serves the article's **exact** topic.
- Never drift into adjacent subjects (a stairs article never discusses coat care; a
  bird-perch article never discusses dog gear).
- Adjacent topics in the same family have their OWN articles — leave their material
  to them. Your article must own a distinct angle (your prompt lists the angles).

### Depth — the 6-paragraph indexing minimum
- `introSummary`: 60–90 words.
- **At least 6 sections**; total with the intro that is 7+ substantive paragraphs.
- Every `section.content`: **70–120 words, at least 3 full sentences**
  (a section carrying `tableData` may run 40+ words).
- Every section: 3–5 `tips`, each 8–20 words, concrete and actionable
  (a `tableData` section may carry 0–3 tips).
- At least **1 callout** per article (`pro-tip`, `warning`, or `vet-note`), on-topic.
- At least **2 articles in your batch** include a `tableData` comparison table
  (2–4 headers, 3–6 rows, short cells — a genuine decision aid, not filler).

### Originality — the non-negotiable
- **No sentence pattern reused across articles.** Vary openings, rhythm, and structure.
- Every `introSummary` opens differently (a scene, a question, a common mistake, an
  observation about the animal, a seasonal moment — rotate strategies).
- Section titles are topic-specific and concrete. NEVER generic titles like
  "Key Considerations", "Introduction", "Final Thoughts", "Conclusion",
  "What to Look For", "Tips and Tricks".
- Do NOT copy or lightly reword sentences from existing site files, the sample below,
  or your other articles. Write from your own knowledge of the subject.
- BANNED PHRASES anywhere in the article (the checker enforces these):
  "in this comprehensive guide", "in this guide", "this guide covers",
  "when it comes to", "it's important to note", "it is important to note",
  "look no further", "must-have", "game-changer", "game changer", "dive into",
  "delve into", "the ultimate", "comprehensive overview", "in today's world",
  "as a pet owner", "furry friend", "furry companion", "in conclusion",
  "to sum up", "at the end of the day", "whether you're a", "buying guide",
  "a world of", "treasure trove", "one-stop shop", "elevate your".
- Do not use the em dash more than twice per section; prefer commas and periods.

### Voice
- Warm, plain-spoken expert — like a trusted store owner who has kept these animals
  for years. Second person ("your dog", "you'll notice").
- Specifics over adjectives: real measurements, materials, timing, safety checks,
  species differences. An article that says "measure from the base of the tail to
  the wall" beats one that says "choose the perfect size for ultimate comfort".
- Practical honesty: acknowledge trade-offs, failure modes, and when to ask a vet.

### Commerce reinforcement — subtle, honest
- Once or twice per article, tie naturally to comparing or choosing products like
  those in our marketplace ("as you compare options…", "listings worth comparing…",
  "the same check applies to anything you're browsing").
- NEVER invent product names, brands, prices, ratings, review counts, or availability.
- No fake urgency, no "limited stock", no "best on the market".

### Honesty rules
- No invented statistics, studies, percentages, or medical claims.
- Anything touching health: "check with your veterinarian". Exotics topics:
  "an exotics-savvy veterinarian". Never prescribe or diagnose.
- Care facts must be standard, verifiable husbandry knowledge.

---

## 2. SEO SHAPE

- `heroTitle`: 45–65 characters, human headline with the core keyword
  (good: "Choosing Pet Stairs and Steps Your Dog Will Actually Use";
   bad: "Pet Stairs & Steps Buying Guide").
- `heroSubheadline`: 20–35 words, one or two sentences, plain benefit line.
- `metaDescription`: 150–160 characters, includes the keyword, reads like a reason
  to click — not a keyword dump.
- Section titles: Title Case, 4–9 words, NO leading numbers (the template numbers
  the table of contents automatically).
- `faqs`: 4–6 entries, questions phrased the way people actually search
  ("How tall should pet stairs be for a bed?"), answers 35–60 words.
- `takeawayCards`: exactly 3 cards, exactly 3 items each.
  Card titles: 2–4 words. `highlight`: 3–6 words (bold lead-in).
  `text`: 8–16 words completing the thought.
  Allowed icons: `scissors | shield | heart | sparkles | check | award | clock | map-pin`.
- `author`: LEAVE UNSET (defaults to "All About Pawz, Editorial Team").
  Only grooming-tool topics may use `{ name: 'Brea Stewart', role: 'Certified Dog Groomer' }`.

### Hero images — only set when genuinely on-topic
- `/images/golden_portrait.jpg` — golden retriever portrait (dogs, calm/home topics)
- `/images/aussie_shepherd.jpg` — Australian shepherd outdoors (active dog topics)
- `/images/orange_cat.jpg` — orange tabby resting indoors (cat topics)
- `/images/health_woman_cat.jpg` — veterinarian with a tabby cat (health topics)
- `/seopages/images/hero_grooming_dog_1791411047518.jpg` — dogs being groomed in a salon (grooming topics)
- Fish, bird, reptile, small-animal topics: LEAVE `heroImageUrl` UNSET —
  a category image is assigned centrally.

---

## 3. FILE CONVENTIONS

- One TypeScript file per batch, in `src/lib/seopages/article-bodies/`.
- Header comment: 2–4 lines explaining the family and that content follows this spec.
- `import type { ArticleBody } from './types';`
- One exported record per file:
  `export const <NAME>_ARTICLES: Record<string, ArticleBody> = { … };`
- Keys are the category path WITHOUT leading slash
  (e.g. `'beds-and-furniture/stairs-and-steps'`) or the pillar slug
  (e.g. `'harness-fitting-guide'`). Your prompt lists the exact keys — include
  every key, add no extras.
- Valid TypeScript that compiles under strict mode. Strings with apostrophes: use
  double-quoted or template strings as needed. No trailing commas issues, no `any`.

---

## 4. WORKED EXAMPLE — shape and quality bar

This example uses a topic NOT assigned to any batch. Never copy its wording.

```ts
'carriers-and-barriers': {
  heroTitle: 'Carriers and Barriers That Keep Everyone Honest',
  heroSubheadline:
    'A carrier is a room your pet carries with them. Choosing one well means measuring first and trusting the details second.',
  metaDescription:
    'How to choose a pet carrier or barrier that fits your animal, your vehicle, and your cleanup routine, with measuring steps and safety checks.',
  introSummary:
    'The first time a cat meets a carrier should not be the morning of a vet appointment. Yet that is exactly when most pet parents discover the door sticks, the base flexes, and the animal has outgrown the space. A carrier is a small room your pet carries with them, and picking one well comes down to three measurements and one honest look at how your animal travels. This article walks through each of them, plus the cleaning and safety details that separate a lasting carrier from one that retires after a season.',
  sections: [
    {
      id: 'measure-the-animal',
      title: 'Measure the Animal Before Anything Else',
      content:
        'Measure your pet from the tip of the nose to the base of the tail, then add twenty-five percent so they can turn around and lie down without folding. Stand them up and measure to the top of the head, with the ears up if your animal carries them erect, because ears compress painfully against hard tops. For carriers meant for growing kittens or puppies, buy for the adult size and pad the extra space with a folded towel so the ride does not slide them around. A carrier that fits is quiet; one that is too small becomes a scratching post within a week.',
      tips: [
        'Measure length nose-to-tail-base and add 25 percent for turning room.',
        'Include ear height when measuring standing height for hard-top carriers.',
        'Pad oversize carriers for young animals so rides stay stable.',
      ],
    },
    // …five more sections, one with a callout, one with a tableData…
  ],
  takeawayCards: [
    {
      icon: 'check',
      title: 'Measure twice',
      items: [
        { highlight: 'Nose to tail base', text: 'plus a quarter again for turning and lying down.' },
        { highlight: 'Ear height counts', text: 'erect ears press painfully against hard carrier tops.' },
        { highlight: 'Door opening size', text: 'wide doors make reluctant cats easier to load.' },
      ],
    },
    // …two more cards…
  ],
  faqs: [
    {
      question: 'How much bigger should a carrier be than my cat?',
      answer:
        'Add about a quarter of your cat\'s nose-to-tail length so they can turn around and lie flat. More space than that slides them during braking, so pad the excess with a towel. For a dog that braces while riding, a snugger fit that lets them stand and turn is calmer than room to pace.',
    },
    // …3–5 more…
  ],
},
```

Notice what the example does: concrete numbers, a strong point of view, trade-offs
acknowledged, zero filler, and advice a shopper can act on in the aisle.

---

## 5. SELF-CHECK BEFORE YOU FINISH

Run the checker (replace the filename with yours):

```
cd /home/z/my-project && bun run scripts/tmp/check-bodies.ts src/lib/seopages/article-bodies/<your-file>.ts
```

It enforces: key shape, section count and depth, word counts, FAQ and takeaway
counts, banned phrases, duplicate 8-grams across your articles, icon vocabulary,
and title rules. Fix every violation and re-run until it prints CLEAN.
