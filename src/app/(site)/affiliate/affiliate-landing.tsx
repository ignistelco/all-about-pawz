"use client";

// Creators & Affiliates — marketing landing. Structure and design
// language follow the Become a Seller page (hero + proof, trust strip,
// alternating sections, dark tools band, application section, CTA) with
// the program's own content. Wiring: the application form submits a
// REAL application to /api/affiliates/apply (CRM lead + pending
// affiliate profile for admin review); the Social Integration section
// describes the dashboard's actual social publishing — affiliates
// connect their own accounts by OAuth and compose, schedule and
// publish from the affiliate dashboard. An Affiliate login button
// routes to /affiliate/signin.

import { useEffect } from "react";
import Link from "next/link";

const PUBLISH_PROVIDERS: { name: string; note: string }[] = [
  { name: "Pinterest", note: "Pins & boards" },
  { name: "Instagram", note: "Posts & reels" },
  { name: "TikTok", note: "Video posts" },
  { name: "YouTube", note: "Videos & Shorts" },
  { name: "Facebook", note: "Pages" },
  { name: "Threads", note: "Posts" },
  { name: "X", note: "Posts" },
  { name: "LinkedIn", note: "Posts" },
  { name: "Reddit", note: "Posts" },
  { name: "Bluesky", note: "Posts" },
  { name: "Google Business", note: "Local posts" },
  { name: "WordPress", note: "Blog posts" },
];

export default function AffiliateLanding() {
  // Earnings estimator — the mockup's own math, verbatim.
  useEffect(() => {
    const ids = ["visits", "conversion", "order", "commission"];
    const calc = () => {
      const [v, c, o, r] = ids.map((id) =>
        Math.max(0, Number((document.getElementById(id) as HTMLInputElement | null)?.value) || 0),
      );
      const total = v * (Math.min(c, 100) / 100) * o * (Math.min(r, 100) / 100);
      const el = document.getElementById("estimate");
      if (el) el.textContent = total.toLocaleString("en-US", { style: "currency", currency: "USD" });
    };
    const els = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);
    els.forEach((el) => el.addEventListener("input", calc));
    calc();
    return () => els.forEach((el) => el.removeEventListener("input", calc));
  }, []);

  async function onApply(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    const notice = document.getElementById("notice");
    // The "Application received" notice shows ONLY when the intake route
    // accepted the application (front-doors rule: a form that confirms
    // without filing is a defect). On failure the notice carries the
    // error instead, and the entered details stay in the form.
    try {
      const res = await fetch("/api/affiliates/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "apply_failed");
      }
    } catch {
      if (notice) {
        notice.textContent =
          "Your application could not be submitted. Please check your details and try again — nothing was sent.";
        notice.style.borderColor = "#b3261e";
        notice.style.color = "#7a1a14";
        notice.classList.add("show");
        notice.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }
    if (notice) {
      notice.textContent =
        "Application received — every application is reviewed by our team. When yours is approved, sign in and your affiliate dashboard unlocks with your tracking links.";
      notice.style.borderColor = "";
      notice.style.color = "";
      notice.classList.add("show");
      notice.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    form.reset();
  }

  return (
    <div className="aff-scope">
      <div className="announcement">All About Pawz · The creator and affiliate community for pet people</div>

      <main id="home">
        <section className="hero wrap">
          <div>
            <div className="eyebrow">All About Pawz creator & affiliate program</div>
            <h1>Your pet content can make a difference.</h1>
            <p>Turn the pet products, tips, and everyday moments your audience already loves into a new opportunity. Join the All About Pawz creator community and share products made for pets and the people who love them.</p>
            <div className="buttonrow">
              <a className="btn primary" href="#apply">Apply to become an affiliate ↗</a>
              <a className="btn outline" href="#social">See social publishing</a>
              <Link className="btn dark" href="/affiliate/signin">Affiliate login</Link>
            </div>
            <div className="proofrow">
              <span>✓ No fee to join</span>
              <span>✓ Your own tracking links</span>
              <span>✓ Your own promo code</span>
              <span>✓ Publish to your socials from one dashboard</span>
            </div>
            <p style={{ fontSize: "12px", marginTop: "18px" }}>For creators of all sizes. From first-time content makers to established influencers.</p>
          </div>
          <div className="hero-art">
            <div className="art-orb"></div>
            <div className="creator-card">
              <div className="creator-head">
                <div className="avatar">AP</div>
                <div><strong>Creator dashboard</strong><small>Your community. Your impact.</small></div>
                <span className="status">CREATOR</span>
              </div>
              <div className="stats">
                <div className="stat"><small>Link clicks</small><strong>2.8k</strong></div>
                <div className="stat"><small>Orders</small><strong>126</strong></div>
                <div className="stat"><small>Commission*</small><strong>$—</strong></div>
              </div>
              <div className="mini-chart"><i></i><i></i><i></i><i></i><i></i><i></i></div>
              <small style={{ display: "block", color: "var(--muted)", marginTop: "10px" }}>Illustrative dashboard preview · results vary</small>
            </div>
            <div className="floating"><strong>Good things grow together.</strong><span>Share what you love. Help pets thrive.</span></div>
          </div>
        </section>

        <section className="truststrip" aria-label="Publish from your dashboard to">
          <div className="wrap truststrip-in">
            <span className="truststrip-label">Publish from your dashboard to</span>
            <span>Pinterest</span><span>Instagram</span><span>TikTok</span><span>YouTube</span>
            <span>Facebook</span><span>Threads</span><span>X</span><span>LinkedIn</span>
            <span>Reddit</span><span>Bluesky</span>
          </div>
        </section>

        <section className="section soft" id="how">
          <div className="wrap">
            <div className="section-head">
              <div><div className="eyebrow">Simple by design</div><h2>Four steps from creator to partner.</h2></div>
              <p>We want sharing pet-care discoveries to feel simple and approachable. Apply, get set up, share your links, and follow your activity in one place.</p>
            </div>
            <div className="steps">
              <div className="step"><b>01 / APPLY</b><h3>Tell us about you</h3><p>Share your channels, content style, and the community you create for.</p></div>
              <div className="step"><b>02 / GET SET UP</b><h3>Build your profile</h3><p>Once accepted, review program details and get your tracking links, your promo code, and creator resources.</p></div>
              <div className="step"><b>03 / SHARE</b><h3>Make it your own</h3><p>Share products and pet-care ideas in the format that feels natural to your audience — post from your dashboard, or anywhere you already create.</p></div>
              <div className="step"><b>04 / TRACK</b><h3>See your impact</h3><p>Use your affiliate dashboard to review clicks, attributed orders, and eligible commissions.</p></div>
            </div>
          </div>
        </section>

        <section className="section darksec" id="social">
          <div className="wrap">
            <div className="section-head">
              <div><div className="eyebrow">Social integration</div><h2>Connect your accounts. Publish from one place.</h2></div>
              <p>Your affiliate dashboard includes real social publishing. Connect your own accounts once, then compose a post, add your tracking link, and publish — now or on a schedule — without leaving All About Pawz.</p>
            </div>
            <div className="grid3">
              <article className="tile darktile">
                <div className="num">01 · CONNECT</div>
                <h3>Your accounts, your permission</h3>
                <p>Connect each platform with its own secure sign-in (OAuth). We never see or store your password, we only post when you tell us to, and you can disconnect any account at any time.</p>
              </article>
              <article className="tile feature">
                <div className="num">02 · COMPOSE &amp; SCHEDULE</div>
                <h3>One post, every channel</h3>
                <p>Write once, pick your accounts, and publish immediately or schedule it for later. Your tracking links are one tap away, so the posts you send out carry your attribution with them.</p>
              </article>
              <article className="tile darktile">
                <div className="num">03 · TRACK</div>
                <h3>See what your posts earn</h3>
                <p>Clicks, orders, and commissions from your links land in the same dashboard — so the content you publish and the results it drives live side by side.</p>
              </article>
            </div>
            <div className="provgrid">
              {PUBLISH_PROVIDERS.map((p) => (
                <div className="prov" key={p.name}><strong>{p.name}</strong><small>{p.note}</small></div>
              ))}
            </div>
            <p className="socnote">Connections open platform by platform as each integration is activated for the program. Publishing always goes to the accounts you connected, under your name — All About Pawz never posts to your accounts without your action.</p>
            <div className="buttonrow" style={{ marginTop: "22px" }}>
              <Link className="btn primary" href="/affiliate/signin">Connect accounts in your dashboard</Link>
              <a className="btn outline lightbtn" href="#apply">Apply first if you&apos;re new ↗</a>
            </div>
          </div>
        </section>

        <section className="section" id="creators">
          <div className="wrap">
            <div className="section-head">
              <div><div className="eyebrow">Every kind of creator</div><h2>Your audience doesn&apos;t have to be huge.</h2></div>
              <p>Authenticity comes in many forms. If you make useful, joyful, or honest content for pet people, there may be a place for you in our community.</p>
            </div>
            <div className="creator-types">
              <div className="type"><div className="type-index">01 / SOCIAL</div><h3>Social creators</h3><p>TikTok, Instagram, YouTube Shorts, Facebook Reels, and other social-first creators.</p></div>
              <div className="type"><div className="type-index">02 / COMMUNITY</div><h3>Pet parents</h3><p>Everyday pet people sharing routines, product finds, training, and real-life moments.</p></div>
              <div className="type"><div className="type-index">03 / VIDEO</div><h3>Video storytellers</h3><p>Reviewers, educators, streamers, and creators who bring useful stories to life.</p></div>
              <div className="type"><div className="type-index">04 / EDITORIAL</div><h3>Writers &amp; bloggers</h3><p>Pet blogs, newsletters, guides, communities, and resource websites.</p></div>
              <div className="type"><div className="type-index">05 / PROFESSIONAL</div><h3>Groomers &amp; pros</h3><p>Grooming professionals, trainers, sitters, walkers, and pet-care specialists.</p></div>
              <div className="type"><div className="type-index">06 / NICHE</div><h3>Niche communities</h3><p>Breed communities, rescue advocates, local pet groups, and specialty audiences.</p></div>
              <div className="type"><div className="type-index">07 / EMERGING</div><h3>New creators</h3><p>Building your first audience? Bring your point of view, consistency, and care.</p></div>
              <div className="type"><div className="type-index">08 / ESTABLISHED</div><h3>Established influencers</h3><p>Creators with an established platform looking for aligned brand partnerships.</p></div>
            </div>
          </div>
        </section>

        <section className="section soft">
          <div className="wrap">
            <div className="section-head">
              <div><div className="eyebrow">More than a link</div><h2>Tools to help you share with confidence.</h2></div>
              <p>Build useful content, understand what resonates, and keep your partnership organized with a creator experience designed around your workflow.</p>
            </div>
            <div className="grid3">
              <article className="tile"><div className="num">01 · TRACKING</div><h3>Your own links</h3><p>Generate trackable links for products and campaigns, then share them across the channels you use.</p></article>
              <article className="tile feature"><div className="num">02 · CREATOR RESOURCES</div><h3>Ideas that get you started</h3><p>Explore product information, campaign guidance, content prompts, and approved brand resources.</p></article>
              <article className="tile"><div className="num">03 · INSIGHTS</div><h3>Understand your impact</h3><p>Review available clicks, conversions, eligible commissions, and your top-performing content.</p></article>
            </div>
          </div>
        </section>

        <section className="section" id="earn">
          <div className="wrap earn-grid">
            <div>
              <div className="eyebrow">A transparent partnership</div>
              <h2>Know what you&apos;re sharing—and how results are tracked.</h2>
              <p className="intro">Affiliate earnings depend on the program terms, eligible purchases, audience activity, and attribution rules. We&apos;ll show the applicable commission details during onboarding rather than promise a one-size-fits-all payout.</p>
              <div style={{ display: "grid", gap: "13px", marginTop: "24px" }}>
                <div><strong>✓ Clear program terms</strong><p style={{ margin: "5px 0", color: "var(--muted)", fontSize: "14px" }}>Review eligibility, attribution windows, returns, and payout requirements.</p></div>
                <div><strong>✓ Performance visibility</strong><p style={{ margin: "5px 0", color: "var(--muted)", fontSize: "14px" }}>Track available activity from your affiliate workspace.</p></div>
                <div><strong>✓ Flexible content styles</strong><p style={{ margin: "5px 0", color: "var(--muted)", fontSize: "14px" }}>Share in the way that fits your audience and follows program guidelines.</p></div>
              </div>
            </div>
            <div className="earn-box">
              <div className="eyebrow">Illustrative calculator</div>
              <h3>Explore how referrals add up.</h3>
              <label htmlFor="visits">Monthly link visits</label>
              <input id="visits" type="number" min="0" max="10000000" defaultValue="1000" />
              <label htmlFor="conversion">Assumed conversion rate (%)</label>
              <input id="conversion" type="number" min="0" max="100" step="0.1" defaultValue="3" />
              <label htmlFor="order">Average eligible order value ($)</label>
              <input id="order" type="number" min="0" max="100000" step="1" defaultValue="45" />
              <label htmlFor="commission">Illustrative commission rate (%)</label>
              <input id="commission" type="number" min="0" max="100" step="0.5" defaultValue="5" />
              <div className="earn-result"><small>Estimated monthly commission</small><strong id="estimate">$67.50</strong><p className="earn-note">Example only—not an offer or earnings guarantee. Actual commission rates, eligibility, attribution, refunds, and program terms apply.</p></div>
            </div>
          </div>
        </section>

        <section className="section soft">
          <div className="wrap">
            <div className="quote">&ldquo;The best recommendations start with a real relationship. We want creators to have the tools to share what they genuinely believe helps pets and their people.&rdquo;</div>
            <div className="quote-by">ALL ABOUT PAWZ · CREATOR COMMUNITY PRINCIPLE</div>
          </div>
        </section>

        <section className="section" id="faq">
          <div className="wrap">
            <div className="section-head">
              <div><div className="eyebrow">Good questions</div><h2>Before you apply.</h2></div>
              <p>Here are a few basics. Final eligibility, commission rates, and program conditions are provided in the official program terms.</p>
            </div>
            <div className="faq">
              <details><summary>Do I need a large following?</summary><p>No specific follower threshold is stated on this page. We welcome applications from creators at different stages. Acceptance may depend on the program&apos;s eligibility and review criteria.</p></details>
              <details><summary>Which platforms can I use?</summary><p>Social platforms, video channels, blogs, newsletters, and relevant communities may be suitable. You should only promote through channels permitted by the official program terms.</p></details>
              <details><summary>Can I publish to my own social accounts from All About Pawz?</summary><p>Yes. Approved affiliates connect their own accounts in the dashboard using each platform&apos;s secure sign-in, then compose, schedule, and publish posts that carry their tracking links. You stay in control: we never ask for your password, we only post when you tell us to, and you can disconnect an account at any time.</p></details>
              <details><summary>How do commissions work?</summary><p>Eligible referrals are attributed using program tracking rules. Rates, attribution windows, qualifying purchases, returns, and payout timing should be reviewed in your agreement before promoting.</p></details>
              <details><summary>Can I join if I&apos;m a groomer or pet-care professional?</summary><p>Yes, pet-care professionals and businesses can apply if their promotional activity fits the program requirements and disclosure rules.</p></details>
              <details><summary>Do I have to pay to apply?</summary><p>This landing page does not establish any program fee. Review the official application and terms for the current requirements before signing up.</p></details>
              <details><summary>How should I disclose affiliate links?</summary><p>Clearly disclose your material relationship when you share affiliate links or endorsements. Follow applicable advertising laws, platform policies, and the program&apos;s disclosure guidance.</p></details>
            </div>
          </div>
        </section>

        <section className="section soft" id="apply">
          <div className="wrap">
            <div className="section-head">
              <div><div className="eyebrow">Your next chapter starts here</div><h2>Let&apos;s make good things happen for pets.</h2></div>
              <p>Tell us a little about yourself and the content you create. Your application goes straight to our team for review.</p>
            </div>
            <div className="apply-layout">
              <div className="apply-benefits">
                <h3>When you apply</h3>
                <ul>
                  <li>Introduce your content and audience</li>
                  <li>Tell us where you plan to share</li>
                  <li>Review program fit and eligibility</li>
                  <li>Get next steps if approved</li>
                </ul>
                <p style={{ fontSize: "12px", lineHeight: "1.6", color: "#52615a" }}>Please share accurate information and only provide contact details you are comfortable submitting through the official program.</p>
              </div>
              <form className="apply-form" id="applyForm" onSubmit={onApply}>
                <div className="field"><label htmlFor="name">Your name *</label><input id="name" name="name" required placeholder="Name" /></div>
                <div className="field"><label htmlFor="email">Email address *</label><input id="email" name="email" type="email" required placeholder="you@example.com" /></div>
                <div className="field"><label htmlFor="handle">Primary social handle / site</label><input id="handle" name="handle" placeholder="@yourhandle or website" /></div>
                <div className="field"><label htmlFor="platform">Main platform</label><select id="platform" name="platform"><option>Instagram</option><option>TikTok</option><option>YouTube</option><option>Facebook</option><option>Blog / Website</option><option>Newsletter / Community</option><option>Multiple platforms</option><option>Other</option></select></div>
                <div className="field"><label htmlFor="audience">Audience size</label><select id="audience" name="audience"><option>Just getting started</option><option>Under 1,000</option><option>1,000–10,000</option><option>10,000–50,000</option><option>50,000–100,000</option><option>100,000+</option></select></div>
                <div className="field"><label htmlFor="kind">Creator type</label><select id="kind" name="kind"><option>Pet parent</option><option>Influencer / content creator</option><option>Groomer / pet-care professional</option><option>Blogger / writer</option><option>Rescue / community</option><option>Other</option></select></div>
                <div className="field full"><label htmlFor="about">What do you create, and why would you like to partner with All About Pawz?</label><textarea id="about" name="about" placeholder="Tell us about your content and community..."></textarea></div>
                <div className="field full"><label className="consent"><input type="checkbox" required /><span>I confirm the information above is accurate and agree to the affiliate program terms.</span></label></div>
                <div className="notice" id="notice">Application received — every application is reviewed by our team. When yours is approved, sign in and your affiliate dashboard unlocks with your tracking links.</div>
                <button className="btn primary" type="submit">Submit my application ↗</button>
              </form>
            </div>
          </div>
        </section>

        <section className="cta">
          <div className="cta-inner">
            <div><div className="eyebrow" style={{ color: "white" }}>For creators of all kinds</div><h2>Have a little love for pets? There&apos;s room to grow.</h2></div>
            <div><p>Bring your voice, your perspective, and your community. Start with an application and explore whether the program is right for you.</p><a className="btn" href="#apply">Become a creator ↗</a></div>
          </div>
        </section>
      </main>
    </div>
  );
}
