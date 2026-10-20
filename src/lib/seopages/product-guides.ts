import type { ArticleSection, FaqItem, TakeawayItem, WhyFeatureItem } from './types';

// ---------------------------------------------------------------------------
// Product-category buying guides for Pawzsly U.
//
// WHY THIS FILE EXISTS: every dog/cat product-category page
// (/pawzsly-u/beds-and-furniture/stairs-and-steps, /pawzsly-u/apparel-and-accessories/raincoats,
// …) used to render the generic grooming-salon fallback — skin barriers, coat
// health, dematting copy, "Book Appointment" CTAs — on pages whose topics are
// beds, treats, carriers, and raincoats. 66 category pages and 11
// Buying-Guides pillar pages carried off-topic body copy (the owner's
// stairs-and-steps example talked about skin 35 times).
//
// Each profile below is written for its own topic: what the product is, how
// to choose it (measuring, materials, safety), how to maintain it, and
// topic-specific FAQs. No invented brands, statistics, or reviews — only
// selection guidance a careful pet retailer would give in the aisle.
//
// Keys are category paths without the leading slash
// ("beds-and-furniture/stairs-and-steps", root pages "treats") plus the
// single-segment Buying-Guides pillar slugs ("harness-fitting-guide").
// ---------------------------------------------------------------------------

export interface ProductGuideProfile {
  /** Short headline used for meta title + H1 (e.g. "Pet Stairs & Steps Buying Guide"). */
  heroTitle: string;
  heroSubheadline: string;
  metaDescription: string;
  introSummary: string;
  sections: ArticleSection[];
  takeawayCards: TakeawayItem[];
  faqs: FaqItem[];
  /** Editorial image already shipped in /public — no new assets invented. */
  heroImageUrl: string;
  heroImageAlt: string;
  /** Author shown in the article byline. */
  author: { name: string; role: string };
}

const EDITORIAL_AUTHOR = { name: 'All About Pawz', role: 'Editorial Team' };
const GROOMER_AUTHOR = { name: 'Brea Stewart', role: 'Certified Dog Groomer' };

const DOG_HERO = '/images/golden_portrait.jpg';
const DOG_HERO_ALT = 'Golden retriever relaxing outdoors';
const ACTIVE_DOG_HERO = '/images/aussie_shepherd.jpg';
const ACTIVE_DOG_HERO_ALT = 'Australian Shepherd outdoors on a walk';
const CAT_HERO = '/images/orange_cat.jpg';
const CAT_HERO_ALT = 'Orange tabby cat resting indoors';
const VET_CAT_HERO = '/images/health_woman_cat.jpg';
const VET_CAT_HERO_ALT = 'Veterinarian examining a tabby cat';
const GROOMING_HERO = '/seopages/images/hero_grooming_dog_1791411047518.jpg';
const GROOMING_HERO_ALT = 'Dogs being groomed at a professional salon';

/** Category-path profiles: /pawzsly-u/<key> renders this content. */
export const PRODUCT_GUIDE_PROFILES: Record<string, ProductGuideProfile> = {
  // =========================================================================
  // BEDS & FURNITURE
  // =========================================================================
  'beds-and-furniture': {
    heroTitle: 'Beds & Furniture for Dogs and Cats',
    heroSubheadline:
      'Sleep surfaces, stairs, protectors, and furniture-style crates — how to match each piece to your pet\'s body, sleep style, and your home.',
    metaDescription:
      'Shop beds, mats, pillows, blankets, covers, stairs, and furniture-style crates with confidence. A practical guide to sizing, materials, washability, and safety for dogs and cats.',
    introSummary:
      'The Beds & Furniture category covers everything your pet sleeps on, climbs on, or lounges beside: beds, mats, pillows, blankets, liners and covers, stairs and steps, sofa protectors, and furniture-style crates. Choosing well comes down to three things — your pet\'s size and sleep style, how the piece will be cleaned, and where it will live in your home. This overview explains what each product type does and how to shop the category without guessing.',
    sections: [
      {
        id: 'category-map',
        title: '1. What belongs in this category',
        content:
          'Beds, bed mats, and bed pillows are the sleep surfaces. Liners and covers are maintenance layers that extend the life of a bed and manage accidents. Blankets add warmth and a familiar scent. Stairs and steps help small, senior, or mobility-limited pets reach beds and sofas safely. Sofa and chair products protect your furniture from hair, dirt, and nails. Furniture-style crates double as end tables so containment blends into a living room.',
        tips: [
          'Buy the bed and its washable cover at the same time — replacement covers must match the bed\'s exact dimensions.',
          'If your pet is still growing, choose for the adult size and use a crate divider rather than rebuying each stage.',
          'Seniors and pets with accidents benefit most from pairing a waterproof liner with a washable cover.',
        ],
      },
      {
        id: 'sizing-fundamentals',
        title: '2. Sizing: measure the pet, then the space',
        content:
          'For sleep surfaces, measure your pet from the nose to the base of the tail while they are stretched out, and add room — a bed that is exactly pet-length forces curled sleeping. For stairs, measure the height of the furniture being climbed and check the product\'s step depth, because short-legged pets need deeper steps to use them safely. For furniture-style crates, the pet should be able to stand at full height, turn around, and lie stretched out. Finally, measure the spot in your home: a giant breed bed or a wide stair unit can overwhelm a small bedroom.',
        tips: [
          'Watch how your pet sleeps for a few nights — sprawlers need larger flat surfaces than curlers.',
          'Weigh your pet before buying stairs and check the product\'s stated weight rating with margin to spare.',
          'For growing puppies and kittens, measure weekly and adjust or upgrade before the fit gets tight.',
        ],
      },
      {
        id: 'materials-and-washing',
        title: '3. Materials, washability, and daily life',
        content:
          'Sleep surface fill ranges from soft polyester fiber to solid and memory foams — firmer foams support joints better and suit seniors and large dogs, while plush fills suit curlers and light pets. Covers should zip off and survive your washer\'s hot cycle, because pet bedding collects hair, dander, and whatever your pet walked through. Waterproof liners protect foam from urine and drool but can trap heat, so pair them with breathable covers. Blankets and covers should be washable weekly without falling apart — check stitching and zipper quality before price.',
        tips: [
          'Wash pet bedding weekly in hot water with pet-safe detergent to manage hair and odors.',
          'Chewers and diggers destroy plush beds quickly — look for tough canvas-style covers instead of fuzzy fills.',
          'A spare cover lets you keep the bed in service while one cover is in the wash.',
        ],
      },
      {
        id: 'safety-basics',
        title: '4. Safety basics for furniture-level gear',
        content:
          'Stairs and furniture-style crates carry weight, so stability matters more than looks: tall stair units should feel solid under a full-grown dog\'s climb, and crate tabletops need a real weight rating if you plan to set lamps or drinks on them. Anti-slip backing keeps mats and beds from sliding on hard floors — a slipping bed is a common cause of wary pets refusing to use it. Remove loose fringe, torn covers, and exposed stuffing promptly, because swallowed filling is a veterinary emergency.',
        tips: [
          'Rock-test any stair unit before each use phase and stop using it if it wobbles.',
          'Choose rugs and mats with grippy backings for tile and hardwood rooms.',
          'Replace any bed with holes — exposed foam invites destructive chewing.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Measure first',
        items: [
          { highlight: 'Pet size', text: 'nose to tail-base plus room, so sleep positions are never forced.' },
          { highlight: 'Furniture height', text: 'drives the stair height and step depth you need.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Washability wins',
        items: [
          { highlight: 'Zip-off covers', text: 'that handle hot washes keep bedding hygienic long-term.' },
          { highlight: 'Waterproof liners', text: 'protect foam from accidents and extend bed life.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Match the life stage',
        items: [
          { highlight: 'Seniors', text: 'benefit from supportive foam and low-entry designs.' },
          { highlight: 'Puppies', text: 'need tough, washable surfaces they cannot destroy.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I know which bed style suits my pet?',
        answer:
          'Watch their sleep style. Pets that curl up favor bolster or donut beds, sprawlers need flat mats or oversized pillows, side sleepers rest best on supportive foam, and burrowers like covered cave styles. The bed-buying guide in this library walks through each style in detail.',
      },
      {
        question: 'Do I need stairs, or will my dog just jump?',
        answer:
          'Jumping on and off furniture repeatedly stresses shoulders, hips, and knees, especially for small breeds, seniors, and heavy dogs. Stairs or steps reduce that daily impact. Introduce them gradually with treats and never force a hesitant pet.',
      },
      {
        question: 'How often should pet bedding be washed?',
        answer:
          'A weekly hot-water wash of covers and blankets manages hair, dander, and odor for most households. Liners and waterproof layers can be wiped or washed less often unless there has been an accident.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/stairs-and-steps': {
    heroTitle: 'Pet Stairs & Steps Buying Guide',
    heroSubheadline:
      'Help dogs and cats reach beds and sofas safely — how to measure furniture height, judge step depth, weight ratings, traction, and materials before you buy.',
    metaDescription:
      'How to choose pet stairs and steps: measure furniture height, match step depth to your pet\'s legs, check weight ratings, compare foam, wood, and plastic builds, and train a hesitant pet to climb.',
    introSummary:
      'Pet stairs and steps give small dogs, cats, seniors, and pets with sore joints a safe way up to beds and sofas — and, just as importantly, a safe way down. Repeated jumping on and off furniture loads shoulders and hips with every landing, so a well-chosen stair unit is joint insurance, not a luxury. The right one comes down to four measurements and observations: your furniture height, your pet\'s leg length and weight, the surface the stairs will stand on, and how much room you have beside the furniture.',
    sections: [
      {
        id: 'why-stairs',
        title: '1. Why pets need stairs',
        content:
          'Dachshunds, corgis, and other long-backed breeds land hard on every jump down, and their spines are the part vets ask owners to protect most. Toy breeds simply cannot clear a tall mattress unaided. Seniors with arthritis stiffen up after a day of jumping, and post-surgery pets are usually restricted from jumping entirely during recovery. Cats benefit too — older cats with declining vision or stiff joints will keep using a favorite windowsill or bed if the route becomes stairs instead of a leap. If your pet hesitates at the edge of furniture, circles before committing, or lands with a thud, that is the signal to add steps.',
        tips: [
          'Long-backed breeds (dachshunds, corgis, basset hounds) benefit most — protect the spine early.',
          'Post-surgery pets often have strict no-jump orders from the vet; ask before discharge so stairs are ready.',
          'A pet that starts refusing furniture it used to love may be in pain — mention it at your next vet visit.',
        ],
      },
      {
        id: 'measure-first',
        title: '2. Measuring: furniture height and step depth',
        content:
          'Measure from the floor to the top of the mattress or cushion your pet climbs onto — not the frame — and choose stairs whose top step lands level with, or slightly below, that surface. Taller-than-needed stairs create an awkward final step onto the bed. Step depth matters as much as height: each platform should be deep enough for your pet\'s whole paw and lower leg, roughly a comfortable single stride, because shallow steps force hopping rather than walking. Short-legged breeds need deeper, lower-riser steps than long-legged dogs of the same weight.',
        tips: [
          'Aim for the top step level with the mattress — pets dislike a drop or climb at the last step.',
          'Deeper steps with lower rise suit dachshunds and small breeds; they walk instead of hop.',
          'Measure the floor space beside your bed first — tall stair units have a real footprint.',
        ],
      },
      {
        id: 'weight-and-build',
        title: '3. Weight ratings and build materials',
        content:
          'Foam stairs are quiet, light, and indoor-safe — good for cats and small dogs — but a large dog can compress cheap foam within months, so check the stated weight rating honestly against your dog\'s adult weight. Wooden stairs hold the most weight and feel the most solid, at the cost of weight and price. Plastic steps wash down easily and often suit garages or covered patios, but hollow plastic flexes under heavy dogs and the flex is what makes pets distrust a unit. Whatever the material, the stairs should not shift, rock, or slide when a full-sized adult pushes off the top step.',
        tips: [
          'Buy to your pet\'s adult weight plus margin — puppies grow fast.',
          'Push down hard on the top step in the store or on arrival; any wobble means returns.',
          'Anti-slip feet or a grippy mat under the unit keeps it planted on hardwood and tile.',
        ],
      },
      {
        id: 'traction-surface',
        title: '4. Traction: the surface your pet actually walks on',
        content:
          'The stepping surface decides whether a hesitant pet will use the stairs at all. Carpeted steps give claws something to grip and confidence to commit; slick plastic or varnished wood gets skipped in favor of the old flying leap. Removable, washable carpet or fleece surfaces are ideal because paws track in grit and moisture. For senior pets, look for high-contrast edging or lighter carpet colors — aging eyes lose depth perception, and defined step edges prevent misjudged placements.',
        tips: [
          'Carpet or fleece surfaces grip claws; add a stair tread grip if the unit ships slick.',
          'Washable step covers keep odor and hair manageable.',
          'Light-colored or edged steps help senior pets judge each step.',
        ],
      },
      {
        id: 'training-and-safety',
        title: '5. Teaching your pet to use them',
        content:
          'Most pets learn stairs in a session or two if you make the first experience positive. Lure with a treat placed on the bottom step, then the next, and let the pet set the pace — never lift a resisting pet onto the stairs, because the struggle teaches fear. Feed a meal beside the unit for a day so it becomes familiar furniture. For nervous cats, sprinkle catnip on the steps. Supervise the first week of use, especially at night and with seniors, and re-check the unit\'s stability periodically as a heavier, more confident pet starts taking it faster.',
        tips: [
          'Lure up one step at a time with treats; praise calm progress.',
          'Never push or carry a resisting pet up the steps — it backfires.',
          'Night-use is where slips happen — keep the unit floor-lit or near a nightlight.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Measure before buying',
        items: [
          { highlight: 'Mattress height', text: 'sets how tall the stairs must be — top step level with the bed.' },
          { highlight: 'Leg length', text: 'sets step depth — short legs need deeper steps to walk, not hop.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Stability is safety',
        items: [
          { highlight: 'Weight rating', text: 'should exceed your pet\'s adult weight with margin.' },
          { highlight: 'No-wobble rule', text: 'push-test the top step; rocking stairs get abandoned fast.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Make it friendly',
        items: [
          { highlight: 'Carpeted treads', text: 'give claws grip and build confidence to commit.' },
          { highlight: 'Treat-lure training', text: 'one step at a time beats carrying a scared pet up.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I get stairs or a ramp?',
        answer:
          'Stairs suit most dogs and cats and take less floor space. Ramps are gentler for pets with significant mobility loss — very sore hips, post-surgery recovery, or three-legged pets — because each step up lifts the whole body weight, while a ramp spreads the climb. Ramps need more runway length, so measure your room before choosing one.',
      },
      {
        question: 'What height stairs do I need for a standard bed?',
        answer:
          'Standard mattress tops commonly sit around 20–25 inches from the floor, and pillow-top or platform setups run higher. Measure your actual mattress top — including any topper — and pick stairs whose top step matches it. Adjustable-height units let you fine-tune or move the stairs between furniture.',
      },
      {
        question: 'My dog ignores the new stairs. What now?',
        answer:
          'Go slower and lower the stakes: treats on the first step only, meals beside the unit, and no pressure for a few days. Check the practical culprits too — slick step surfaces, a wobbly build, or stairs that are too tall for the furniture all get ignored. Most pets commit within a week once the surface grips and the unit feels solid.',
      },
      {
        question: 'Are foam stairs sturdy enough for a big dog?',
        answer:
          'Only if the stated weight rating genuinely exceeds your dog\'s weight. Dense commercial-grade foam units serve large dogs well; soft cheap foam compresses and sags. For dogs over the unit\'s rating, wooden stairs are the safer buy.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/sofas-and-chairs': {
    heroTitle: 'Sofa & Chair Protection for Pet Homes',
    heroSubheadline:
      'Furniture covers and pet-scale seating — picking protectors that stay put, survive the wash, and keep your sofa livable with dogs and cats.',
    metaDescription:
      'How to choose sofa and chair protection for pets: measuring seat dimensions, quilted versus waterproof covers, anti-slip backing, washing durability, and pet-friendly upholstery.',
    introSummary:
      'Sofas and chairs take the most abuse in a pet home — hair, dirt, drool, and claws arrive daily. This guide covers the two halves of the category: protective covers that shield your furniture, and small pet-scale sofas and chairs that give your pet a seat of their own. Choosing right means measuring your furniture precisely, being honest about whether you need hair management or full waterproofing, and picking materials that survive repeated hot washes.',
    sections: [
      {
        id: 'protector-types',
        title: '1. Protector types: quilted, waterproof, and throws',
        content:
          'Quilted covers manage hair, everyday dirt, and light drool — they are soft, quiet, and wash easily, which makes them the default for cats and clean dogs. Waterproof protectors add a barrier layer that stops urine, heavy drool, and wet-dog dampness from reaching cushions, at the cost of a firmer, less cozy hand-feel. Throws are the flexible middle option: drape them over a favorite corner and toss them in the wash weekly. Households with seniors, puppies in training, or incontinent pets should go waterproof from day one.',
        tips: [
          'Quilted for hair, waterproof for accidents — pick by what your household actually produces.',
          'Throws are the low-commitment start; upgrade to fitted covers when a corner becomes a territory.',
          'Waterproof layers can feel warm — look for breathable backing rather than plain vinyl.',
        ],
      },
      {
        id: 'measure-and-fit',
        title: '2. Measuring so covers actually fit',
        content:
          'Furniture covers fail for one main reason: wrong measurements. Measure seat width, seat depth (front edge to the backrest), and the height of the back and arms before ordering, and check whether your sofa has removable cushions — covers are sized differently for each construction. Straps, elastic hems, or anti-slip backing keep the cover put when a dog launches onto it; a shifting cover frustrates pets and humans equally and gets removed within weeks. Recliners and sofas with USB consoles often need cover styles built for their shape rather than generic sizing.',
        tips: [
          'Measure seat depth and arm height — not just overall sofa length.',
          'Elastic hems and straps stop the daily re-adjusting that gets covers abandoned.',
          'Check the return policy until the cover is fitted — sizing charts vary between makers.',
        ],
      },
      {
        id: 'fabric-and-washing',
        title: '3. Fabrics that survive pets and washing machines',
        content:
          'Tight weaves shed hair better than loose knits, where claws snag and hair weaves itself in permanently. Look for covers labeled machine washable in warm or hot water, and wash weekly in pet households — covers only manage odor and dander if they actually get washed. Dark or patterned fabrics hide soil between washes; light solids show everything. Avoid delicate trims and fringe that cats treat as toys. For the furniture itself, performance-weave upholstery resists claws far better than plain woven fabrics if you are re-covering or buying new.',
        tips: [
          'Tight weaves release pet hair in the wash; fuzzy knits hold it forever.',
          'Wash covers weekly — a cover that never gets washed stops doing its job.',
          'Skip fringe and loose trims; cats pull them and dogs chew them.',
        ],
      },
      {
        id: 'pet-seating',
        title: '4. Giving pets their own seat',
        content:
          'Small pet sofas and chairs — low, upholstered seats sized for a dog or cat — redirect furniture love away from yours. Place the pet seat beside the sofa (not across the room, where it loses the pack proximity that motivated the furniture in the first place), and reward use generously for the first weeks. Pets with joint pain still need a low entry height and supportive cushioning in their own seat. For cats, a seat near a window outperforms any luxury material — the view is the product.',
        tips: [
          'Put the pet\'s seat next to yours — proximity is why they wanted the sofa.',
          'Low entry heights serve seniors and small breeds better than tall armrests.',
          'Cats choose window-adjacent seats over any fabric upgrade.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Fit before fabric',
        items: [
          { highlight: 'Measure seat depth', text: 'and arm height, not just sofa length.' },
          { highlight: 'Straps and elastic', text: 'keep covers in place through dog-shaped landings.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Match protection to reality',
        items: [
          { highlight: 'Quilted', text: 'handles hair and daily dirt with cozy comfort.' },
          { highlight: 'Waterproof', text: 'is the honest choice for puppies and seniors.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Washability decides lifespan',
        items: [
          { highlight: 'Hot-wash safe', text: 'covers actually keep working year after year.' },
          { highlight: 'Weekly cadence', text: 'keeps odor and dander from building up.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do waterproof sofa covers really work?',
        answer:
          'Good ones do — the barrier layer stops liquids reaching cushions as long as seams and edges are not overwhelmed. They are most reliable as accident insurance, not as swimming-pool containment. Tuck edges in firmly and pair with an absorbent top layer for heavy droolers.',
      },
      {
        question: 'How do I stop my dog from pulling the cover off?',
        answer:
          'Covers shift because they are loose or slick underneath. Use covers with straps, nonslip backing, or foam corner anchors, and tuck excess deeply into the seat junction. Some digging is habit — redirect it to a designated blanket or bed that is allowed to be rearranged.',
      },
      {
        question: 'What fabric is most cat-proof?',
        answer:
          'No fabric is fully claw-proof, but tight performance weaves resist snags far better than loose knits or plain weaves. Many cat households pair a washable throw over the cat\'s favorite spot with a tall scratching post directly beside the furniture, so claws get a better offer.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/furniture-style-crates': {
    heroTitle: 'Furniture-Style Crates Buying Guide',
    heroSubheadline:
      'Crates that double as end tables — sizing them like a crate, rating them like furniture, and introducing them like a den, not a punishment.',
    metaDescription:
      'How to choose furniture-style dog crates: correct crate sizing, real tabletop weight ratings, ventilation, door styles, escape-proofing, and positive crate training.',
    introSummary:
      'A furniture-style crate is a real dog crate wearing an end table — it contains the same mesh, doors, and floor pan, wrapped in wood or composite panels that hold a lamp and a coffee mug. For living rooms where a wire crate would never be allowed, they solve the aesthetics problem without giving up containment. Buying them well means sizing the crate by the dog, not the table; checking that the tabletop carries a genuine weight rating; and remembering that a beautiful crate is still a crate — it needs the same gradual, positive introduction as any other.',
    sections: [
      {
        id: 'crate-sizing',
        title: '1. Size it like a crate, not a table',
        content:
          'The inside dimensions are what the dog experiences: the pet should stand at full height without ducking, turn around comfortably, and lie down stretched out. Oversized looks inviting to humans but undermines house training for puppies, so growing dogs need a divider rather than a roomy adult crate from day one. Measure your dog\'s height at the head while standing and length from nose to tail base, then compare against interior — not exterior — crate dimensions, because wood panels eat several inches on every side.',
        tips: [
          'Compare interior dimensions; the furniture shell hides 2–3 inches per side.',
          'Growing puppies get a divider, not an adult-sized crate on day one.',
          'Deep-chested or long-backed breeds need extra length — check lying-down room specifically.',
        ],
      },
      {
        id: 'table-rating',
        title: '2. The tabletop is furniture — rate it honestly',
        content:
          'The best furniture crates list a maximum load for the top surface. If you plan to set a lamp, books, or a mug on it, that rating needs to cover the weight with room to spare, and the surfaces that see daily use should be sealed or otherwise water-resistant against spills and dog slobber. Check the construction material: solid wood and quality composites hold up for years, while thin particleboard swells at the first big accident or humid summer. Ventilation gaps matter to the dog year-round — an enclosed box with minimal airflow gets hot fast.',
        tips: [
          'Look for a stated weight capacity, then keep real load well under it.',
          'Sealed, wipe-clean surfaces survive daily mugs and slobber.',
          'Confirm real ventilation — dogs overheat in enclosed boxes quickly.',
        ],
      },
      {
        id: 'doors-and-security',
        title: '3. Doors, latches, and escape-proofing',
        content:
          'Furniture crates offer single or double doors — double-door styles give you placement flexibility against walls and easier access for cleaning. Latches should be positive-locking, not friction-fit, because determined dogs learn to nose cheap latches open within days. Escape artists and anxious dogs need sturdy corner joins and a heavy-gauge interior mesh or bars; a beautiful exterior cannot compensate for a frame that flexes when a panicked dog leans on it. Floor pans should slide out for cleaning without disassembling the table.',
        tips: [
          'Positive-locking latches beat friction latches for clever dogs.',
          'Double doors help when the crate sits in a corner.',
          'Slide-out pans make accident cleanup a one-minute job.',
        ],
      },
      {
        id: 'introduction',
        title: '4. Introducing the crate positively',
        content:
          'Thecrate succeeds or fails on introduction, not appearance. Feed meals inside with the door open, hide treats in the bedding, and let the dog discover it as a den over days before the first closed-door session. Never use the crate for punishment — a crate associated with anger becomes a fight every time. For puppies, expect overnight protest the first nights and keep the crate beside your bed to start. Separation-anxiety cases need a veterinary or trainer-guided plan, because containment can worsen panic — ask before you confine.',
        tips: [
          'Feed meals in the crate with the door open for the first week.',
          'Crate beside your bed for puppy nights — isolation is the hard part.',
          'Anxious dogs need a professional plan before long confinement, not a prettier crate.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Interior size rules',
        items: [
          { highlight: 'Stand and turn', text: 'comfortably at full height inside the crate.' },
          { highlight: 'Dividers for puppies', text: 'keep the space right-sized while they grow.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Built like furniture',
        items: [
          { highlight: 'Rated tabletop', text: 'carries lamps and mugs honestly.' },
          { highlight: 'Real ventilation', text: 'keeps the den cool in every season.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Trained like a den',
        items: [
          { highlight: 'Meals inside', text: 'build positive associations from day one.' },
          { highlight: 'Never punishment', text: 'a happy crate is the whole game.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are furniture-style crates as sturdy as wire crates?',
        answer:
          'Quality ones are, and the best combine a solid exterior with a heavy interior frame. Cheap composite builds can flex at the joins when a strong or anxious dog pushes. If your dog has broken out of crates before, prioritize construction and latch quality over appearance, or ask a trainer about escape-proofing before buying.',
      },
      {
        question: 'Can I use a furniture crate for a puppy?',
        answer:
          'Yes, with a divider to shrink the interior — puppies given full adult room soil one end and sleep in the other. Expect the finish to take some scratching during teething, and keep the top clear of anything a bouncing puppy can shake loose.',
      },
      {
        question: 'Where should a furniture crate live in the house?',
        answer:
          'Wherever the family spends time — a den beside the sofa beats an isolated crate in a back room. Keep it out of direct heat vents and away from full sun, and leave the door open when it is not nap or bedtime so the dog chooses it voluntarily.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/beds': {
    heroTitle: 'Pet Beds Buying Guide',
    heroSubheadline:
      'Orthopedic foam, bolsters, caves, and cots — matching bed style to sleep style, sizing honestly, and choosing covers that survive the wash.',
    metaDescription:
      'How to choose a dog or cat bed: match bed style to sleep style, size by nose-to-tail measurement, pick supportive fills for seniors and large breeds, and prioritize washable covers.',
    introSummary:
      'A bed is the one piece of pet gear your dog or cat uses more hours a day than anything else you will ever buy them. The category runs from plush donut beds to medical-grade orthopedic foam, and the right choice depends on three honest observations: how your pet sleeps, what they weigh, and what your household will need to wash off the bed. This guide walks the main styles, the sizing math, and the fill materials so you can match a bed to a body instead of guessing from a photo.',
    sections: [
      {
        id: 'bed-styles',
        title: '1. Bed styles and who each suits',
        content:
          'Standard pillow beds are the all-purpose flat cushion — sprawlers and dogs who rotate positions all night do best on them. Bolster and donut beds add a raised rim that curlers and head-resters lean against, and the enclosed shape appeals to anxious dogs who like something at their back. Cave and hooded beds suit burrowers, especially small dogs and cats who disappear under blankets. Elevated cots lift sleepers off cold floors and flow air underneath — the outdoor and hot-climate choice. Orthopedic beds use solid or memory foam rather than loose fiber fill and are the right call for seniors, large breeds, and any dog with diagnosed joint issues.',
        tips: [
          'Watch three nights of sleeping before buying — position predicts the right style.',
          'Anxious pets choose bolstered or cave styles over open flat pillows.',
          'Hot sleepers and outdoor nappers do best on airflow cots.',
        ],
      },
      {
        id: 'sizing',
        title: '2. Sizing: the nose-to-tail measurement',
        content:
          'Measure from the tip of the nose to the base of the tail with the pet stretched out, and add several inches — a bed sized exactly to the pet forces curling, which suits some dogs but defeats sprawlers entirely. For bolster beds, check the interior sleeping surface inside the rim, because the listed exterior dimensions include the walls. Large-breed owners should note that many "XL" beds still undersize a Great Dane stretched flat; trust interior measurements over size labels. Growing puppies are the exception to buying big: size up in stages, or accept that the puppy bed is a first purchase, not the last.',
        tips: [
          'Buy to nose-to-tail plus margin; labels lie, interior measurements do not.',
          'Bolster beds: check the sleeping surface inside the rim, not the outer footprint.',
          'Puppy beds are starters — plan the adult bed purchase separately.',
        ],
      },
      {
        id: 'fills-and-support',
        title: '3. Fills: fiber, foam, and what support means',
        content:
          'Polyester fiber fill is soft, light, and inexpensive, and it suits light pets and curlers — but it mats down and needs fluffing, and heavy dogs flatten it into a pancake within months. Solid furniture-grade foam holds its shape under large dogs and supports joints evenly; memory foam conforms to the body and is the standard recommendation for seniors and arthritic pets. A simple pressure test in the store: press your palm down hard — fiber fill bottoms out, quality foam pushes back. Heated and self-warming beds are a comfort add-on for cold houses, thin-coated, and senior pets; follow the manufacturer\'s instructions and keep cords chew-guarded.',
        tips: [
          'Heavy or senior dogs need solid or memory foam — fiber fill flattens under them.',
          'Palm-press the display bed: if your hand bottoms out, a 70-pound dog will too.',
          'Heated beds: follow instructions exactly and protect the cord from chewers.',
        ],
      },
      {
        id: 'covers-and-care',
        title: '4. Covers, liners, and real-world washing',
        content:
          'A bed is only as good as its cover cycle: look for zip-off covers that survive hot machine washing, because pet bedding collects hair, dander, and outdoor dirt at a rate that cold gentle cycles do not fully clean. Waterproof or water-resistant liners protect the foam from urine, drool, and post-swim dampness — a near-mandatory pairing for seniors, puppies, and frequently-bathed dogs, though liners can sleep warmer, which thick-coated pets may dislike. Chewers and diggers destroy plush quickly; tough canvas-style covers outlast fuzzy ones by years. Whatever the fabric, keep a repair-or-replace rule: a bed with a hole becomes stuffing-confetti within a week.',
        tips: [
          'Zip-off, hot-wash covers are non-negotiable for long-term hygiene.',
          'Waterproof liners save foam from accidents; breathable ones sleep cooler.',
          'Chewers get canvas, not plush — and holes get repaired or replaced fast.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Style by sleep style',
        items: [
          { highlight: 'Curlers', text: 'choose bolsters and donuts; sprawlers need flat room.' },
          { highlight: 'Burrowers', text: 'want caves; hot nappers want airflow cots.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Support by body',
        items: [
          { highlight: 'Seniors & large breeds', text: 'belong on solid or memory foam.' },
          { highlight: 'Palm test', text: 'the fill should push back, not bottom out.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Built for the wash',
        items: [
          { highlight: 'Weekly hot washes', text: 'keep hair and odor genuinely managed.' },
          { highlight: 'Liners', text: 'protect the foam investment from accidents.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What size bed does my dog need?',
        answer:
          'Measure nose to tail-base while your dog is fully stretched out and add a few inches of margin. For bolstered styles, check the interior sleeping area rather than outer dimensions. When in doubt, size up — the only expensive bed mistake is the one that gets abandoned for being too small.',
      },
      {
        question: 'Are orthopedic beds worth it?',
        answer:
          'For seniors, large breeds, and dogs with joint diagnoses, yes — solid and memory foams distribute weight evenly where fiber fill creates pressure points. For a young, light, healthy pet, a quality standard bed serves well, and you can upgrade when age or size demands it.',
      },
      {
        question: 'How do I get my pet to actually use the new bed?',
        answer:
          'Place it where the family spends time, not in an unused corner. Make it smell like home — a blanket from their old spot or your recently-worn shirt helps. Lure with treats and praise use in the first weeks. Cats add a rule: put it near a window or a warm vent, because location beats luxury every time.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/bed-pillows': {
    heroTitle: 'Pet Bed Pillows Buying Guide',
    heroSubheadline:
      'The simple flat cushion — choosing fill firmness, honest sizing, and washable covers for the most-used piece of sleep gear in the house.',
    metaDescription:
      'How to choose pet bed pillows: fill firmness by pet weight, sizing with margin for sprawlers, cover washability, and when a pillow is the right bed choice.',
    introSummary:
      'The bed pillow is the workhorse of pet sleep gear: a flat, familiar cushion that works in crates, on the floor, in the car, and on your sofa. Pillows suit sprawlers and position-changers better than any shaped bed, and they are the easiest sleep surface to wash and replace. Choosing well comes down to fill firmness matched to pet weight, sizing with real margin, and a cover that survives your washer — plus knowing when a flat pillow alone is not enough support.',
    sections: [
      {
        id: 'pillow-vs-bed',
        title: '1. When a pillow is the right choice',
        content:
          'Pillows shine for sprawlers, dogs who rotate through three sleep positions a night, and cats who want options they can drag around. They are the natural crate companion, and their low profile makes them senior-friendly when stepping up onto a tall bolstered bed is no longer comfortable. Where a pillow falls short: determined head-resters want a bolster edge to lean on, burrowers want coverage, and heavy seniors need the even support of solid foam rather than soft fiber. Many households solve this by pairing a pillow with a bolstered bed and letting the pet choose by mood.',
        tips: [
          'Sprawlers and position-changers prefer the flat freedom of pillows.',
          'Crate + pillow is the classic pairing for travel and training.',
          'Heavy seniors still need solid foam — a soft pillow creates pressure points.',
        ],
      },
      {
        id: 'fill-firmness',
        title: '2. Fill firmness by weight',
        content:
          'Loose fiber fill feels cloud-soft and suits cats and small dogs, but it compresses under medium and large dogs and needs weekly fluffing to stay honest about its thickness. Firmer fills and thin foam-core pillows hold their shape under heavier bodies and give joints something to push against. The honest test is time: a pillow that arrives plush and sleeps flat within a month was sized for a lighter pet. For dogs over roughly 40 pounds, look for foam-based pillows or accept periodic replacement as the cost of soft fill.',
        tips: [
          'Fiber fill for light pets; foam-core for 40-plus-pound bodies.',
          'Fluff weekly — crushed fiber loses its cushioning quickly.',
          'A pillow that flattens in a month was underspecified for the dog on it.',
        ],
      },
      {
        id: 'sizing-and-covers',
        title: '3. Sizing and covers that last',
        content:
          'Measure your pet stretched out, nose to tail-base, and add generous margin — pillow sleeping sprawls, and the most common complaint after a purchase is "he hangs off the edge." Covers must zip off and survive hot washing; pillows themselves usually cannot be machine-washed without destroying the fill, so the cover is the hygiene plan. Waterproof inner covers protect the fill from accidents and drool for the same reason they protect bed foam. Keep a second cover in rotation if the pillow is a daily bed rather than an occasional nap spot.',
        tips: [
          'Size up generously — sprawl is the whole point of a pillow.',
          'The cover is the washing plan; the pillow itself rarely survives the machine.',
          'Waterproof inner layers save the fill from puppy and senior accidents.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Honest sizing',
        items: [
          { highlight: 'Nose to tail plus', text: 'real margin, because sprawl is the point.' },
          { highlight: 'Crate-fit check', text: 'if it doubles as crate bedding.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Fill matched to weight',
        items: [
          { highlight: 'Fiber for light pets', text: 'and frequent fluffing.' },
          { highlight: 'Foam-core', text: 'holds up under medium and large dogs.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Hygiene plan',
        items: [
          { highlight: 'Zip-off covers', text: 'washed hot keep the pillow usable for years.' },
          { highlight: 'Spare cover', text: 'keeps the bed in service on wash day.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I just use an old human pillow for my pet?',
        answer:
          'Occasionally, and many pets accept them, but human pillows are not built for pet life: they are not sized for sprawl, they mat and hold hair in ways pet covers are designed to release, and they cannot be covered in a hot-washable protector without effort. A purpose-made pet pillow with a washable cover costs little more and solves all three.',
      },
      {
        question: 'How often should I wash a pet pillow cover?',
        answer:
          'Weekly for daily-use beds — hair, dander, and odor build up as fast as they do on any pet bedding. Pillow covers are usually the easiest wash in the house because they are small and flat; take advantage of that.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/bed-mats': {
    heroTitle: 'Pet Bed Mats Buying Guide',
    heroSubheadline:
      'Thin, tough, everywhere-proof — choosing crate mats, floor mats, and travel mats with non-slip backing and honest washability.',
    metaDescription:
      'How to choose pet bed mats: crate and floor mat sizing, non-slip backing, waterproof options, machine-washability, and durable materials for chewers and heavy dogs.',
    introSummary:
      'Mats are the thin, low-profile siblings of pet beds: they line crates, cover floor spots, ride in cars, and turn any surface into a sanctioned nap zone. Their advantage is logistics — they wash easily, dry fast, pack flat, and cost less than full beds. Choosing well means matching thickness to use (crate liner versus only-bed), demanding non-slip backing for hard floors, and being realistic about waterproofing and durability for chewers.',
    sections: [
      {
        id: 'mat-uses',
        title: '1. Where mats beat beds',
        content:
          'Inside a crate, a thin mat gives cushion without bulk that pushes the dog against the walls. On hard floors — tile, hardwood — a mat with real non-slip backing becomes a traction-plus-comfort zone, especially for seniors whose legs splay on slick surfaces. In the car, a mat protects seats and gives paws grip. And for multi-pet households, mats are the affordable way to put a nap surface in every room the family actually uses. A mat is usually a supplement rather than a pet\'s only bed — most dogs still want a thicker primary bed for the long overnight sleep.',
        tips: [
          'Crate mats should be thin enough to leave the dog room to stretch.',
          'Non-slip backing is mandatory on tile and hardwood — for paws and for the mat staying put.',
          'Mats multiply napping zones affordably; the main bed still matters for overnight.',
        ],
      },
      {
        id: 'materials',
        title: '2. Materials: from fleece to tough weaves',
        content:
          'Fleece and plush mats are cozy and cheap but collect hair and lose shape — fine for cats and light use. Quilted polyester-cotton blends wash hot and dry fast, the everyday workhorse choice. Waterproof-top mats wipe clean and shield floors from drool and accidents, at the cost of a less cozy surface that some pets dislike — pair them with a washable blanket on top. For diggers and chewers, dense woven "chew-resistant" style mats survive far longer than plush, though nothing is truly indestructible against a determined power chewer.',
        tips: [
          'Quilted blends are the everyday wash-and-dry workhorse.',
          'Waterproof tops save floors; add a blanket for comfort on top.',
          'Chewers get dense weaves — plush survives minutes, not months.',
        ],
      },
      {
        id: 'sizing-washing',
        title: '3. Sizing and the washing plan',
        content:
          'For crate use, match the mat to the crate\'s interior floor dimensions exactly — oversized mats bunch into ridges pets refuse to lie on, and bunched fabric is also a chewing invitation. For floor and travel use, size to the pet stretched out. Machine-washable matters more here than anywhere in the sleep category, because mats exist to be washed constantly; check that the mat fits your washer drum when deciding on the XL sizes. Fast-dry fills matter for rotation — a mat that takes two days to dry leaves a gap in the crate lineup.',
        tips: [
          'Exact interior fit for crates — bunching creates ridges and chewing temptations.',
          'Confirm the mat physically fits your washer before buying the largest size.',
          'Fast-dry fills keep the rotation going; slow-dry mats create gaps.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Right-sized, no bunching',
        items: [
          { highlight: 'Interior crate dims', text: 'drive crate-mat sizing exactly.' },
          { highlight: 'Stretched-out length', text: 'drives floor and travel mats.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Grip and protection',
        items: [
          { highlight: 'Non-slip backing', text: 'keeps the mat and the senior paws planted.' },
          { highlight: 'Waterproof layers', text: 'shield floors and crate pans from moisture.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Wash-and-dry machine',
        items: [
          { highlight: 'Hot-wash, fast-dry', text: 'mats earn their keep by cleaning easily.' },
          { highlight: 'Rotation pairs', text: 'two cheap mats beat one that is always in the wash.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Is a mat enough for my dog\'s only bed?',
        answer:
          'For crate-trained dogs and cats, often yes. For most dogs, a mat is a great second surface but a thin primary bed — overnight they shift positions and settle deeper, which firmer, thicker beds support better. Many households use a mat in the crate and a real bed beside the sofa.',
      },
      {
        question: 'How do I keep a mat from sliding on hardwood?',
        answer:
          'Buy mats with textured rubber or grippy latex-style backing rather than smooth fabric. If a beloved mat lacks it, a thin rug-to-floor grip pad underneath solves it for a few dollars. Sliding mats get abandoned by wary pets quickly, so fix it early.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/bed-liners': {
    heroTitle: 'Waterproof Bed Liners Buying Guide',
    heroSubheadline:
      'The invisible layer that saves foam — choosing liners that actually seal moisture out without turning the bed into a sauna.',
    metaDescription:
      'How to choose waterproof pet bed liners: sizing to the exact bed, breathable versus vinyl barriers, zipper versus slip styles, and heat trade-offs for thick-coated pets.',
    introSummary:
      'A waterproof liner sits between the foam core and the washable cover, and it is the difference between an accident being a cover-wash and a bed replacement. Foam absorbs urine and drool permanently — no amount of surface cleaning fixes a soaked core — so liners are cheap insurance for senior pets, puppies in training, incontinent cats, and dogs who come home wet. The buying decisions are fit to the exact bed, barrier material, closure style, and an honest trade-off: waterproofing and heat go together, and some pets notice.',
    sections: [
      {
        id: 'why-liners',
        title: '1. What a liner protects and when you need one',
        content:
          'Foam and fiber fills hold liquids like sponges, and soaked fill grows odor and bacteria that no cover wash reaches. Liners matter most for seniors whose control is fading, puppies mid-house-training, pets recovering from illness or surgery, and any dog who sleeps damp after swims or rainy walks. They also defend against the slow threat — drool and condensation that quietly break foam down over years. If your pet has never had an accident and the bed stays dry, a liner is optional; the moment fluids enter the picture, it is the cheapest bed-saver there is.',
        tips: [
          'Seniors, puppies, and post-surgery pets get a liner before the first accident, not after.',
          'Swimmers and rainy-walk dogs soak beds slowly — liners stop the silent foam damage.',
          'Liners are bed insurance: a few dollars versus replacing the whole core.',
        ],
      },
      {
        id: 'materials-breathability',
        title: '2. Barrier materials and the heat trade-off',
        content:
          'Basic vinyl liners are fully waterproof and cheap, but they trap heat and crinkle — thick-coated dogs and light sleepers may refuse them. Breathable waterproof membranes, the same technology used in mattress protectors for humans, block liquids while letting some vapor pass, sleeping noticeably cooler. Fabric-backed barriers feel like part of the bed rather than a tarp. The honest summary: full vinyl for maximum protection on a bed that gets soaked regularly; breathable membranes for daily comfort with strong accident protection.',
        tips: [
          'Breathable membranes sleep cooler than vinyl — better for thick coats.',
          'Vinyl is the maximum-seal choice for heavy wetting situations.',
          'Fabric-backed barriers stop the crinkle sound that bothers light-sleeping pets.',
        ],
      },
      {
        id: 'fit-and-style',
        title: '3. Fit, closures, and matching the exact bed',
        content:
          'A liner only seals what it covers: buy to your bed\'s exact make and model, or measure the foam\'s length, width, and thickness carefully for universal styles. Zipper liners close fully around the foam and are the reliable choice for real containment; slip-on styles are easier to change but can leave gaps at the seams. Check the seam construction — welded or taped seams hold, stitched seams can wick. When accidents happen, wipe the liner with a pet-safe disinfectant rather than machine-washing it (most liners cannot take the washer), and wash the outer cover as usual.',
        tips: [
          'Zipper styles seal fully; slip-ons trade security for convenience.',
          'Welded seams block liquid; stitched seams can slowly wick.',
          'Wipe liners clean rather than machine-washing — check the label.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Protect the core',
        items: [
          { highlight: 'Soaked foam', text: 'cannot be saved — liners prevent the loss entirely.' },
          { highlight: 'Accidents ahead', text: 'seniors and puppies need liners from day one.' },
        ],
      },
      {
        icon: 'check',
        title: 'Exact fit seals',
        items: [
          { highlight: 'Measure the foam', text: 'length, width, and thickness before ordering.' },
          { highlight: 'Zipper closures', text: 'contain better than slip-on edges.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Comfort balance',
        items: [
          { highlight: 'Breathable membranes', text: 'waterproof without the sauna effect.' },
          { highlight: 'Fabric-backed', text: 'options stay quiet for light sleepers.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Will a waterproof liner make the bed hot?',
        answer:
          'Cheap vinyl ones can — they block air completely and crinkle under the pet. Breathable waterproof membranes block liquids while passing some vapor and are the standard answer for thick-coated dogs. If your pet pants on a lined bed but not on the bare one, swap to a breathable membrane liner.',
      },
      {
        question: 'Can I put the liner in the washing machine?',
        answer:
          'Usually not — most waterproof liners are wipe-clean only, and machine agitation destroys the barrier layer. The cleaning routine is: remove and hot-wash the outer cover, wipe the liner with pet-safe disinfectant, and let both dry fully before reassembly.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/bed-covers': {
    heroTitle: 'Replacement Bed Covers Buying Guide',
    heroSubheadline:
      'Second skins for beds that outlast their covers — matching dimensions, zippers, and fabrics so the replacement actually fits.',
    metaDescription:
      'How to choose replacement pet bed covers: measuring the foam exactly, zipper quality, fabrics that release hair in the wash, and covers for chewers and heavy dogs.',
    introSummary:
      'Covers die before beds do — zippers split, fabric wears through, puppies teethe on corners. A replacement cover turns a sound foam core into a fresh bed for a fraction of the price, but only if the fit is exact: covers are cut to specific bed models and dimensions, and "close enough" sizing shows up as a cover that sags, gapes at the zipper, or will not close at all. This guide covers the measuring, the zipper quality that decides longevity, and the fabric choices that make laundry day easier or harder.',
    sections: [
      {
        id: 'measure-exact',
        title: '1. Measuring for an exact match',
        content:
          'Measure the foam or fiber core itself — length, width, and thickness — with the old cover removed, and record the numbers before shopping. If the bed is a known brand and model, the model number beats measurements, because manufacturers cut covers to their own specs. Note the shape class: rectangular, round, oval, and bolstered beds each need their own cover family, and bolster covers add rim height and corner construction to the measurements. A cover listed for a "large bed" from a different maker rarely matches your large bed — dimensions, not size names, are the currency.',
        tips: [
          'Measure the bare core, not the old cover — worn covers stretch and mislead.',
          'Model numbers beat measurements when the bed brand is known.',
          'Bolster beds need rim height and corner shape matched too.',
        ],
      },
      {
        id: 'zipper-quality',
        title: '2. Zippers: where covers actually fail',
        content:
          'The zipper is the highest-stress component on any pet bed cover — it survives every wash cycle and every dog reshuffle. Heavy-gauge zippers with large pulls outlast delicate ones by years; hidden-zipper designs look cleaner but are harder to re-close around a thick foam core. Check whether the zipper runs one full side (easy re-fitting) or only a short span (wrestling match every wash). If your current cover failed at the zipper, treat that as the buying criterion for the replacement, not a fluke.',
        tips: [
          'Heavy-gauge zippers with big pulls survive wash years; delicate ones split first.',
          'Full-side openings make refitting a thick core a one-minute job.',
          'If the old cover died at the zipper, prioritize zipper quality in the replacement.',
        ],
      },
      {
        id: 'fabric-choices',
        title: '3. Fabrics: hair release, toughness, and wash behavior',
        content:
          'Tight weaves release pet hair in the wash; fuzzy and plush fabrics weave hair in semi-permanently and need a lint brush before they look clean. Canvas and heavy denim-family weaves resist claws and digging far better, the right call for chewers and diggers, though they sleep firmer and cooler. Check wash instructions before buying — some decorative covers are cold-wash only, which fails the hygiene job in most pet households. Pre-shrink concern: covers that shrink a half-size in a hot wash no longer fit the core they were bought for, so follow the maker\'s temperature guidance even when it is tempting to sterilize.',
        tips: [
          'Tight weaves shed hair in the wash; plush collects it forever.',
          'Canvas-family covers stand up to claws and diggers.',
          'Follow the temperature guidance — a shrunken cover fits nothing.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Exact-fit discipline',
        items: [
          { highlight: 'Bare-core numbers', text: 'and model numbers, not size labels.' },
          { highlight: 'Shape family', text: 'rectangle, round, or bolstered must match.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Zippers decide lifespan',
        items: [
          { highlight: 'Heavy-gauge', text: 'zippers with full-side openings last years.' },
          { highlight: 'Wash-safe', text: 'construction matters as much as fabric.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Laundry realism',
        items: [
          { highlight: 'Hair-releasing weaves', text: 'make weekly washes tolerable.' },
          { highlight: 'Temperature rules', text: 'prevent the shrink that kills the fit.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I use a cover from a different brand on my bed?',
        answer:
          'Only if the dimensions and shape match closely — measure the bare core and compare, because size names are not standardized across brands. A near-miss cover sags, gaps at the zipper, or will not close. Universal-fit covers exist for plain rectangular cores, but shaped and bolstered beds almost always need maker-specific covers.',
      },
      {
        question: 'How often should a bed cover be replaced?',
        answer:
          'When it fails — split zippers, worn-through fabric, permanent odor that survives hot washing, or holes that invite chewing. A quality cover on a protected core commonly lasts years with weekly washing; buying one spare cover up front doubles the bed\'s tidy lifespan at low cost.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'beds-and-furniture/bed-blankets': {
    heroTitle: 'Pet Blankets Buying Guide',
    heroSubheadline:
      'Warmth, scent, and a washable barrier everywhere — choosing materials, sizes, and safety for the most versatile pet textile there is.',
    metaDescription:
      'How to choose pet blankets: fleece versus woven versus quilted materials, sizing for crates and furniture, wash frequency, and safety around chewers and kittens.',
    introSummary:
      'Blankets are the cheapest comfort multiplier in pet life: they add warmth to beds, cover sofa corners, line crates and cars, carry a pet\'s scent during travel and vet visits, and wash by the load. Choosing well is simple — material by warmth and wash behavior, size by where it will live, and safety rules around chewers and young animals who can pull threads. Every pet household ends up with a rotation of them; this guide explains how to build that rotation deliberately.',
    sections: [
      {
        id: 'materials',
        title: '1. Materials: fleece, wovens, and quilts',
        content:
          'Fleece is the default pet blanket: soft, warm, inexpensive, quick-drying, and it releases most hair in the wash. Woven cotton blankets are cooler, more durable, and stable under claws — better for summer and for pets who dig, since claws do not snag loops the way they do knits. Quilted blankets add padding and structure, suiting crate floors and car seats. Avoid loose knits, fringe, and macramé-style throws entirely around pets: claws catch, threads pull, and loose threads are the classic swallowing hazard.',
        tips: [
          'Fleece for warmth and easy washing; wovens for claw-proof durability.',
          'Quilted styles add structure for crates and car seats.',
          'No fringe, no loose knits — pulled threads become swallowing hazards.',
        ],
      },
      {
        id: 'sizes-and-placements',
        title: '2. Sizes and the placement map',
        content:
          'Small blankets line carriers and cat beds; medium sizes cover a sofa corner or car seat; large ones drape a dog bed or the back seat. Build the rotation around jobs: one blanket that lives in the crate (scent = safety), one on the sofa (hair management), one in the car (mud and drool), and one spare so wash day never creates a gap. For anxious pets, the blanket\'s real function is scent — a blanket that has slept in their bed for a week travels to the vet or boarding facility as a portable piece of home.',
        tips: [
          'Assign blankets jobs: crate, sofa, car, and spare.',
          'The crate blanket doubles as portable comfort for vet trips and boarding.',
          'Scent matters most for anxious pets — rotate rather than sterilize everything at once.',
        ],
      },
      {
        id: 'washing-and-safety',
        title: '3. Washing and safety notes',
        content:
          'Wash pet blankets weekly in hot water with pet-safe detergent — they are the washing machine\'s most frequent customer, so durability under repeated hot cycles is the real quality test. Chewers and kittens need supervision rules: a blanket with a pulled corner or hole becomes a thread-swallowing risk, so trim loose threads and retire damaged blankets for pets who chew fabric. Electric heated throws are not pet-safe bedding — keep them off pet territory, and choose purpose-made pet heated pads with chew-resistant cords if warmth is the goal.',
        tips: [
          'Weekly hot washes are the norm — buy blankets that survive them.',
          'Trim loose threads immediately; retire chewed blankets from fabric-eaters.',
          'Human electric throws and pets do not mix; use pet-specific heated products.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Comfort everywhere',
        items: [
          { highlight: 'Scent-carrying', text: 'blankets calm pets in crates, cars, and vet offices.' },
          { highlight: 'Warmth layer', text: 'on beds for thin-coated and senior pets.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Wash-cycle survivors',
        items: [
          { highlight: 'Weekly hot washes', text: 'are the job description — durability decides.' },
          { highlight: 'Quick-dry fleece', text: 'keeps the rotation moving.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safe by default',
        items: [
          { highlight: 'No fringe, no loose knits', text: 'around claws and chewers.' },
          { highlight: 'Retire damaged', text: 'blankets before threads become swallowed.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do dogs actually care about blankets?',
        answer:
          'Many do — burrowers and thin-coated breeds use them actively for warmth, and nearly all pets value the familiar scent. Some dogs push blankets aside and sleep on the bare bed, which is also normal. Offer one and let the pet vote; the answer is usually obvious within a week.',
      },
      {
        question: 'What size blanket should I get?',
        answer:
          'Match the job: carrier-sized smalls for travel, medium for sofa corners and cat beds, large for dog beds and car seats. When choosing one blanket for multiple jobs, size to the largest — a big blanket folds into a small space, but a small one cannot cover a car seat.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // TREATS
  // =========================================================================
  treats: {
    heroTitle: 'Pet Treats Buying Guide',
    heroSubheadline:
      'Reading labels, sizing to the pet, and keeping treats inside a healthy calorie budget — the category overview for dogs and cats.',
    metaDescription:
      'How to shop pet treats: reading ingredient labels, the treat calorie rule, matching treat types to training and life stage, and safe chewing supervision.',
    introSummary:
      'Treats are the smallest line item in pet care with the biggest behavior impact — they train, they bond, they medicate-hide, and they reward. They are also the easiest way to quietly unbalance a diet, because treat calories sit outside the bowl and outside most feeding math. This overview covers the treat families, the label-reading basics, the widely used veterinary guideline that keeps treat calories in a healthy share of the day, and the safety habits that keep chewing low-risk.',
    sections: [
      {
        id: 'treat-families',
        title: '1. The treat families',
        content:
          'Biscuits are baked, hard, and shelf-stable — everyday rewards with a crunch pets enjoy. Soft snacks and jerky-style treats are high-value: chewy, smelly, and far more motivating for training, at the cost of more calories per bite and shorter shelf life after opening. Freeze-dried treats are single-ingredient, light, and extremely palatable — popular for cats and picky dogs. Dental chews trade reward for tooth-cleaning function. Training treats are a size class, not a flavor: tiny enough to give dozens per session without wrecking the calorie budget. Long-lasting chews occupy a dog for an afternoon rather than a second.',
        tips: [
          'Training treats should be pea-sized — value comes from frequency, not volume.',
          'Freeze-dried singles suit cats, picky eaters, and limited-ingredient diets.',
          'Long-lasting chews are "occupied time," not food — budget them separately.',
        ],
      },
      {
        id: 'labels-and-calories',
        title: '2. Labels and the treat budget',
        content:
          'Read the ingredient list before the marketing on the front: a named protein early in the list is the marker of a straightforward treat, and a long list of unrecognizable additives is a marker to slow down. Check the calorie statement, because treat calories are the classic hidden surplus — a widely used veterinary guideline is that treats, chews, and table food together should stay within roughly ten percent of daily calories, with the main diet carrying the rest. For pets on weight-management or prescription diets, treats need to fit the plan — your vet can convert the ten percent into an actual treat count for your pet\'s foods.',
        tips: [
          'Named protein first in the ingredient list is the simple quality marker.',
          'Count treat calories against the roughly-ten-percent guideline — the main diet is the rest.',
          'On a prescription or weight plan, ask the vet which treats fit the budget.',
        ],
      },
      {
        id: 'sizing-and-safety',
        title: '3. Sizing and safe chewing',
        content:
          'Size treats to the mouth doing the chewing: a treat small enough to swallow whole is a choking hazard for a gulper, and a rock-hard biscuit meant for large dogs can crack a small dog\'s teeth. Watch the first serving of any new treat for stomach upset, and introduce one new treat at a time so a reaction has an obvious culprit. Hard chews deserve supervision — the common veterinary guidance is that a chew should be soft enough to flex or indent under firm thumbnail pressure, and anything harder risks fractured teeth. Take away chews that have been gnawed small enough to swallow.',
        tips: [
          'Gulper rule: nothing small enough to swallow whole without chewing.',
          'Thumbnail test for hard chews — if you cannot dent it, teeth may pay for it.',
          'One new treat at a time, watching stools for a day or two.',
        ],
      },
      {
        id: 'special-needs',
        title: '4. Allergies, ages, and special situations',
        content:
          'Pets with food allergies need treats matched to their exclusion diet — single-ingredient treats make label-reading simple, and "limited ingredient" labels only count when the excluded ingredient is actually absent. Puppies and kittens get softer, smaller treats sized to baby teeth; seniors with dental disease need the same softness for different reasons. Cats have their own preference profile — many ignore biscuits entirely and work for freeze-dried protein. Any treat that doubles as medication delivery (pill pockets) should be counted in the budget like any other, and diabetic and other medical diets deserve a vet conversation before treat training begins.',
        tips: [
          'Allergy pets: single-ingredient treats make exclusions easy to verify.',
          'Puppies, kittens, and dental-disease seniors all need soft treats.',
          'Pill-pocket-style treats still count — they are calories like any other.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Label first',
        items: [
          { highlight: 'Named protein', text: 'early in the ingredient list is the simple marker.' },
          { highlight: 'Short lists', text: 'make allergies and sensitivities easier to manage.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Budget the calories',
        items: [
          { highlight: 'Roughly 10%', text: 'of daily calories is the common veterinary guideline for treats.' },
          { highlight: 'Training math', text: 'tiny treats let you reward often without overspending.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Chew safely',
        items: [
          { highlight: 'Supervise hard chews', text: 'and take away swallow-sized remnants.' },
          { highlight: 'Thumbnail test', text: 'a chew you cannot dent can crack teeth.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How many treats a day is too many?',
        answer:
          'The commonly used veterinary guideline is that all treats, chews, and extras stay within roughly ten percent of daily calories, with the complete diet carrying the rest. For a small dog, that budget can be surprisingly few calories — which is exactly why training treats are sized tiny. If your pet is gaining weight, treats are the first place to audit.',
      },
      {
        question: 'Are grain-free treats better?',
        answer:
          'Not inherently. Grain-free is a formulation choice, not a quality grade — grain allergies are less common in dogs than allergies to animal proteins. Unless your pet has a diagnosed grain allergy, choose treats by protein source, calorie content, and your pet\'s preferences, and follow your vet\'s guidance on diet families.',
      },
      {
        question: 'What treats are best for training?',
        answer:
          'Tiny, soft, and high-value: pea-sized pieces of chewy treats that can be delivered fast and swallowed instantly, so the next repetition starts immediately. Many trainers pair a bland everyday kibble-style reward for easy skills with a stronger smelly treat for difficult distractions.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'treats/snacks': {
    heroTitle: 'Soft Pet Snacks Buying Guide',
    heroSubheadline:
      'Chewy, high-value, and quick to spoil — choosing soft snacks for training and senior teeth, and storing them safely.',
    metaDescription:
      'How to choose soft pet snacks: chewy textures for seniors and training, single-ingredient options, moisture and freshness, and honest calorie counting.',
    introSummary:
      'Soft snacks are the high-value end of the treat shelf: chewy, aromatic, and motivating in a way dry biscuits rarely match. They are the training trainer\'s currency, the senior-dental-dog\'s treat solution, and the pill-hider\'s tool. Their weakness is the flip side of their strength — moisture and fat mean shorter shelf life, faster spoilage after opening, and more calories per gram than crunchy options. Choosing well means matching texture to the job, reading labels for straightforward ingredients, and storing them like the fresh food they are.',
    sections: [
      {
        id: 'why-soft',
        title: '1. Who soft snacks serve best',
        content:
          'Training is the headline use: soft snacks can be eaten in a second, keeping repetition rates high and the dog working. Seniors with worn or missing teeth get their treat life back with chewy textures they can actually manage. Puppies cutting teeth handle soft better than rock-hard biscuits. And soft snacks are the classic pill disguise — moldable around a tablet. The trade: softness comes from moisture and fat, so calories run higher per piece than dry treats, and open bags stale or mold faster than a biscuit tub ever will.',
        tips: [
          'Training and senior-dental pets are the core soft-snack households.',
          'Soft pieces swallow fast — size them so gulpers still chew.',
          'Higher calories per piece: count them, do not eyeball them.',
        ],
      },
      {
        id: 'reading-labels',
        title: '2. Reading soft-snack labels',
        content:
          'The ingredient list matters more in soft snacks because moisture, binders, and sweeteners do the formulating work. Look for a named protein as the first ingredient, a short list, and clear sourcing language. Single-ingredient soft snacks — plain cooked or freeze-dried meat with nothing added — are the cleanest option for allergy pets and the easiest to verify. Watch sugar and syrup additions in "cookie-style" soft snacks, and note that jerkies and meat strips concentrate protein and sodium: portion them smaller than they look.',
        tips: [
          'Named protein first, short list, clear sourcing — the trifecta.',
          'Single-ingredient soft snacks are the allergy-safe default.',
          'Jerky-style snacks are calorie-dense — small pieces, honest counts.',
        ],
      },
      {
        id: 'storage-and-freshness',
        title: '3. Storage and spoilage honesty',
        content:
          'Soft snacks spoil — that is the honest constraint. Once opened, reseal the bag tightly, note the maker\'s "use within" window, and store as the package directs; refrigeration extends many fresh-style snacks, and some require it. Discard anything with off smell, visible mold, or a sticky-hard texture change, because spoiled moist treats carry real stomach risk. Buy package sizes your pet will finish within the usable window — the giant value bag is a false economy when the second half goes bad. Wash treat pouches and jars periodically; residue builds moisture and bacteria.',
        tips: [
          'Reseal tightly and honor the use-by window after opening.',
          'Off smell, stickiness, or mold: throw it out, no exceptions.',
          'Buy sizes you will finish — freshness beats bulk pricing.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'High value where it counts',
        items: [
          { highlight: 'Training sessions', text: 'run on soft, fast-swallowed rewards.' },
          { highlight: 'Senior teeth', text: 'keep enjoying treats in chewy form.' },
        ],
      },
      {
        icon: 'check',
        title: 'Clean labels',
        items: [
          { highlight: 'Named protein first', text: 'and a short, recognizable list.' },
          { highlight: 'Singles', text: 'for allergy pets and picky eaters.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Freshness discipline',
        items: [
          { highlight: 'Reseal and respect', text: 'the use-by window after opening.' },
          { highlight: 'Right-sized packages', text: 'prevent the moldy second half.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why did my soft treats turn hard and sticky?',
        answer:
          'Moisture left the package or the fats oxidized — both are staleness. Properly resealed bags stay chewy for their stated window; repeatedly opened ones age fast. Hard-and-stale treats lose palatability and can upset stomachs, so replace them rather than rehabilitating them.',
      },
      {
        question: 'Can I use soft snacks for a dog on a diet?',
        answer:
          'Yes, with the same budget discipline as any treat: keep all extras within the roughly-ten-percent calorie guideline your vet uses, and cut pieces smaller rather than cutting sessions shorter. Soft snacks can be torn into pea-sized bits, which stretches the calorie budget across many rewards.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'treats/biscuits': {
    heroTitle: 'Pet Biscuits Buying Guide',
    heroSubheadline:
      'The everyday crunchy reward — sizing hardness to teeth, reading baked-treat labels, and using biscuits without unbalancing the diet.',
    metaDescription:
      'How to choose dog and cat biscuits: hardness matched to pet size and dental health, ingredient basics, shelf-stable storage, and daily calorie budgeting.',
    introSummary:
      'Biscuits are the everyday workhorse treat: baked, hard, shelf-stable for months, and cheap enough to hand out generously. The crunch is the appeal — dogs enjoy it, and the abrasive chewing action provides a modest dental benefit, though nothing close to actual tooth brushing. Choosing well means matching hardness and size to the pet eating it, reading the label the same way you read food labels, and remembering that "low calorie per biscuit" only works if the count stays honest.',
    sections: [
      {
        id: 'hardness-and-size',
        title: '1. Hardness and size by pet',
        content:
          'Biscuit hardness spans from crisp snap-apart cookies to brick-hard bones. Small dogs, puppies, and seniors with dental disease need the crisp end — a too-hard biscuit can crack a tooth, and fractured teeth are expensive. Large-dog biscuits often double as occupy-time chews, but the same caution applies: if a biscuit is hard enough that you cannot imagine denting it with a thumbnail, it is harder than safe for teeth. Size-wise, gulping is the risk — a biscuit small enough to swallow whole should be off the menu for a known gulper. Match the biscuit to the jaw that will do the work.',
        tips: [
          'Small dogs and dental seniors get crisp biscuits, not brick-hard ones.',
          'Thumbnail test: if you cannot dent it, it can crack teeth.',
          'Gulpers get biscuits too large to swallow whole.',
        ],
      },
      {
        id: 'labels',
        title: '2. What the label tells you',
        content:
          'Biscuits are baked goods, so the ingredient list reads like one — look for a named protein or whole-grain base early in the list and treat a long chemical tail as a reason to slow down. Check the calorie statement per biscuit, because "small biscuit" and "low calorie" are not the same thing, and the daily count multiplies fast in multi-treat households. The feeding guide on a biscuit box is a real guide, not decoration. For allergy pets, biscuits are the most common grain exposure — verify the exclusion actually holds, since wheat and its friends are the standard biscuit binder.',
        tips: [
          'Named protein or whole-grain base early in the list is the marker.',
          'Calories per biscuit, times biscuits per day — do the multiplication honestly.',
          'Allergy pets: biscuits are the classic hidden allergen exposure.',
        ],
      },
      {
        id: 'storage-and-dental',
        title: '3. Storage, freshness, and the dental truth',
        content:
          'Biscuits are the storage champions of the treat world — sealed containers keep them crisp for months, and their dryness makes mold rare. Keep them in an airtight bin anyway, because humidity softens them and attracts pantry pests. On the dental claims common across the category: crunching does mechanically scrape some plaque, and some biscuits carry a VOHC (Veterinary Oral Health Council) acceptance mark for demonstrated effect, but no biscuit replaces brushing or professional cleaning. Use the dental benefit as a tiebreaker between biscuits, not as the plan.',
        tips: [
          'Airtight bins keep biscuits crisp and pest-free for months.',
          'VOHC-accepted biscuits have demonstrated dental effect — the tiebreaker that counts.',
          'No biscuit replaces brushing; treat crunch as a bonus, not a plan.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Matched to the mouth',
        items: [
          { highlight: 'Crisp for small', text: 'and senior teeth; brick-hard benefits nobody.' },
          { highlight: 'No swallow-whole', text: 'sizes for known gulpers.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Honest counting',
        items: [
          { highlight: 'Per-biscuit calories', text: 'multiply across the day faster than they look.' },
          { highlight: 'Feeding guides', text: 'on the box are real guidance.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Dental bonus, not plan',
        items: [
          { highlight: 'Crunch scrapes', text: 'some plaque — a modest bonus.' },
          { highlight: 'VOHC mark', text: 'separates demonstrated claims from marketing.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do biscuits actually clean teeth?',
        answer:
          'Somewhat — the abrasive crunch removes some plaque as the pet chews, and products carrying VOHC acceptance have demonstrated that effect. But the benefit is modest compared with daily brushing and professional cleanings. Choose biscuits with dental claims by looking for the VOHC mark, and keep brushing as the real plan.',
      },
      {
        question: 'How many biscuits can my dog have per day?',
        answer:
          'Keep all treats within the roughly-ten-percent-of-daily-calories guideline that vets commonly use, and check the biscuit box\'s own feeding guide. For small dogs, that can mean surprisingly few biscuits — snap-apart styles and small sizes let you stretch the budget without stretching the waistline.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'treats/cookies': {
    heroTitle: 'Pet Cookies Buying Guide',
    heroSubheadline:
      'Decorated, celebratory, and occasion-sized — choosing pet-safe cookies and feeding them the way desserts deserve to be fed: occasionally.',
    metaDescription:
      'How to choose pet cookies: pet-safe decoration and ingredients, chocolate and sweetener dangers, portion sizes, and using celebration treats occasionally.',
    introSummary:
      'Cookies are the dessert shelf of pet treats: soft-baked, decorated, frosted, and shaped for birthdays and gotcha days. They are a genuinely fun category — pets enjoy them, and the photos write themselves — and they deserve exactly the discipline desserts deserve in a human diet: honest ingredients, safe decorations, small portions, and genuine rarity. This guide covers what makes a cookie pet-safe, the ingredients that must never appear, and how to fold celebration treats into a healthy treat budget.',
    sections: [
      {
        id: 'pet-safe-means',
        title: '1. What "pet-safe cookie" actually means',
        content:
          'A pet cookie is formulated around the ingredients that are dangerous to dogs and cats. Real chocolate must never appear — it is toxic to dogs at doses a cookie can reach. Xylitol and other sugar alcohols, common in human sugar-free baking, are acutely dangerous to dogs even in small amounts. Raisins and grapes, macadamia nuts, and caffeine are the other classic cookie-shelf toxins to screen for. Pet bakers instead build cookies around flours, oats, pumpkin, peanut butter (verified xylitol-free), meats, and cheeses, and decorate with pet-safe "icings" made from yogurt or carob-style coatings formulated for pets — sweet in a way that carries no canine or feline toxicity.',
        tips: [
          'Screen labels for chocolate, xylitol, raisins, and macadamia nuts — the cookie-shelf toxins.',
          'Peanut-butter cookies: verify xylitol-free explicitly.',
          'Pet icings are yogurt- or carob-based by design; human royal icing is sugar-heavy.',
        ],
      },
      {
        id: 'portion-discipline',
        title: '2. Portions and the celebration rule',
        content:
          'Cookies are calorie-dense and sugar-adjacent even when pet-safe, so the portion rule is strict: small pieces, big occasions. A large frosted cookie can carry a meaningful share of a small dog\'s whole daily calorie budget — break celebration cookies into pieces and let the moment carry the value, not the volume. Cookies count inside the same roughly-ten-percent treat guideline as everything else on the shelf. Diabetic pets and pets on strict weight plans should get vet-approved celebration options rather than shelf cookies.',
        tips: [
          'Break large cookies into pieces — the event is the reward.',
          'Frosted cookies are the most calorie-dense items on the treat shelf; ration hardest.',
          'Diabetic and weight-plan pets: ask the vet for a celebration-food plan.',
        ],
      },
      {
        id: 'freshness',
        title: '3. Freshness and homemade caution',
        content:
          'Soft-baked and frosted cookies carry moisture, so shelf life is shorter than dry biscuits — store sealed, check for mold on frosted items, and refrigerate fresh-baked styles as directed. Homemade pet-cookie recipes are popular and can be excellent; apply the same toxin screen to the recipe that you would to a label, and keep batches plain rather than experimental. Gifted and bakery cookies from human shops are the classic accidental exposure — the frosted dog-bone from the human bakery around the corner is usually a human cookie in dog clothing, sugar icing and all.',
        tips: [
          'Frosted cookies mold fastest — inspect before serving.',
          'Homemade is fine with the same toxin screen applied to the recipe.',
          'Human bakery "dog cookies" are usually human cookies — read before feeding.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Toxin screen first',
        items: [
          { highlight: 'Chocolate, xylitol, raisins', text: 'must never be in a pet cookie.' },
          { highlight: 'Pet-safe coatings', text: 'replace human icing by design.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Occasion discipline',
        items: [
          { highlight: 'Small pieces', text: 'carry the celebration without the calories.' },
          { highlight: 'Counted like any treat', text: 'inside the daily budget.' },
        ],
      },
      {
        icon: 'check',
        title: 'Fresh and honest',
        items: [
          { highlight: 'Sealed storage', text: 'and mold checks on frosted items.' },
          { highlight: 'Recipe screen', text: 'for homemade batches.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can my dog eat a cookie made for humans?',
        answer:
          'No — human cookies routinely contain chocolate, raisins, macadamia nuts, nutmeg, or xylitol-sweetened components, any of which can be dangerous. Even plain human sugar cookies bring sugar and butter at doses pets do not need. Keep the cookie jars separate and stock pet-formulated cookies for the celebrating.',
      },
      {
        question: 'Are yogurt and carob coatings safe for dogs?',
        answer:
          'Pet-product yogurt and carob coatings are formulated to be — carob is the traditional chocolate substitute for dogs and yogurt-based icings are made in pet-appropriate sweetness. Feed them as decoration on an occasional treat, not as a regular snack, and always screen the full ingredient list rather than trusting the coating alone.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // APPAREL & ACCESSORIES
  // =========================================================================
  'apparel-and-accessories': {
    heroTitle: 'Pet Apparel & Accessories',
    heroSubheadline:
      'Measuring for fit, separating functional gear from costume fun, and the safety rules that keep clothing a joy instead of a hazard.',
    metaDescription:
      'Shop pet apparel and accessories with confidence: chest, neck, and back measurements, functional versus decorative pieces, fit rules, and clothing safety for dogs and cats.',
    introSummary:
      'Pet apparel spans genuinely functional gear — cold-weather layers for short-coated dogs, rain protection, high-visibility walk wear, and life vests — through to pure celebration costumes and decorative accessories. Both halves are legitimate; the shopping skill is knowing which you are buying and sizing it honestly, because apparel fails in two ways: too tight restricts movement and breathing, too loose catches legs and snags. This overview covers the measuring system every apparel purchase shares, the fit rules, and the safety habits that matter once the outfit is on.',
    sections: [
      {
        id: 'measurements',
        title: '1. The three measurements that rule everything',
        content:
          'Pet apparel sizes are built from three numbers: neck girth (where a collar sits), chest girth (the widest point just behind the front legs), and back length (base of the neck to the base of the tail). Chest girth is the number that decides most garments — a roomy chest with a slim neck defines the sighthound-shaped dog that standard sizes betray. Measure with a soft tape snug against the body, write all three down, and compare them to each maker\'s own chart every single time, because size names are not standardized across brands. Between sizes, size up and adjust with straps rather than squeezing.',
        tips: [
          'Chest girth behind the front legs is the deciding measurement for most garments.',
          'Use each brand\'s own size chart — sizes are not standardized across makers.',
          'Between sizes, go up and take in with adjustable straps.',
        ],
      },
      {
        id: 'functional-vs-cosmetic',
        title: '2. Functional gear versus costume fun',
        content:
          'Functional apparel earns its place: short-coated and lean breeds genuinely need insulating layers in hard freezes, seniors shiver through winters they weathered easily at three, rain gear keeps medication-walking humans willing and dogs drier, high-visibility vests make dusk walks safer, and life vests are safety equipment, full stop. Costume apparel is celebration wear — birthdays, photos, Halloween — and it is fine, with two honest rules: brief wear, and never on a pet who finds it distressing. A pet who freezes, pant-paces, or works desperately to back out of a costume is communicating; listen and take it off.',
        tips: [
          'Short-coated breeds, seniors, and hairless pets are the real sweater-wearers.',
          'High-visibility and reflective gear is function, not fashion, for dusk walkers.',
          'Costume distress is communication — a pet who fights the outfit does not wear it.',
        ],
      },
      {
        id: 'fit-and-safety',
        title: '3. Fit rules and on-body safety',
        content:
          'The fit test is the two-finger rule everywhere the garment touches: you should slide two fingers under straps and necklines, but not more. Watch the armpits — the most common chafe point — and check that the garment never blocks potty clearance, a mistake male dogs pay for most. On-body safety rules: supervise clothed pets, remove loose buttons, tags, and dangling parts a dog can swallow, never leave a pet dressed and unattended, and remember pets cool by panting, not sweating — a dressed pet in a warm room overheats fast, so layers come off indoors. Cats and apparel mix rarely; when they do, brief and light is the standard.',
        tips: [
          'Two-finger rule at every strap; watch armpits for chafe.',
          'Never leave a dressed pet unattended — snagging and swallowing risks are real.',
          'Layers off indoors: panting pets overheat in clothes well before humans notice.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Measured, not guessed',
        items: [
          { highlight: 'Neck, chest, back', text: 'are the three numbers every chart wants.' },
          { highlight: 'Brand-specific charts', text: 'every time — sizes are not standardized.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Function first',
        items: [
          { highlight: 'Cold layers', text: 'for short coats and seniors are need, not cute.' },
          { highlight: 'Vests and reflectives', text: 'are safety equipment for walks.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safe on the body',
        items: [
          { highlight: 'Supervised wear', text: 'with no swallowable danglers.' },
          { highlight: 'Off indoors', text: 'to protect panting-cooled pets.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Does my dog need a sweater?',
        answer:
          'Possibly — short-coated breeds (whippets, boxers, bull terriers), small dogs, seniors, and hairless pets lose body heat quickly in real cold and genuinely benefit from layers during freezing walks. Thick double-coated northern breeds usually do not and can overheat in them. Watch for shivering, a tucked tail, and reluctance on cold walks — that is a dog voting for a layer.',
      },
      {
        question: 'How tight should pet clothing be?',
        answer:
          'Two fingers should slide under every strap and neckline — snug enough that nothing drags or catches a leg, loose enough that breathing and stride are free. Check the armpits after the first wear for rubbed hair, and watch that nothing interferes with potty positions.',
      },
      {
        question: 'Can cats wear clothes?',
        answer:
          'Most cats tolerate little or nothing, and that preference deserves respect — a stressed cat in a costume is not a cute photo. Light bandanas or harness-trained adventure cats wearing purpose-made cat harnesses are the realistic exceptions. Never force apparel on a cat and never leave it on unattended.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/sweaters': {
    heroTitle: 'Pet Sweaters Buying Guide',
    heroSubheadline:
      'Knit layers for dogs who genuinely run cold — sizing for a full stride, belly clearance for the boys, and fabrics that wash off the mud season.',
    metaDescription:
      'How to choose dog sweaters: chest and length measurements, knit warmth by coat type, potty clearance, fit rules, and washing knits through mud season.',
    introSummary:
      'Sweaters are the most-loved piece of functional pet apparel: a knit layer that keeps short-coated, small, senior, and lean dogs comfortable through real cold. A good one is measured, not guessed; sized for a full running stride; and easy to wash repeatedly, because sweaters live exactly where winter mud lives. This guide covers warmth levels, the fit checkpoints that decide whether a dog accepts or fights a sweater, and the small design details — belly coverage, neck style, harness compatibility — that separate a daily-worn layer from a drawer dweller.',
    sections: [
      {
        id: 'who-needs',
        title: '1. Which dogs actually need one',
        content:
          'The honest roster: short-coated and single-coated breeds (greyhounds, whippets, boxers, frenchies), small dogs whose mass loses heat fast, seniors with slowed metabolism and circulation, dogs recovering from illness or surgery, and hairless breeds. Double-coated northern dogs — huskies, malamutes, most spitz types — already wear nature\'s sweater and overheat in ours. Cold tolerance is individual: the dog who shivers, tucks tail, and refuses to walk needs the layer regardless of breed chart, and the dog who digs happily through snow may never wear one at all.',
        tips: [
          'Short coats, small bodies, and senior years are the three real sweater qualifiers.',
          'Double-coated northern breeds need sweaters approximately never.',
          'Shivering and a tucked tail on cold walks is a dog asking for one.',
        ],
      },
      {
        id: 'warmth-and-fabric',
        title: '2. Warmth, knit, and fabric choices',
        content:
          'Sweater warmth comes from knit density and fiber. Loose knits breathe and suit cool autumn walks; dense knits and fleece-lined styles are for freezing weather. Wool insulates beautifully even when damp but demands careful washing; acrylic and polyester knits machine-wash endlessly and dry fast, which — for a garment that collects mud, salt, and drool — is the practical choice for daily wear. Whatever the fiber, the wash label is the purchase decider: a sweater that cannot survive a hot cycle cannot stay hygienic through a real winter.',
        tips: [
          'Match knit density to the season — loose for autumn, dense for freezes.',
          'Machine-washable synthetics survive real winters of mud; wool demands care.',
          'Read the wash label before buying — hygiene is non-negotiable.',
        ],
      },
      {
        id: 'fit-details',
        title: '3. Fit details that decide daily wear',
        content:
          'The chest girth decides the size; the details decide whether the dog tolerates it. Neck openings should be generous or slit-style — pulled-over-the-head garments meet dog opinion fast. Belly coverage warms the core but needs a potty cutout or high rear clearance for male dogs, who otherwise soil the sweater on every walk. The sweater should end short of the tail and leave the full stride free — watch the first run, because a leg-catching knit gets shredded or fought. If the dog walks in a harness rather than collar, look for sweaters with a harness-slot back or buy to fit smoothly under the harness and feed the leash through.',
        tips: [
          'Slit or wide neck openings spare you the over-the-head struggle.',
          'Males need a potty cutout or high belly clearance.',
          'Harness-slot backs are the detail that makes sweater-plus-harness walking work.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Warmth by need',
        items: [
          { highlight: 'Short coats & seniors', text: 'run genuinely cold and benefit most.' },
          { highlight: 'Dense knits', text: 'for freezes; loose knits for autumn.' },
        ],
      },
      {
        icon: 'check',
        title: 'Fit for motion',
        items: [
          { highlight: 'Chest girth', text: 'sizes the sweater; stride freedom decides approval.' },
          { highlight: 'Potty clearance', text: 'keeps males dry and sweaters wearable.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Wash-survivable',
        items: [
          { highlight: 'Mud-season reality', text: 'means machine-washable wins.' },
          { highlight: 'Dense synthetics', text: 'dry fast between walks.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I measure my dog for a sweater?',
        answer:
          'Measure chest girth at the widest point just behind the front legs, back length from the base of the neck to the base of the tail, and neck girth where a collar sits. Compare all three to the maker\'s chart — chest governs, and between sizes you size up and adjust with straps.',
      },
      {
        question: 'Should the sweater come off indoors?',
        answer:
          'Yes, generally — dogs cool themselves by panting, not sweating, and a dressed dog in a heated room overheats before you notice. Treat sweaters like your own coat: on for the cold, off at the door, and always off for unsupervised time.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/raincoats': {
    heroTitle: 'Pet Raincoats Buying Guide',
    heroSubheadline:
      'Waterproofing that is real, hoods that do not blind, and fits that clear the harness — choosing rain gear dogs will actually wear in weather.',
    metaDescription:
      'How to choose dog raincoats: water-resistant versus waterproof ratings, hood and belly coverage, reflective details, harness compatibility, and quick-dry care.',
    introSummary:
      'A raincoat keeps the walking schedule alive when the sky will not cooperate — for medication-walk dogs, dogs who refuse to toilet in rain, and humans whose willingness shrinks with the weather. The good ones are honest about waterproofing, keep visibility and hearing clear, fit over the harness the dog already walks in, and dry fast enough for the next walk. The bad ones soak through in minutes or become vision-blocking tubes the dog refuses. This guide separates the two.',
    sections: [
      {
        id: 'waterproofing',
        title: '1. Water-resistant versus waterproof',
        content:
          'Water-resistant coatings shed light drizzle and damp grass; true waterproof raincoats — taped or welded seams, coated fabric, storm flaps over zippers — hold up in sustained rain. The seam construction is where cheap coats fail first: water wicks through stitching lines even when the fabric beads perfectly. Look for seam-sealing language, a storm flap over the main closure, and a tail-end that channels water off rather than letting it wick into belly straps. For dogs who only see drizzle, water-resistant is fine and breathes better; for real rain climates, pay for the waterproof build.',
        tips: [
          'Sealed or taped seams are the difference between beading fabric and a soaked dog.',
          'Storm flaps over zippers stop the classic leak point.',
          'Light drizzle tolerance: water-resistant is fine. Sustained rain: full waterproof.',
        ],
      },
      {
        id: 'design-details',
        title: '2. Hoods, visibility, and belly coverage',
        content:
          'Hoods look adorable and mostly fail — many dogs refuse them, and anything that pins ears or limits peripheral vision creates the head-shaking escape attempt that ends the walk. Detachable or drop-back hoods are the workable compromise. Belly coverage keeps the underside dry, where wet grass soaks upward, but males again need a potty cutout or high clearance. Reflective piping and bright colors are not decoration on rain gear: rain means low light, glare, and drivers with wipers and limited vision, so be seen. A leash-slit or harness-compatible back keeps the raincoat compatible with how the dog actually walks.',
        tips: [
          'Detachable hoods beat fixed ones; never pin the ears or block peripheral vision.',
          'Reflective detail is a safety feature in rain\'s low light and glare.',
          'Belly panels protect against wet grass; males need the cutout.',
        ],
      },
      {
        id: 'fit-and-care',
        title: '3. Fit, lining, and drying between walks',
        content:
          'Raincoats are worn over the dog\'s regular gear, so size for the harness underneath — check the chest measurement with the harness on. Adjustable belly straps take in the slack between sizes. A soft mesh or thin fabric lining keeps the coat from clinging to wet fur and speeds drying; unlined coated fabric can feel clammy against the coat. Between walks, hang it to dry fully — a crumpled damp raincoat grows the mildew smell that transfers to the dog. Wipe muddy hems rather than full-washing constantly; save the machine wash for when it is genuinely due, per the label.',
        tips: [
          'Size over the harness the dog actually wears on rainy walks.',
          'Thin linings stop the clammy cling against wet fur.',
          'Hang-dry fully between walks — crumpled damp coats mildew.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Real waterproofing',
        items: [
          { highlight: 'Sealed seams', text: 'or the fabric beads while the dog soaks.' },
          { highlight: 'Storm flaps', text: 'close the zipper leak.' },
        ],
      },
      {
        icon: 'check',
        title: 'Designed for walking',
        items: [
          { highlight: 'Harness-compatible', text: 'backs with leash slits.' },
          { highlight: 'Reflective trim', text: 'for low-light rain visibility.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Dried and ready',
        items: [
          { highlight: 'Fast-dry linings', text: 'keep the walking schedule moving.' },
          { highlight: 'Hang-dry habit', text: 'prevents mildew transfer to the coat.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Will a raincoat actually keep my dog dry?',
        answer:
          'A properly waterproof one with sealed seams keeps the torso and much of the legs dry in sustained rain; water-resistant styles handle drizzle and wet grass. Legs, paws, and heads stay exposed in most designs — that is what towels are for. The coat\'s job is keeping the core warm and dry, which is what prevents the wet-dog chill.',
      },
      {
        question: 'My dog hates the hood. Do we need one?',
        answer:
          'No — and most dogs vote against hoods because they pin ears and block peripheral vision. Detachable or drop-back hoods give you the option without the fight, and dogs who need head coverage in driving rain are usually better served by walking routes with cover and a quicker pace.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/lifejackets': {
    heroTitle: 'Pet Life Jackets Buying Guide',
    heroSubheadline:
      'Safety equipment, not swimwear — buoyancy ratings, grab handles, bright colors, and the fit checks that matter when the water is not a pool.',
    metaDescription:
      'How to choose dog and cat life jackets: buoyancy for the pet\'s weight, grab handles for rescue, bright colors, fit and adjustment, and supervised-swim rules.',
    introSummary:
      'A life jacket is the one apparel purchase where the buying decisions are safety decisions. Dogs tire in open water, get pulled by currents, panic at drop-offs, and sink when they do — including breeds that swim confidently in pools. Cats swim poorly and go under fast. The features that matter are real buoyancy matched to weight, a grab handle that supports the full animal, high-visibility color, and a fit that keeps the head above water when the pet is not helping. This guide walks each one, plus the supervision rules that no jacket replaces.',
    sections: [
      {
        id: 'buoyancy-rating',
        title: '1. Buoyancy matched to weight',
        content:
          'Life jackets list weight ranges they are rated to float — take them seriously and stay inside the range with margin, not at the edge. The buoyancy should be distributed so the pet floats level or slightly head-up, not tail-up: underbelly foam panels do this, while jackets that only float the back can leave a tired dog\'s head low. Note that even strong-swimming breeds need honest buoyancy when the water is cold, moving, or far from shore, because swim ability lasts exactly as long as the muscles do. Cats need cat-specific vests with proportioned float panels — small-dog jackets do not fit feline bodies.',
        tips: [
          'Stay well inside the stated weight range, never at its edge.',
          'Underbelly foam floats the pet level or head-up — back-only flotation does not.',
          'Cat vests are proportioned for cats; small-dog sizes do not substitute.',
        ],
      },
      {
        id: 'grab-handle-visibility',
        title: '2. The grab handle and visibility',
        content:
          'The back grab handle is the feature you buy for the day you hope never happens: a sturdy, well-stitched handle that lets you lift the full weight of a wet animal out of the water in one motion — off a boat, over a pool edge, out of a current. Test it with a firm pull before the first swim. Bright colors (orange, yellow, red) plus reflective panels make a low-floating head visible to boaters and from shore; in moving water and low light, visibility is half the rescue. A D-ring on the handle area lets the jacket carry a leash for dockside control.',
        tips: [
          'Load-test the grab handle with a firm two-hand pull before swimming season.',
          'Bright color plus reflective panels — a floating head is hard enough to see already.',
          'A D-ring for a leash makes dockside handling far easier.',
        ],
      },
      {
        id: 'fit-and-use',
        title: '3. Fit, introduction, and the rules that never change',
        content:
          'Fit the jacket snug — two fingers under the straps, no more — with adjustability at the belly so it cannot ride up over the head when wet, and check that it never binds the front-leg movement that powers the swim. Introduce the jacket on land with treats well before any water day, because a dog meeting the vest at the boat ramp is a dog fighting the vest in the water. Then the standing rules: a life jacket never replaces supervision; pets swim only where you would enter the water yourself; pools get fences; and cold water saps swimmers faster than warm. After chlorinated or saltwater swims, rinse the jacket and let it dry fully to keep the flotation and fasteners honest.',
        tips: [
          'Snug fit with belly adjustment — wet jackets ride up when loose.',
          'Introduce the jacket on land with treats, days before the water.',
          'Rinse after pool and ocean swims; dry fully to protect flotation and buckles.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Flotation that fits',
        items: [
          { highlight: 'Inside the weight range', text: 'with margin, always.' },
          { highlight: 'Belly foam', text: 'keeps the head up when the pet is tired.' },
        ],
      },
      {
        icon: 'check',
        title: 'Built for rescue',
        items: [
          { highlight: 'Load-tested handle', text: 'that lifts the whole wet animal.' },
          { highlight: 'Bright + reflective', text: 'so boaters and shore see a low head.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Supervision unchanged',
        items: [
          { highlight: 'Jackets are backup', text: 'never a license to swim unsupervised.' },
          { highlight: 'Water rules', text: 'swim only where you would enter yourself.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Does my dog need a life jacket if she swims well?',
        answer:
          'In pools and calm shallows, often no. In lakes, rivers, boats, or the ocean — yes. Strong swimmers tire, currents pull, cold water saps muscles, and a dog that falls from a boat far from shore needs flotation that outlasts its stamina. The jacket is stamina insurance; the grab handle is rescue insurance.',
      },
      {
        question: 'How do I know the life jacket fits correctly?',
        answer:
          'Two fingers slide under every strap; the jacket cannot rotate or slide backward over the head when you gently pull the shoulders; the front legs swing freely; and in shallow water the pet floats level or head-up without effort. Watch the first swim closely — riding up, twisted straps, or paddling that seems labored mean the fit needs work.',
      },
      {
        question: 'Can cats wear life jackets?',
        answer:
          'Cat-specific vests exist and work for boat cats and supervised water-adjacent households. They must be truly cat-proportioned with light flotation, and the introduction needs even more patience than a dog\'s — many cats object to any garment, so acclimate on land with treats and zero pressure.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/shirts': {
    heroTitle: 'Pet Shirts Buying Guide',
    heroSubheadline:
      'Breathable everyday layers — cotton-blend comfort, honest fit through the chest, and knowing what a shirt can and cannot do.',
    metaDescription:
      'How to choose pet shirts: breathable fabrics, chest and length measurements, potty clearance, medical coverage with vet approval, and supervised wear rules.',
    introSummary:
      'Shirts are the light end of pet apparel: cotton-blend tees and light layers that keep short coats dusted-off, reduce a modest amount of hair transfer onto furniture, serve as a soft base layer under sweaters, and — with a veterinarian\'s approval — sometimes cover surgical sites or skin conditions that should not be licked. What a shirt is not: sun protection comparable to shade, a medical device, or a substitute for managing the underlying problem. Choosing well means breathable fabric, an honest fit, and the same supervised-wear discipline as any pet garment.',
    sections: [
      {
        id: 'fabrics',
        title: '1. Fabrics for skin and season',
        content:
          'Cotton and cotton-blend knits breathe, feel soft against skin, and wash at high heat — the everyday choice. Polyester performance knits dry faster and suit rainy-adjacent wear but can run warmer. Avoid heavy, stiff, or sequined fabrics entirely: they restrict movement, and anything scratchy or glued-on invites chewing. For pets with sensitive skin, seamless and tagless constructions are worth hunting for. White and light shirts show mud; dark shirts show hair — choose based on which problem your household would rather launder.',
        tips: [
          'Cotton blends breathe and wash hot — the daily-driver fabric.',
          'Skip stiff, heavy, or glued-on embellishment; pets chew it.',
          'Sensitive skin: tagless and seamless styles are worth the search.',
        ],
      },
      {
        id: 'fit',
        title: '2. Fit and movement',
        content:
          'The shirt sizes off chest girth, with back length keeping the hem clear of the tail and potty areas. The neck opening should be wide or slit-style — dogs famously resent the over-the-head fight. Watch the armpit seams after the first long wear: they are the first rub point, and a hairless or reddened armpit after a walk means the fit needs adjusting. The stride test decides everything: on the first wearing, let the pet run — a shirt that catches forelegs or rides sideways gets fought off, and the fight is the memory that ruins the next wearing too.',
        tips: [
          'Chest girth governs; wide or slit necks spare the struggle.',
          'Armpit seams are the first chafe point — check after the first walk.',
          'The first run is the acceptance test for any shirt.',
        ],
      },
      {
        id: 'honest-limits',
        title: '3. What shirts can and cannot do',
        content:
          'Shirts reduce hair transfer modestly, keep cleanish dust off bellies, layer under outerwear, and can protect a vet-approved healing site from licking when your veterinarian signs off — as an e-collar or recovery-suit alternative, that approval matters, because some wounds need air, not fabric. They do not provide reliable sun protection for skin-cancer-prone pets — that is a veterinary conversation about pet-safe sun products and shade management. And hair containment only works on the torso: the dust a shirt collects on a walk transfers to furniture anyway. Enjoy shirts for comfort, modest function, and style — with supervised wear and layers-off indoors, always.',
        tips: [
          'Post-surgical coverage only with your vet\'s explicit go-ahead.',
          'Sun protection is a vet conversation, not a T-shirt\'s job.',
          'Supervised wear, off indoors — same rules as every garment.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Comfort-built',
        items: [
          { highlight: 'Breathing fabrics', text: 'and tagless construction for daily wear.' },
          { highlight: 'Stride-tested fit', text: 'from the first wearing.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Modest, honest function',
        items: [
          { highlight: 'Base layer', text: 'under sweaters, light hair-and-dust management.' },
          { highlight: 'Vet-approved', text: 'site coverage when a wound allows fabric.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Wear discipline',
        items: [
          { highlight: 'Off indoors', text: '— panting pets overheat quietly.' },
          { highlight: 'No embellishment', text: 'that a bored dog can chew and swallow.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do shirts help with pet hair on furniture?',
        answer:
          'Modestly — they contain torso hair while worn and cut down on direct coat-to-sofa contact. But hair from legs, heads, and tails still lands, and the shirt itself becomes a hair-carrier to the wash. They are a partial reduction, not a solution; wash them hot and often.',
      },
      {
        question: 'Can my dog wear a shirt instead of a cone after surgery?',
        answer:
          'Sometimes — recovery-style bodysuits are purpose-made for it, and some vets approve a light shirt for certain healing sites. But it is your veterinarian\'s call, because some incisions need air, pressure-free healing, or full lick-prevention a shirt cannot give. Ask before substituting anything for the e-collar.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/hoodies': {
    heroTitle: 'Pet Hoodies Buying Guide',
    heroSubheadline:
      'The comfort layer — fleece warmth for chilly houses and cool evenings, with hoods that behave and fits that survive the washer.',
    metaDescription:
      'How to choose pet hoodies: fleece warmth levels, detachable or small hoods, chest sizing, potty clearance, and machine-washable comfort layers.',
    introSummary:
      'Hoodies are the casual middle layer of pet apparel: warm as a light sweater, easier to put on, and cut for lounging rather than expeditions. They suit chilly houses, cool-season porch sitting, post-bath warmth, and the aesthetic joy of a dog in a hoodie, which is a legitimate reason in itself. The buying decisions are warmth level, hood behavior — most dogs prefer tiny or detachable hoods — and the same chest-girth fit and washability rules that govern every pet garment.',
    sections: [
      {
        id: 'warmth-use',
        title: '1. Warmth level and where hoodies fit',
        content:
          'Fleece hoodies sit between a shirt and a serious sweater in warmth: right for cool houses, autumn walks, post-grooming warmth, and senior dogs who shiver mildly indoors. For hard-freeze outdoor walks they layer under (not instead of) a proper coat. Lighter fashion-weight fleece suits indoor lounging; heavier plush fleece earns outdoor minutes. The same dogs who need sweaters need hoodies — short coats, small bodies, seniors, hairless — and the same dogs who never will: the double-coated northern crew.',
        tips: [
          'Hoodies are the indoor-comfort and cool-evening layer, not the freeze-layer.',
          'Layer under a proper windproof coat for genuinely cold walks.',
          'Post-bath and post-grooming warmth is a hoodie\'s honest best job.',
        ],
      },
      {
        id: 'hood-behavior',
        title: '2. Hoods most dogs will actually accept',
        content:
          'Full hoods pinned by drawstrings or ears-flattened designs meet dog resistance — anything that restricts ear movement reads as a trap. The workable hood spectrum: tiny decorative hoods that sit behind the ears, drop-back hoods that rest on the shoulders, and detachable hoods that give the option without the commitment. Skip drawstrings entirely on pet garments — they are a snagging hazard with zero benefit. Whatever the hood, the neck opening rules remain: wide or slit-style, never a tight pull-over.',
        tips: [
          'Small, drop-back, or detachable hoods are the accepted designs.',
          'No drawstrings on pet apparel — snag hazard, no benefit.',
          'Wide or slit necks, same as every other garment.',
        ],
      },
      {
        id: 'fit-care',
        title: '3. Fit, potty clearance, and washing',
        content:
          'Chest girth sizes the hoodie; belly coverage keeps the core warm but males need the potty cutout or high clearance yet again. Fleece stretches with wear — size for a snug start, not a roomy one, or the hoodie sags into a dragging hem by month two. Fleece collects hair impressively, so machine-washable at warm or hot is the practical requirement; wash inside-out to protect the outer face, and skip fabric softener, which flattens fleece pile over time. Off indoors and never unsupervised, the standing garment rules.',
        tips: [
          'Fleece relaxes — buy snug, not roomy.',
          'Wash inside-out without softener to keep the pile alive.',
          'Potty cutout for the boys, as always with belly coverage.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Comfort-first layer',
        items: [
          { highlight: 'Chilly houses', text: 'and post-bath warmth are hoodie territory.' },
          { highlight: 'Seniors & short coats', text: 'are the clientele.' },
        ],
      },
      {
        icon: 'check',
        title: 'Hood cooperation',
        items: [
          { highlight: 'Tiny or detachable', text: 'hoods dogs accept.' },
          { highlight: 'Ear freedom', text: 'is the line between worn and fought.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Wash realities',
        items: [
          { highlight: 'Inside-out washing', text: 'keeps fleece functional.' },
          { highlight: 'Snug purchase', text: 'compensates for fleece stretch.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Is a hoodie warm enough for winter walks?',
        answer:
          'For cool-season walks and chilly indoor days, yes. For hard freezes, wind, and sustained cold — especially with short-coated dogs — a hoodie layers under a windproof insulated coat rather than standing alone. Think of it as the mid-layer in a system, exactly as you would wear one.',
      },
      {
        question: 'My dog shakes his head constantly in the hoodie. Why?',
        answer:
          'The hood is bothering his ears — either too tight, pinned, or restricting the ear movement dogs rely on for expression and sound. Go hoodless, drop the hood back, or choose a tiny decorative hood. Head-shaking is the precursor to the full backing-out escape attempt.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/sunglasses': {
    heroTitle: 'Pet Eyewear Buying Guide',
    heroSubheadline:
      'Goggles that protect wind and debris — sizing the straps, checking the venting, and the slow positive introduction that decides whether they get worn.',
    metaDescription:
      'How to choose dog goggles and pet sunglasses: real protection uses like wind, debris, and light sensitivity; UV labeling; strap comfort; and gradual introduction.',
    introSummary:
      'Pet eyewear is a real protective category with a specific clientele: dogs riding in open vehicles or on bikes where wind and debris hit unprotected eyes, dogs with light sensitivity or eye conditions under veterinary guidance, and working dogs in dusty environments. For everyone else it is a costume worn for seconds and a photo. The products that work look like goggles — shatterproof lenses, vented frames that resist fogging, adjustable chin and head straps — and they only work on dogs introduced to them patiently. This guide covers the real uses, the fit, and the introduction protocol.',
    sections: [
      {
        id: 'real-uses',
        title: '1. What eyewear genuinely does',
        content:
          'Wind and debris are the honest use case: a dog with its face in the wind on a bike basket, in an open car, on a boat, or on an ATV is catching grit, dust, and insects at speed, and goggles genuinely shield. Dogs with diagnosed light sensitivity, recovering eye conditions, or breeds with prominent eyes vulnerable to injury sometimes get eyewear recommendations from veterinary ophthalmologists — that guidance is specific to the eye, so take it from the vet, not the shelf. Fashion sunglasses without venting, real straps, and impact-rated lenses are photo props, and that is fine — as long as nobody pretends otherwise.',
        tips: [
          'Open-vehicle riders and dusty-condition workers are the real customers.',
          'Light-sensitivity and eye-condition use comes from veterinary guidance.',
          'Unvented, strapless "fashion" pairs are photo props — treat them that way.',
        ],
      },
      {
        id: 'fit-and-optics',
        title: '2. Fit, venting, and lens honesty',
        content:
          'Dog goggles size by the eye-to-eye measurement and the head shape — brachycephalic (flat-faced) breeds need styles designed for their faces, and deep-muzzled dogs need lens cups that clear the nose. Venting matters more than tint: sealed lenses fog within seconds on a panting dog, and fogged goggles are useless and hated. Straps should adjust at both the chin and back of head, holding firm without pressing the eye rims. On lenses, look for stated UV protection and impact-resistant polycarbonate-style materials — real eyewear says what it does. Avoid dark tints on indoor and low-light use, because dogs navigate light differently than humans.',
        tips: [
          'Fogging is the failure mode — vented frames are mandatory.',
          'Brachycephalic breeds need flat-face-specific fits.',
          'UV and impact claims should be stated, not implied.',
        ],
      },
      {
        id: 'introduction',
        title: '3. The introduction that decides everything',
        content:
          'Eyewear gets accepted or rejected in the introduction, and rushing it permanently poisons the association. Start with the straps only — no lenses near the eyes — worn for seconds with high-value treats. Graduate to a second or two of lens-on, treat, lens-off, many short reps across days. Never force the frames onto a fighting dog. Accepted goggles still deserve periodic wear with monitoring: check for rubbed hair at the straps, redness around the eyes, and any sign the dog is pawing at them. And eyewear never substitutes for veterinary care of an actual eye problem — squinting, cloudiness, or discharge get a vet, not goggles.',
        tips: [
          'Straps-first introduction with treats, across days, before lenses-on.',
          'Forcing eyewear onto a fighting dog teaches permanent refusal.',
          'Eye symptoms get a vet visit — goggles are not eye care.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Protection where real',
        items: [
          { highlight: 'Wind & debris', text: 'on open vehicles is the honest use case.' },
          { highlight: 'Vet-guided wear', text: 'for specific eye conditions.' },
        ],
      },
      {
        icon: 'check',
        title: 'Fit and optics',
        items: [
          { highlight: 'Vented frames', text: 'or the lenses fog instantly.' },
          { highlight: 'UV + impact ratings', text: 'stated on real eyewear.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Patient introduction',
        items: [
          { highlight: 'Straps first', text: 'with treats, in seconds-long sessions.' },
          { highlight: 'No forcing', text: '— force teaches permanent refusal.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do dogs need sunglasses for bright sunlight?',
        answer:
          'Ordinary bright days: no — dogs squint and seek shade naturally, and dark tints can interfere with normal navigation. Specific conditions — diagnosed light sensitivity, some healing eye injuries, veterinary ophthalmologist guidance — are the exceptions, and those recommendations come with specifics. For the rest, a hat-brim\'s worth of shade or a shady path does more good.',
      },
      {
        question: 'How do I keep dog goggles from fogging?',
        answer:
          'Buy vented frames designed for airflow around panting breath, keep the lenses clean, and wipe them with an anti-fog product made for the lens material if the maker recommends one. Fogging that persists means the fit channels breath across the lens — adjust the nose bridge position or try a different face-shape design.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/hats': {
    heroTitle: 'Pet Hats Buying Guide',
    heroSubheadline:
      'Mostly joy, briefly worn — honest sun-adjacent benefits, safe designs that respect ears and eyes, and sun protection that actually works.',
    metaDescription:
      'How to choose pet hats: brief supervised wear, ear and vision freedom, safe materials, and veterinary-backed sun protection for hairless and light-skinned pets.',
    introSummary:
      'Pet hats are celebration wear with a sliver of function: a brim can shade the eyes briefly, and sun-conscious pet parents reach for them on bright days. The honest picture is that dogs and cats regulate body temperature by panting, not sweating, and their ears and hearing matter more than any brim\'s benefit — so hats are worn in minutes-long doses, supervised, and never blocking ear movement or vision. For genuine sun protection of hairless, white-coated, and light-skinned pets, the effective tools are shade, timing, and pet-formulated sunscreen — a veterinary conversation, because human sunscreens can be dangerous to pets.',
    sections: [
      {
        id: 'what-hats-do',
        title: '1. What hats honestly do and do not',
        content:
          'A brim does shade a dog\'s eyes and face somewhat — in the way a visor shades yours. That is real but modest, and it comes with trade-offs dogs feel immediately: a hat changes the pressure on their head, can block their overhead vision, and can muffle or trap the ears they use to locate sound. Hats also add heat — and pets cool by panting, so anything insulating the head works against that on a genuinely hot day. The realistic role is a brief, supervised, photo-or-parade garment, with shade and timing doing the real sun work on hot days.',
        tips: [
          'Brim shade is real but modest — shade and timing do the heavy lifting.',
          'Hats trap heat pets cannot shed by sweating; keep hot-day wear minimal.',
          'Overhead vision and free ears are the non-negotiables of any design.',
        ],
      },
      {
        id: 'safe-designs',
        title: '2. Safe designs and materials',
        content:
          'The best pet hats secure with a soft chin strap or adjustable headband — never elastic that digs, and never anything pinned into hair or fur. Ears must be free: designs with ear holes or that sit behind the ears beat designs that flatten them, and a dog working to shake a hat off will win eventually. Materials should be light, breathable cotton-family fabrics; skip plastic, glued decorations, and anything small enough to detach and swallow — the swallowing audit applies to every pet garment. Introduce hats the way eyewear is introduced: seconds of wear, treats, gradual building, zero forcing.',
        tips: [
          'Soft adjustable straps; nothing that pins or flattens ears.',
          'Light breathable fabrics — no plastic shells on warm days.',
          'Seconds-first introduction with treats; forcing teaches refusal.',
        ],
      },
      {
        id: 'real-sun-protection',
        title: '3. Real sun protection for at-risk pets',
        content:
          'Hairless breeds, pets with thinning coats, white-coated dogs and cats, and light-skinned noses and ear tips carry genuine sun-damage risk, and the effective protections are behavioral and veterinary: shade during peak hours, sun-protective clothing rated for fabric UV protection where the pet tolerates it, and pet-formulated sunscreens on exposed skin. Never use human sunscreen on pets — ingredients like zinc oxide are toxic when licked off, and pets lick everything. A veterinary guidance visit sets the right plan for a genuinely at-risk pet, and the hat stays a charming accessory beside it.',
        tips: [
          'Peak-hour shade beats every wearable for at-risk pets.',
          'Pet-formulated sunscreen only — human formulas carry lick-toxic ingredients.',
          'UV-rated sun shirts protect far more area than any brim.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Worn for joy',
        items: [
          { highlight: 'Brief supervised', text: 'wear is the role of pet hats.' },
          { highlight: 'Free ears and vision', text: 'are design non-negotiables.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safety audited',
        items: [
          { highlight: 'Soft straps only', text: '— no pinning, no digging elastic.' },
          { highlight: 'Nothing swallowable', text: 'trims, buttons, or glued parts.' },
        ],
      },
      {
        icon: 'check',
        title: 'Sun protection done right',
        items: [
          { highlight: 'Shade and timing', text: 'are the real tools on bright days.' },
          { highlight: 'Vet-guided', text: 'pet sunscreen for at-risk coats and skin.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I put sunscreen made for humans on my dog?',
        answer:
          'No — human sunscreens commonly contain zinc oxide and other ingredients that are toxic to pets when ingested, and pets lick anything applied to their skin. If your pet needs sun protection — hairless breeds, thin coats, light noses — use a sunscreen formulated for pets and apply your veterinarian\'s guidance.',
      },
      {
        question: 'How long can my pet wear a hat?',
        answer:
          'Minutes, supervised — long enough for the photo, the parade lap, or the brief sunny stretch. Watch for head-shaking, pawing, or freezing: those are the signals it is coming off. And skip hats entirely on genuinely hot days, since they trap heat pets cannot shed.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/hair-accessories': {
    heroTitle: 'Pet Hair Accessories Buying Guide',
    heroSubheadline:
      'Bows, bands, and clips that keep hair out of eyes — gentle materials, no-tightness rules, and the daily-release habit that protects the coat.',
    metaDescription:
      'How to choose pet hair accessories: gentle non-slip bands, keeping eyes and vision clear, avoiding tight elastic, and removing accessories before play and sleep.',
    introSummary:
      'Hair accessories are functional grooming tools in cute clothing: a topknot keeps hair out of a shih tzu\'s eyes, a bow hitches a ride on the work the topknot already does. The category is safe and pleasant when three rules hold — nothing tight enough to pull, nothing small enough to swallow unnoticed, and nothing worn unattended. This guide covers the materials that hold without damage, the placement that keeps vision clear, and the daily habits that make accessories coat-friendly.',
    sections: [
      {
        id: 'function-first',
        title: '1. The function is vision, not decoration',
        content:
          'Long-faced breeds — shih tzus, maltese, yorkies, lhasa apsos, and their mixes — live with hair that grows into the eye line, causing irritation, tearing, and tear staining. The topknot is the classic solution: hair gathered above the eyes and secured, keeping the cornea clear and the face cleaner. The bow or clip decorates the functional knot. Cats occasionally wear gentle bands for the same reason, with far less patience for the process. When an accessory keeps hair off the eyes, it is grooming equipment; when it cannot hold a topknot, it is a photo prop.',
        tips: [
          'Accessories ride on functional topknots — the knot does the work.',
          'Hair in the eyes causes tearing and staining; clearing it is real care.',
          'Cats tolerate brief, gentle wear at most.',
        ],
      },
      {
        id: 'materials-gentleness',
        title: '2. Materials: hold without damage',
        content:
          'The band or clip must hold through head-shakes without wrenching hair. Soft fabric-covered elastics and silicone-style no-slip bands hold gently; plain rubber bands and metal clips pull and tear hair on removal — avoid both. Bows should attach to the band or clip, not add independent grip of their own. Whatever the material, placement sits above and behind the eyes, never in the vision line, and never so low it drags lids. Check tightness with the two-finger spirit of the rule: no skin or hair pulled taut, and the pet not working to shake it free.',
        tips: [
          'Fabric-covered or no-slip bands; never bare rubber or metal-pull clips.',
          'Placement above and behind the eyes — never in the vision line.',
          'If the pet fights it, it pulls — reband looser or relocate.',
        ],
      },
      {
        id: 'daily-habits',
        title: '3. Daily habits and safety',
        content:
          'Release topknots daily — hair left banded for days mats at the base and breaks, creating the damage the accessory was meant to prevent. Brush the section before re-banding. Remove all accessories before sleep, play with other pets, crates, and unsupervised time: small parts are swallowing hazards, and bands left in coat overnight tangle tight. Inspect bows for loose crystals, glued trims, and small decorations that could detach — the swallow audit again. For kittens and puppies, skip accessories entirely until the adult coat and the patience arrive.',
        tips: [
          'Release and re-band daily — overnight banding mats and breaks hair.',
          'Off before sleep, play, crates, and any unsupervised time.',
          'Inspect for loose decorations; kittens and puppies wear none at all.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Gentle by design',
        items: [
          { highlight: 'No-slip soft bands', text: 'hold without tearing hair.' },
          { highlight: 'Vision clear', text: '— placement above and behind the eyes.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Daily rhythm',
        items: [
          { highlight: 'Release nightly', text: 'and brush before re-banding.' },
          { highlight: 'Off for play', text: 'and all unsupervised time.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Swallow-audited',
        items: [
          { highlight: 'No loose trims', text: 'or detachable decorations.' },
          { highlight: 'Nothing on babies', text: '— adult coats and patience first.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How tight should a topknot be?',
        answer:
          'Holding but never pulling — the band secures the gathered hair without dragging skin or causing the pet to shake, paw, or flatten ears in discomfort. If you can see skin tented or the pet is working to remove it, reband looser. Comfort today, coat integrity for years.',
      },
      {
        question: 'Can I leave bows in overnight?',
        answer:
          'No — overnight banding mats hair at the base, and mats at the band line are the painful ones to remove. Release topknots each evening, brush the section, and re-band in the morning. The daily minute protects both the coat and the accessory\'s whole purpose.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/dresses': {
    heroTitle: 'Pet Dresses Buying Guide',
    heroSubheadline:
      'Celebration wear sized honestly — chest and length measurements, stride-test fits, potty-clearance hems, and brief supervised wear.',
    metaDescription:
      'How to choose pet dresses: chest girth and back-length sizing, stride and potty clearance, lightweight fabrics, and safe supervised wear for special occasions.',
    introSummary:
      'Dresses are the formal end of pet apparel: photos, birthdays, weddings-adjacent events, and the joy of a very good girl dressed like a very good girl. The category is safe and fun under the standard apparel discipline — honest measurements, a fit that leaves the stride completely free, a hem that clears potty positions, light breathable fabric, brief supervised wear, and immediate respect for any pet who says no. This guide covers the sizing, the fit checks, and the safety rules.',
    sections: [
      {
        id: 'sizing',
        title: '1. Sizing dresses honestly',
        content:
          'Dresses size off chest girth and back length, and the back length matters more here than in any other garment: the hem must end clear of both the potty area and the tail, or the dress soils itself on the first wearing — a particular issue for male dogs, who many dress styles simply do not serve well. Deep-chested breeds need styles cut for a deep chest; standard charts that fit the neck will strangle the chest. Between sizes, size up and take in with adjustable straps, and check whether the style has any closure at all — pull-over dresses need generous neck openings for dogs who resent the head-tunnel.',
        tips: [
          'Hem must clear potty positions and the tail — the classic dress failure.',
          'Deep-chested breeds need deep-chested cuts; standard charts will not do.',
          'Generous necks on pull-overs; adjustable straps on everything.',
        ],
      },
      {
        id: 'fit-and-motion',
        title: '2. The stride and run test',
        content:
          'A dress is approved or rejected by movement, not by the mirror. After fitting, let the pet walk, then run: the skirt must not catch forelegs on the stride, the bodice must not rotate sideways, and the pet must be able to lower their head to the floor to eat or sniff — a dress that prevents the sniff walk is a dress that comes off. Watch the potty positions on the first wearing: a squat that drags the hem through the result ruins the garment and the laundry day both. If any motion is restricted, adjust or upsize before the event, not during it.',
        tips: [
          'First-fit protocol: walk, run, head-to-floor, potty position.',
          'Foreleg-catching skirts get taken in or hemmed up.',
          'Adjust before the event — never troubleshoot at the party.',
        ],
      },
      {
        id: 'fabric-safety',
        title: '3. Fabric, decoration, and wear rules',
        content:
          'Light, breathable fabrics — cotton blends and soft knits — keep formal wear comfortable for the minutes-to-an-hour that pets wear dresses. Tulle and netting read as fancy and feel scratchy; line them or keep sessions short. The swallow audit is stricter here than anywhere in apparel: sequins, beads, glued flowers, and dangling trims are exactly the small detachable parts that bored dogs find and swallow, so inspect construction before every wearing and repair or retire anything loose. Supervised wear only, off indoors unless photos demand otherwise, and the standing respect rule: a pet who freezes, paces, or works the dress off is voting — honor it.',
        tips: [
          'Cotton blends for comfort; tulle only for short sessions.',
          'Sequins and glued trims get a pre-wearing inspection every time.',
          'A distressed pet takes the dress off — the vote is final.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Sized to the body',
        items: [
          { highlight: 'Chest and length', text: 'with potty-clearing hems.' },
          { highlight: 'Deep-chest cuts', text: 'for the breeds that need them.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Motion approved',
        items: [
          { highlight: 'Run test', text: 'on the first wearing decides acceptance.' },
          { highlight: 'Head-to-floor', text: 'freedom for sniffing and bowls.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Celebration discipline',
        items: [
          { highlight: 'Loose trims repaired', text: 'before every wearing.' },
          { highlight: 'Supervised minutes', text: '— then off, with gratitude.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can male dogs wear dresses?',
        answer:
          'They can, with a hem cut well clear of the potty area — many styles simply are not designed for male anatomy and soil immediately. Sizing dresses "for girls" onto males often means choosing shorter, tunic-style hems or bypassing dresses for a handsome bow tie instead.',
      },
      {
        question: 'How long can my pet wear a dress?',
        answer:
          'For the event and the photos — minutes to an hour of supervised wear. Watch for panting (overheating), pawing at the garment (fit or discomfort), and flattened ears or freezing (stress). Any of those signals ends the wearing, gently and with a treat.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'apparel-and-accessories/necklaces-and-pendants': {
    heroTitle: 'Pet Necklace & Pendant Buying Guide',
    heroSubheadline:
      'Collar charms and pendants — keeping decorative weight light, checking the breakaway math on cats, and never letting bling replace identification.',
    metaDescription:
      'How to choose pet necklaces, charms, and pendants: light weights for small necks, non-toxic materials, breakaway-collar compatibility for cats, and ID tags first.',
    introSummary:
      'Pet "necklaces" are decorative charms, pendants, and beads that ride on a collar — the jewelry box of the pet world. They are harmless fun under three disciplines: the decoration must be light enough not to burden the neck or interfere with the collar\'s function, the materials must be non-toxic and chew-durable, and — the rule that outranks every other — decorative jewelry never substitutes for a real ID tag and microchip. This guide covers weight, materials, breakaway compatibility for cats, and the safety habits for decorative collar wear.',
    sections: [
      {
        id: 'weight-and-fit',
        title: '1. Weight: the honest limit',
        content:
          'Necks are sensitive structures, and small pets feel pendant weight acutely. Keep charms light for small dogs and cats — a pendant that swings and bounces against the chest or chin at every stride annoys the pet and can alter collar position. Position pendants high on the collar\'s loop so they ride at the back of the neck rather than dangling under the throat. For cats, weight carries a second cost: anything heavy on a breakaway collar can delay or defeat the safety-release that exists to prevent strangulation — cat jewelry should be minimal or absent, full stop.',
        tips: [
          'Light charms only — small necks feel weight that humans would call nothing.',
          'Position pendants at the collar\'s back, not dangling under the throat.',
          'Cat breakaway collars should carry no significant added weight.',
        ],
      },
      {
        id: 'materials',
        title: '2. Materials that survive mouths and weather',
        content:
          'Charms live a rough life: saliva, water bowls, dirt, and idle chewing. Stainless steel and well-made plated metals hold up; cheap mystery alloys tarnish, flake, and transfer who-knows-what to a licking tongue. Skip beads small enough to swallow if the collar or string fails, glued rhinestones that shed in the bowl, and painted pieces whose finishes soften in water. Inspect the attachment point — the ring or link joining pendant to collar is the part that fails, and a pendant lost in the grass is the good outcome; the bad one is the pendant swallowed.',
        tips: [
          'Stainless and quality plating; no flaking mystery alloys.',
          'Attachment hardware is the failure point — inspect it regularly.',
          'Nothing small enough to swallow if the piece detaches.',
        ],
      },
      {
        id: 'id-first',
        title: '3. Jewelry is not identification',
        content:
          'The rule that outranks the whole category: a decorative pendant carries no phone number, and "she\'s wearing a bow" has never reunited a lost pet with a family. Every pet who wears anything on a collar wears a current ID tag — readable engraving, working phone number — and carries a microchip registered to current contact information. Position decorations so they do not crowd or tangle the tag, and check the tag\'s engraving yearly for wear. Cats who go outdoors should ideally carry nothing but the breakaway collar and tag — decoration is an indoor indulgence.',
        tips: [
          'ID tag with a working phone number rides on every collared pet.',
          'Microchip registration checked annually — tags fall off, chips do not.',
          'Outdoor cats: breakaway collar and tag, nothing more.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Weight-aware',
        items: [
          { highlight: 'Light charms', text: 'high-mounted on the collar loop.' },
          { highlight: 'Cat rule', text: '— nothing that fights the breakaway release.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Chew-and-weather-proof',
        items: [
          { highlight: 'Quality metals', text: 'that do not flake into water bowls.' },
          { highlight: 'Inspected attachments', text: '— the piece that always fails first.' },
        ],
      },
      {
        icon: 'heart',
        title: 'ID outranks bling',
        items: [
          { highlight: 'Tag + chip', text: 'on every pet, before any decoration.' },
          { highlight: 'Yearly engraving checks', text: 'keep the tag readable.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are necklaces safe for pets?',
        answer:
          'Light, well-made charms on a properly fitted collar are safe for supervised wear — with the standard audits: nothing small enough to swallow if it detaches, no flaking materials, attachment points inspected. They are not safe as substitutes for ID, and they do not belong on outdoor cats\' breakaway collars in any meaningful weight.',
      },
      {
        question: 'Can my cat wear a pendant?',
        answer:
          'Indoor cats can wear very light decorations briefly and supervised. Outdoor cats should not: a breakaway collar\'s safety release depends on low resistance, and added weight or a snagging pendant can defeat exactly the mechanism protecting the cat.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // CHEW TOYS
  // =========================================================================
  'chew-toys': {
    heroTitle: 'Chew Toys Buying Guide',
    heroSubheadline:
      'Materials that survive honest chewing, sizes that cannot be swallowed, and the supervision habits that keep teeth and guts out of the emergency clinic.',
    metaDescription:
      'How to choose dog chew toys: safe materials, the hardness test for teeth, size-matching to prevent choking, power-chewer durability, and replacement timing.',
    introSummary:
      'Chewing is a legitimate canine need — it exercises jaws, relieves boredom and stress, cleans teeth a little, and saves your furniture. The toy aisle answers that need with materials spanning soft rubber to rock-hard nylon and natural chews, and the buying skill is matching material to the mouth: hard enough to last, never so hard it cracks teeth; big enough to grip, never small enough to swallow. This guide covers the material families, the safety tests vets actually recommend, power-chewer strategy, and the replacement timing that keeps a worn toy from becoming a surgery.',
    sections: [
      {
        id: 'materials',
        title: '1. The material families',
        content:
          'Natural rubber is the workhorse: bouncy, chewy, hollow-fillable, and forgiving on teeth — the material of the classic stuffing toys. Nylon bones satisfy powerful chewers who destroy rubber in minutes; they last for months but sit at the hard end of the spectrum. Rope toys floss as they shred — good for supervised tugging, but the strands they shed are for watching, not swallowing. Natural chews — bully sticks, tendons, yak-style hard milk chews, and rawhide-family products — are food, with calories and supervision requirements of their own, and vets differ on rawhide specifically; when in doubt, ask yours. Wood-look and coffee-wood chews splinter-check on arrival and get supervised like natural chews.',
        tips: [
          'Rubber for bouncy everyday chewing; nylon for power chewers.',
          'Rope strands and natural-chew fragments call for supervision.',
          'Ask your own vet about rawhide-family chews — opinions genuinely differ.',
        ],
      },
      {
        id: 'hardness-size',
        title: '2. The two tests: hardness and size',
        content:
          'The hardness test: press your thumbnail into the toy — if you cannot leave a dent, the toy is harder than tooth enamel should meet, and fractured teeth from too-hard chews are a real and expensive veterinary outcome. The size test: the toy must be large enough that your dog cannot get it to the back of the mouth and swallow it whole — for gulpers, size up aggressively and treat anything ball-adjacent with suspicion. Both tests are worth repeating as the toy wears down: chews shrink with use, and a bone that started safe becomes a choking hazard in its final inches.',
        tips: [
          'Thumbnail test: no dent, no sale — tooth fractures come from too-hard toys.',
          'Whole-swallow size check, especially for known gulpers.',
          'Re-test sizes as chews shrink; retire the small end-stages.',
        ],
      },
      {
        id: 'power-chewers',
        title: '3. Power chewers and the rotation',
        content:
          'Destruction profiles are individual — a 15-pound terrier can out-chew a 90-pound lounge dog — so buy for the jaws, not the weight class. Power chewers do best with dense rubber in "extreme" formulations, solid nylon, and natural chews matched to their bite; plush and thin latex survive minutes and their squeakers become swallow-worthy prizes. Rotation keeps toys interesting: a stash of four or five toys traded weekly reads as new toys without new spending, and it spreads wear so you can inspect each piece before it becomes a weak point. Watch the weak points on everything — seams, squeaker holes, and rope knots are where failures start.',
        tips: [
          'Buy for bite force, not body size — terriers are frequently the power chewers.',
          'Rotate a weekly stash; boredom prevention is destruction prevention.',
          'Inspect seams, squeaker holes, and knots — where every failure begins.',
        ],
      },
      {
        id: 'supervision-replacement',
        title: '4. Supervision and replacement timing',
        content:
          'The rule that vets repeat: watch the first sessions with any new chew, and match supervision level to destruction risk. A toy that has been gnawed to a size that could be swallowed, a rubber toy with a split rim, a rope with a thinning knot — all are retired, not rationed. Fragments that are swallowed usually pass, but the pieces that do not become obstruction surgery, which is the expensive version of a cheap toy. When a toy reaches retirement, replace it immediately — the chewing need the toy was meeting does not retire with it, and furniture and shoes volunteer.',
        tips: [
          'Supervised first sessions with every new chew material.',
          'Retire at swallow-size or split-rim, and replace the same day.',
          'The need outlives the toy — have the successor standing by.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Tested safe',
        items: [
          { highlight: 'Thumbnail test', text: 'for hardness before teeth pay the price.' },
          { highlight: 'No swallow-whole', text: 'sizes for gulpers, ever.' },
        ],
      },
      {
        icon: 'check',
        title: 'Matched to the jaws',
        items: [
          { highlight: 'Power chewers', text: 'get extreme rubber, nylon, honest natural chews.' },
          { highlight: 'Rotation', text: 'keeps a small stash permanently interesting.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Retired on time',
        items: [
          { highlight: 'Swallow-sized pieces', text: 'mean retirement, not rationing.' },
          { highlight: 'Same-day replacement', text: 'keeps the need off your furniture.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What is the safest chew toy for aggressive chewers?',
        answer:
          'Dense natural rubber in tough formulations, solid nylon chews, and appropriately sized natural chews like bully sticks — all passing the thumbnail test, all sized beyond whole-swallowing, all introduced supervised. No toy is truly indestructible; the goal is honest durability with inspection and replacement rather than gambling on destruction.',
      },
      {
        question: 'Are hard nylon bones bad for teeth?',
        answer:
          'They carry real risk if they are genuinely rock-hard — the veterinary dental guidance is that chews should dent under a thumbnail. Quality nylon has some flex and many power chewers use them safely for years, but if you hear loud tooth-on-toy clicking, or your dog has dental disease, ask your vet before continuing.',
      },
      {
        question: 'My dog swallowed toy fragments. What now?',
        answer:
          'Call your veterinarian — small soft fragments often pass with monitoring, but size, material, and symptoms decide. Watch for vomiting, refusing food, lethargy, or straining, which suggest obstruction and need urgent care. Then retire the toy that failed and size up its replacement.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // COLLARS, HARNESSES & LEASHES
  // =========================================================================
  'collars-harnesses-and-leashes': {
    heroTitle: 'Collars, Harnesses & Leashes',
    heroSubheadline:
      'The walking system — matching collars, harnesses, leashes, tags, trackers, and muzzles to your pet\'s body, behavior, and training stage.',
    metaDescription:
      'Shop collars, harnesses, leashes, ID tags, trackers, and muzzles with confidence: fit rules, safety features, materials, and matching gear to training needs.',
    introSummary:
      'This category is the walking system: the collar or harness that carries identification and control, the leash that connects you, the tag and tracker that bring pets home, and — for some dogs — the muzzle that makes veterinary care and public life safe. Pieces get bought separately but work as a system, and mismatches cause most walking problems: a collar on a pulling toy breed coughs; a harness fitted wrong chafes; a retractable line in traffic invites disaster. This overview maps the category so each piece can be chosen for the pet wearing it.',
    sections: [
      {
        id: 'system-map',
        title: '1. The system and its jobs',
        content:
          'Collars are the ID platform and the light-duty control point — right for cats (breakaway only) and dogs who walk politely. Harnesses move pressure off the throat to the chest and body, the better tool for small breeds, pullers in training, and any dog with trachea sensitivity. Leashes connect the system and absorb the physics of surprises; their length and material decide your reaction time. ID tags and microchips are the return-home pair that no gear choice replaces. Trackers add electronic location on top of — never instead of — physical ID. Muzzles are humane safety tools for veterinary handling and muzzle-training dogs, never punishment.',
        tips: [
          'Collar for ID and polite walkers; harness for pullers and small airways.',
          'Tag plus microchip: the reunion pair that never substitutes.',
          'Trackers layer on top of ID; they are not a fence or a recall.',
        ],
      },
      {
        id: 'fit-basics',
        title: '2. Fit rules that run through every piece',
        content:
          'The two-finger rule fits collars and harnesses alike: two fingers slide under the strap — snug enough not to slip over the head, loose enough to breathe and stride. Growth checks matter weekly for puppies and kittens, whose first gear is outgrown silently. Chafe points concentrate at armpits and throat edges — check after the first long wears for rubbed hair. Cats\' collars must be breakaway, always; the collar that cannot release is the collar that strangles on fences and branches. And every walking piece gets a quick pre-walk audit: cracked hardware, frayed webbing, loose stitching — failures announce themselves at the worst moments.',
        tips: [
          'Two-finger rule everywhere a strap touches; weekly checks on growing pets.',
          'Cats wear breakaway collars or none — non-negotiable.',
          'Pre-walk gear audit: hardware, webbing, stitching.',
        ],
      },
      {
        id: 'choosing-pieces',
        title: '3. Choosing the pieces you need',
        content:
          'Start from behavior, not aesthetics: the polite walker needs a flat collar, six-foot leash, and a tag; the puller in training needs a front-clip harness with the same tag; the escape artist needs double-clip security; the cat needs a breakaway collar, light tag, and indoor living. Trackers suit the flight-risk and the anxious-monitored, with battery life and subscription reality checked first. Muzzles enter for dogs with bite history, vet-visit stress, or legal requirements — basket-style, trained gently, never as punishment. Each piece has its own guide in this library with the details; this map exists so the pieces get bought to fit each other and the pet.',
        tips: [
          'Behavior picks the piece: polite walker, puller, escape artist, flight risk.',
          'Front-clip harnesses are the humane standard for pull-in-training dogs.',
          'Muzzle training is positive-patient work — the guide covers it in detail.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Fitted as a system',
        items: [
          { highlight: 'Two-finger rule', text: 'on every strap, checked weekly on the young.' },
          { highlight: 'Pieces matched', text: 'to behavior, not just to style.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safety features that matter',
        items: [
          { highlight: 'Breakaway collars', text: 'on every cat, without exception.' },
          { highlight: 'Gear audits', text: 'before walks — hardware, webbing, stitching.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Comes home again',
        items: [
          { highlight: 'Tag + microchip', text: 'on every pet, kept current.' },
          { highlight: 'Trackers as layers', text: 'for flight risk, on top of real ID.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Should my dog wear a collar or a harness?',
        answer:
          'For ID, both can carry a tag. For walking: harnesses move pressure to the chest and suit pullers, small breeds with delicate airways, and dogs in loose-leash training; flat collars suit polite walkers and are required for some clip-point-specific training approaches. Many dogs wear a collar for tags plus a harness for walks — the everyday system.',
      },
      {
        question: 'What leash length is best?',
        answer:
          'A four-to-six-foot standard leash is the everyday and training length — six feet gives dogs exploration room while keeping you in control near traffic; many municipalities cap leash length at six feet, so check local rules. Retractable lines suit open-field recall practice, not sidewalks. The leash guides in this library cover lengths in detail.',
      },
      {
        question: 'Is a muzzle humane?',
        answer:
          'A basket muzzle, introduced gradually with food and patience, is a humane safety tool — it lets a stressed or reactive dog safely receive vet care and public-life practice while training progresses. Soft occlusion muzzles are for brief veterinary restraint only, because they prevent panting. Punishment-muzzling is abuse of the tool; the muzzle guide covers proper training.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/collars': {
    heroTitle: 'Dog & Cat Collars Buying Guide',
    heroSubheadline:
      'Flat, martingale, breakaway, and rolled — matching collar style to your pet\'s neck and habits, fitting by the two-finger rule, and carrying ID everywhere.',
    metaDescription:
      'How to choose pet collars: flat versus martingale versus breakaway styles, materials, the two-finger fit rule, cat breakaway requirements, and ID attachment.',
    introSummary:
      'The collar is the ID platform and the light-duty walking attachment, and choosing one well means picking the style that matches the neck wearing it: flat collars for everyday dogs, martingales for narrow-headed breeds and back-out artists, breakaway collars for cats — always — and rolled or wide styles for special coats. Fit rules are simple and non-negotiable, and the tag the collar carries matters more than anything the collar is made of. This guide covers each style\'s honest job, materials, fit, and the safety habits around wearing them.',
    sections: [
      {
        id: 'styles',
        title: '1. Collar styles and their honest jobs',
        content:
          'Flat collars are the everyday standard: a band, a buckle, a D-ring — right for dogs who walk politely and simply need to carry ID. Martingales are limited-slip collars that tighten to a safe maximum when tension hits, closing the escape window for greyhounds, whippets, and narrow-headed dogs who back out of flat collars — and they are the humane tool of choice in many rescue settings. Breakaway collars are the cat standard: the buckle releases under real snag-load, trading a lost collar for a cat who does not hang on a fence branch. Rolled collars part long hair instead of matting it. Choke chains and prong collars are training-era aversives with real injury potential — modern humane training has better tools, so consult a certified trainer before going that route.',
        tips: [
          'Flat for polite everyday dogs; martingale for narrow heads and back-out artists.',
          'Breakaway is mandatory cat equipment — non-negotiable.',
          'Choke and prong chains belong in certified-trainer conversations only.',
        ],
      },
      {
        id: 'materials-width',
        title: '2. Materials and width',
        content:
          'Nylon is the everyday material: strong, cheap, washable, and colorful. Leather breaks in beautifully, lasts for years with care, and suits heavy dogs and classic tastes; biothane-coated webbing delivers leather looks with zero water absorption — the swamp-weather and swimming-dog choice. Width follows the dog: wide bands spread pressure and suit big necks; narrow bands fit toy breeds and cats without pressing their whole neck. Hardware should be metal, not plastic, at the buckle and D-ring for anything larger than a kitten. Reflective stitching and bright colors are cheap visibility for dusk walks.',
        tips: [
          'Nylon for value; leather for longevity; biothane for water lives.',
          'Width by weight — wide for big necks, narrow for toys and cats.',
          'Metal hardware at the load points on anything bigger than a kitten.',
        ],
      },
      {
        id: 'fit-and-wearing',
        title: '3. The fit and wearing rules',
        content:
          'The two-finger rule: snug enough that two fingers slide beneath and no more — a collar loose enough to slide over the head is a collar that will, at the worst moment. Puppies and kittens outgrow collars silently, so check weekly and move holes or replace rather than letting it tighten into a neck. Rubbed hair, matting under the band, or odor means the collar comes off for a wash and a drying spell — collars collect exactly what necks collect. Cats\' breakaway buckles should be tested gently on arrival: a firm tug releases a working one. And every collared pet carries a legible ID tag plus a registered microchip, because the collar\'s first job is bringing them home.',
        tips: [
          'Two fingers under the band, no more; slide-over-the-head is a fail.',
          'Weekly growth checks on puppies and kittens — collars tighten silently.',
          'Wash collars when they smell; test breakaway releases on arrival.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Style by neck',
        items: [
          { highlight: 'Flat / martingale / breakaway', text: 'for dogs, narrow heads, and cats.' },
          { highlight: 'Width by weight', text: 'with metal hardware at load points.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Fitted and checked',
        items: [
          { highlight: 'Two-finger rule', text: 'with weekly checks on the growing.' },
          { highlight: 'Breakaway tested', text: 'on every cat collar, on arrival.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Home-bound by default',
        items: [
          { highlight: 'Legible ID tag', text: 'with a working phone number.' },
          { highlight: 'Microchip registered', text: 'to current contacts.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why does my dog back out of his collar?',
        answer:
          'Narrow-headed breeds like greyhounds and whippets have skulls narrower than their necks — under tension, a flat collar slides right over the skull. A martingale collar closes to a safe limit under load and closes that window. Backing out also happens with loose fit: re-check the two-finger rule before assuming you need new gear.',
      },
      {
        question: 'Should my cat wear a collar at all?',
        answer:
          'If a collar, then breakaway — always, and tested. Indoor cats can wear light breakaway collars carrying ID as insurance against door-dashing; outdoor cats get the same with a light tag. The collar should release under snag-load, and the tag should be light enough not to weigh the collar down.',
      },
      {
        question: 'How often should I replace a collar?',
        answer:
          'When it fails an audit: frayed webbing, cracked buckle, a D-ring that bends, or stitching letting go at the holes. A quality nylon or leather collar often lasts years; a swimming, swamp-walking, or heavy-shedding life shortens everything. Wash collars regularly — they carry the same grime as the neck.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/harnesses': {
    heroTitle: 'Dog Harness Buying Guide',
    heroSubheadline:
      'Front-clip, back-clip, step-in, and vest — choosing the harness style that fits your dog\'s body and walking behavior, and fitting it chafe-free.',
    metaDescription:
      'How to choose dog harnesses: front-clip no-pull versus back-clip styles, step-in and vest fits, girth measurement, the two-finger rule, chafe checks, and escape-proofing.',
    introSummary:
      'A harness moves leash pressure off the throat to the chest and body — the right platform for small breeds with delicate airways, dogs learning loose-leash walking, and any puller whose collar-cough you are tired of hearing. Styles differ in where they clip and how they dress: front-clip harnesses redirect pulling sideways, back-clips suit calm walkers and dog-sport lines, step-ins dress the wiggly, and vests comfort the small. The fit is the whole game — measure the girth, honor the two-finger rule, and check the armpits — and this guide walks each decision.',
    sections: [
      {
        id: 'clip-styles',
        title: '1. Clip styles and what they do',
        content:
          'Front-clip harnesses attach at the chest, so a pulling dog gets turned gently sideways instead of digging into opposition — the humane no-pull standard for training. Back-clip harnesses attach at the shoulders and suit dogs who already walk well, plus small dogs whose leashes would otherwise flip over their heads. Dual-clip harnesses offer both rings, with the front for training and the back for relaxed walks and dog sports. The clip position is a training tool, not a cruelty dial — all of these work best alongside actual loose-leash training, which the guides in this library cover.',
        tips: [
          'Front clip for pull-in-training; back clip for polite walkers and small dogs.',
          'Dual-clip gives you both, training ring and free-walk ring.',
          'Harnesses assist training — they do not replace it.',
        ],
      },
      {
        id: 'body-styles',
        title: '2. Step-ins, vests, and escape-proof frames',
        content:
          'Step-in harnesses dress like pants — the dog steps in, you pull up and clip — ideal for wigglers who treat overhead gear as a game of keep-away. Vest-style harnesses trade a soft broad panel for minimal straps: comfortable for small breeds and seniors, though the coverage runs warmer and suits cooler conditions. Escape-resistant harnesses add a second clip behind the ribs or double points, closing the houdini window for dogs who shrug out of standard Y-frames — a genuine safety feature for the backwards-leaning escape artist. Sighthound-shaped dogs need harnesses cut for deep chests and narrow waists; standard charts misfit them badly.',
        tips: [
          'Step-ins for wigglers; vests for small and senior comfort.',
          'Escape-resistant double-clips for houdini breeds.',
          'Sighthounds need sighthound-cut charts, period.',
        ],
      },
      {
        id: 'fit-and-chafe',
        title: '3. Measuring, fitting, and chafe prevention',
        content:
          'Measure the girth — the widest ribcage point just behind the front legs — and follow the maker\'s chart rather than size names. On the body, the two-finger rule applies at every strap, and the front strap must sit clear of the armpit: the harness that rides into the armpit chafes raw within a week of real walking. Check for rubbed or thinning hair behind the elbows after the first several walks, and adjust before it becomes a sore. Harnesses come off indoors for most dogs — constant wear causes skin irritation and damp coats — and every harness gets the pre-walk audit on straps, stitching, and clip function like the rest of the walking system.',
        tips: [
          'Girth measurement plus maker chart; size names mean nothing.',
          'Front strap clear of armpits — the number-one chafe point.',
          'Off indoors, audited before walks, adjusted at first hair-rub.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Clip for behavior',
        items: [
          { highlight: 'Front clip', text: 'redirects pulling humanely during training.' },
          { highlight: 'Back and dual', text: 'serve the trained and the sport-lined.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Cut for the body',
        items: [
          { highlight: 'Girth-measured', text: 'from the maker\'s own chart.' },
          { highlight: 'Sighthound and', text: 'escape-proof cuts for special cases.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Chafe-free wear',
        items: [
          { highlight: 'Two fingers everywhere', text: 'and straps clear of armpits.' },
          { highlight: 'Hair-rub checks', text: 'after the first week of real walking.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do no-pull harnesses actually work?',
        answer:
          'Front-clip designs genuinely reduce pulling for most dogs — turning sideways under load removes the oppositional digging that collars and back-clips allow. They work best as part of loose-leash training rather than a substitute for it: the harness removes the reward, the training installs the behavior.',
      },
      {
        question: 'How tight should a dog harness be?',
        answer:
          'Two fingers under every strap, with the front strap sitting on the chest, well clear of the armpits, and the belly straps not pressing the soft abdomen. After the first several walks, part the hair behind the elbows — rubbed or thinning hair says too tight or too low before the skin says it louder.',
      },
      {
        question: 'Can my dog wear a harness all the time?',
        answer:
          'For most dogs, no — constant wear rubs hair, traps moisture, and can cause skin irritation, especially in dense coats. Harness on for walks and travel, off indoors, with a flat collar carrying the ID in between. Dogs with special escape-risk circumstances can wear lighter harnesses more, with daily skin checks.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/leashes': {
    heroTitle: 'Dog Leash Buying Guide',
    heroSubheadline:
      'Six feet of connection — lengths for real life, materials that save your hands, hardware that does not fail, and the retractable-line honesty.',
    metaDescription:
      'How to choose dog leashes: standard four-to-six-foot lengths, material and hardware quality, traffic handles, hands-free options, and when retractable lines are appropriate.',
    introSummary:
      'The leash is where the walking system meets your hand, and its job is control in the moment of surprise — the squirrel, the cyclist, the loose dog rounding the corner. Length decides reaction time, material decides comfort and durability, hardware decides whether it holds when physics hits. The six-foot standard earns its status, retractable lines deserve their caution, and specialty styles — traffic handles, hands-free belts, multi-dog couplers — solve specific problems well. This guide walks each choice honestly.',
    sections: [
      {
        id: 'lengths',
        title: '1. Length: six feet is the standard for a reason',
        content:
          'A six-foot leash gives the dog sniff-and-explore room while keeping you able to reel to heel before traffic, and many municipalities cap leash length at six feet — check your local rules. Four-foot leashes trade exploration for control: better for busy sidewalks, training sessions, and reactive-dog management. Long lines — fifteen to thirty feet — are training tools for recall and field work in open spaces, not sidewalks. Retractable lines extend ten to twenty-plus feet and belong in open-field contexts only: at full extension they give you almost no reaction time, the thin cord cuts hands and legs badly when grabbed, and the locking mechanisms fail under a charging dog\'s load. Near roads, retractables are a hazard, and many trainers recommend against them for dogs still learning leash manners.',
        tips: [
          'Six feet for everyday; four for tight sidewalks and training.',
          'Check local leash-length rules — six feet is a common legal cap.',
          'Retractables only in open fields, never near traffic.',
        ],
      },
      {
        id: 'materials',
        title: '2. Materials and hardware',
        content:
          'Nylon webbing is the everyday standard — strong, cheap, washable, and colorful, with a mild burn risk for bare hands under hard load. Leather leashes are the hand-comfort choice: the break-in period rewards you with a grip that gets better for years, and quality leather outlasts several nylon leads. Rope leashes blend soft handling with climbing-grade strength. Chain leashes answer dedicated leash-chewers at the cost of weight and hand comfort. Hardware: swivel clips prevent tangle-winding as the dog orbits you; the clip itself should be solid metal with a positive spring — cheap stamped clips bend open under load, and the clip is where leashes fail. Traffic handles — a second grip a foot from the clip — turn city walking into close-control on demand.',
        tips: [
          'Nylon for value, leather for hands, rope for strength, chain for chewers.',
          'Swivel clips and solid springs — the clip is the failure point.',
          'Traffic handles earn their keep on busy sidewalks.',
        ],
      },
      {
        id: 'specialty',
        title: '3. Specialty leashes for specific jobs',
        content:
          'Hands-free waist leashes serve runners and hikers, keeping hands natural while the dog works at a fixed distance — pair them with a back-clip harness and an absorbing bungee section, and train the rhythm before trusting the trail. Couplers join two dogs to one handle and suit well-matched, well-leashed pairs; they multiply tangles with dogs who zig independently. Double-ended training leashes clip harness front and back simultaneously for handler steering — a real technique used with front-clip harnesses. Slip leads — collar and leash in one loop — are the shelter and grooming-world quick tool, appropriate for momentary handling of known dogs, not corrective yanking. Whatever the style, every leash gets the same pre-walk audit: stitching at the handle, webbing wear at the clip, spring tension in the trigger.',
        tips: [
          'Hands-free for runners, with bungee and a trained rhythm.',
          'Couplers only for dogs who walk as a matched pair.',
          'Same audit for every leash: stitching, wear, spring.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Length for context',
        items: [
          { highlight: 'Six feet standard', text: 'with local rules confirming the cap.' },
          { highlight: 'Four and long lines', text: 'for control and for field training.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Hardware honesty',
        items: [
          { highlight: 'Solid swivel clips', text: 'with real spring tension.' },
          { highlight: 'Pre-walk audits', text: 'at stitching and wear points.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Hands and habits',
        items: [
          { highlight: 'Leather breaks in', text: 'to the most comfortable grip.' },
          { highlight: 'Traffic handles', text: 'for on-demand close control.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are retractable leashes bad?',
        answer:
          'They have a context: open fields with trained dogs and attentive handlers. Out of that context they are genuinely risky — thin cords cause lacerating burns when grabbed, locked lines hit full extension with no reaction margin near traffic, and dropped handles chase dogs like predators. Most trainers recommend fixed-length leashes for everyday walking and saving long-line work for training lines with proper technique.',
      },
      {
        question: 'What leash length is best for a puppy?',
        answer:
          'A light four-to-six-foot nylon leash — light because a heavy clip teaches nothing but dragging, and fixed because puppies learn exactly the amount of freedom the equipment allows. Save retractables until loose-leash manners are installed, if you use them at all.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/id-tags-and-collar-accessories': {
    heroTitle: 'Pet ID Tags & Collar Accessories',
    heroSubheadline:
      'The cheapest insurance in pet care — tags that stay legible, slide-ons that stay quiet, and the tag-plus-chip pairing that brings pets home.',
    metaDescription:
      'How to choose pet ID tags: durable materials, deep engraving, what information to include, slide-on versus hanging styles, and pairing tags with microchips.',
    introSummary:
      'The ID tag is the highest-value, lowest-cost piece of pet equipment there is: a lost pet with a readable tag is usually home within hours, while one without waits on shelters, scans, and luck. Choosing well is simple — durable material, deep engraving, the right information, and an attachment that holds — and it pairs with a registered microchip to form the return system. This guide covers tag styles, the information worth engraving, collar accessories that genuinely help, and the maintenance that keeps the whole system current.',
    sections: [
      {
        id: 'tag-styles',
        title: '1. Tag styles: hanging, slide-on, and quiet',
        content:
          'Hanging tags are the classic: visible from any angle, readable by any finder, and available everywhere — at the cost of jingle and a split ring that wears. Slide-on tags thread onto the collar band and cannot dangle, snag, or ring — the choice for noise-sensitive houses and active dogs — but they require a compatible collar and their text is less visible at a glance. Bell-and-tag silencers, silicone rim edges, quiet tag mounts — several accessories exist purely to manage the dinner-bowl jangle. Whatever the style, the tag should sit flat, stay attached through real activity, and survive being read by a stranger with cold hands and good intentions.',
        tips: [
          'Hanging tags for visibility; slide-ons for quiet and no-snag.',
          'Silencers and rim edges tame the bowl-side jangle.',
          'The tag must survive activity — test the attachment, not just the look.',
        ],
      },
      {
        id: 'info-and-materials',
        title: '2. Information and materials',
        content:
          'The essential engraving is a working phone number and the pet\'s name; a second number and your city close the loop for finders without smartphones. Medical-alert lines — "diabetic," "on seizure medication," "anxious, do not chase" — earn their letters on tags where they apply, because they change how a finder handles the pet. Address is optional space-spending; microchip numbers belong in the chip registry, not the tag face. Materials: stainless steel holds engraving deepest and longest; brass wears slower than it tarnishes; coated and plated tags look sharp and chip into illegibility — avoid them for the primary tag. Check engraving legibility yearly and re-order at first fade, not after.',
        tips: [
          'Name, working phone, city — plus a medical-alert line where it applies.',
          'Stainless engraves deepest and lasts; coatings chip into illegibility.',
          'Yearly legibility check, re-order at first fade.',
        ],
      },
      {
        id: 'system-pairing',
        title: '3. Tags, chips, and the accessories that help',
        content:
          'The return system is tag plus microchip: the tag works instantly for anyone who can read, and the chip — a permanent, collar-independent ID registered to current contact information — catches every case where collars come off. Registration maintenance is the neglected half: moving and changing numbers updates the chip registry, or the chip is a barcode leading nowhere. Collar accessories that genuinely earn space: reflective strips and lights for dusk visibility, license tags where your municipality requires them, and a light bell for cats who stalk silently through dense yards. Decorative charms have their own guide in this library; on the working collar, ID and license outrank bling.',
        tips: [
          'Tag for the instant read; microchip for the collar-off cases.',
          'Registry updates after every move or number change.',
          'Reflectives and lights on working collars; charms on the dress collar.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Home in hours',
        items: [
          { highlight: 'Readable tag', text: 'with a working phone number.' },
          { highlight: 'Microchip registered', text: 'for the collar-off cases.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Built to last',
        items: [
          { highlight: 'Stainless steel', text: 'with deep engraving.' },
          { highlight: 'Snag-proof attachment', text: 'surviving real activity.' },
        ],
      },
      {
        icon: 'check',
        title: 'Kept current',
        items: [
          { highlight: 'Yearly audits', text: 'of legibility and registry contact.' },
          { highlight: 'Alert lines', text: 'where medical reality warrants them.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What should I put on my pet\'s ID tag?',
        answer:
          'Pet\'s name, your working phone number, and your city; add a second contact number and a medical-alert line ("diabetic," "needs medication") where they apply. Skip the address and chip number — the phone number is what a finder actually dials, and the chip\'s details live in the registry.',
      },
      {
        question: 'Are slide-on tags better than hanging tags?',
        answer:
          'Quieter, snag-proof, and impossible to lose the way hanging tags detach — better for noise-sensitive households and active dogs, provided your collar accepts threading. Hanging tags stay more visible at a glance and fit every collar. Many pets carry both at different times; the best tag is the legible one your pet is actually wearing.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/muzzles': {
    heroTitle: 'Dog Muzzle Buying Guide',
    heroSubheadline:
      'Basket muzzles that let dogs pant, drink, and take treats — humane safety tools fitted right and trained in slowly, never punishment.',
    metaDescription:
      'How to choose dog muzzles: basket versus soft occlusion styles, treat-through fit, gradual positive training, supervision rules, and the situations muzzles are made for.',
    introSummary:
      'A muzzle is a safety tool with an unwarranted stigma: properly chosen and trained, it lets a stressed dog receive vet care, a reactive dog practice public life safely, and a biting-risk dog exist in a world that would otherwise exclude him. The humane standard is the basket muzzle — open enough to pant, drink, and take treats through — trained in gradually with food, worn without drama, and never used as punishment. This guide covers the two muzzle families, measuring and fit, the training protocol that decides everything, and the supervision rules that keep muzzled dogs safe.',
    sections: [
      {
        id: 'basket-vs-soft',
        title: '1. Basket muzzles versus soft occlusion muzzles',
        content:
          'Basket muzzles are the humane everyday tool: rigid or semi-rigid cages around the snout that let the dog fully pant, drink water, accept treats through the bars, and cool himself — which matters because dogs regulate temperature by panting, and a muzzle that blocks it creates heat danger in minutes. Soft occlusion muzzles hold the mouth closed and are for brief veterinary and grooming restraint only, with a hand on the dog the entire time — never for walks, never in heat, never unsupervised. The choice between basket designs is comfort and fit: wire baskets hold shape best for long narrow snouts, plastic and rubber-style baskets suit shorter muzzles and hot weather, and biothane styles shed water. Brachycephalic — flat-faced — breeds need specifically shortened baskets made for their faces.',
        tips: [
          'Basket muzzles for anything longer than a vet moment — panting stays possible.',
          'Occlusion muzzles: brief restraint only, never walks or heat.',
          'Flat-faced breeds need short-snout-specific baskets.',
        ],
      },
      {
        id: 'fit',
        title: '2. Measuring and fit',
        content:
          'Muzzle sizing runs on two measurements: the length of the snout from eye-line to nose tip, and the circumference around the snout at its widest, usually just below the eyes. The basket should clear the nose tip by a little — room for full panting tongue movement — without sitting so far forward that it drags. The straps should hold the basket stable without pressing eyes or dragging on the bridge; a properly fitted muzzle does not rub bald stripes into the muzzle bridge, so check the skin after early wears. Treat-delivery through the front is the fit test with a purpose: if you cannot feed the dog through it, the basket is too closed or the design is wrong for training.',
        tips: [
          'Measure snout length and circumference below the eyes.',
          'Clearance for full panting tongue — the point of basket style.',
          'Feed treats through the front as the functional fit test.',
        ],
      },
      {
        id: 'training-and-rules',
        title: '3. Training it in — and the rules that never bend',
        content:
          'Muzzle training is a weeks-long positive project, not a strap-on event. Begin with treats dropped into an unstrapped basket the dog investigates voluntarily; progress to the dog putting his nose in for treats repeatedly; then brief strap sessions while licking peanut butter or a filled tube; then short wears indoors, then on walks — every stage at the dog\'s pace, never forced. A forced muzzle experience poisons the tool: the dog who fights it at the vet learned that at home. The permanent rules: muzzled dogs are supervised dogs — never left alone; no muzzle in unsupervised heat or for chewing (basket gaps can catch); muzzles prevent bites, not anxiety — the underlying behavior still gets training, ideally with a certified professional for real reactivity. And a dog in a comfortable basket muzzle, trained with food, doing his public-life practice? That is a well-managed dog, and nothing to apologize for.',
        tips: [
          'Treats-in-basket first, straps last — weeks of sessions, dog-paced.',
          'Supervised wear only; never for heat or unsupervised chewing.',
          'Muzzles manage risk; trainers treat the cause.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Humane by design',
        items: [
          { highlight: 'Basket style', text: 'with pant, drink, and treat access.' },
          { highlight: 'Flat-face cuts', text: 'for brachycephalic breeds.' },
        ],
      },
      {
        icon: 'check',
        title: 'Fitted to the snout',
        items: [
          { highlight: 'Length and circumference', text: 'measured below the eyes.' },
          { highlight: 'Treat-through fit test', text: 'as the functional standard.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Trained, never forced',
        items: [
          { highlight: 'Food-first introduction', text: 'across weeks, at the dog\'s pace.' },
          { highlight: 'Supervised wear', text: 'with behavior work alongside.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Is it cruel to muzzle my dog?',
        answer:
          'Not remotely, when it is the right muzzle trained kindly — a basket muzzle fitted for panting and introduced with food is comparable to a harness: gear that lets the dog safely participate in life. Cruelty enters with occlusion muzzles misused for hours, muzzles used as punishment, and forcing the introduction. A well-managed muzzled dog is a responsibly kept dog.',
      },
      {
        question: 'How long does muzzle training take?',
        answer:
          'Properly — weeks of short positive sessions: voluntary nose-in for treats, then straps, then brief wears, then outings. Rushing it costs more time than it saves, because a dog who panics at the muzzle sight has to be won back down before training resumes. Ten treats a day for three weeks buys a dog who leans into his muzzle.',
      },
      {
        question: 'Can my dog drink with a muzzle on?',
        answer:
          'In a proper basket muzzle, yes — the bar spacing admits water and treats while excluding bites. That drinkability is exactly the line between basket muzzles and closed occlusion styles, and it is why basket muzzles are the only humane choice for walks, vet practice, and public life.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/activity-trackers': {
    heroTitle: 'Pet Activity Trackers Buying Guide',
    heroSubheadline:
      'Motion, rest, and sleep data for the collar — what health trackers measure honestly, and what the numbers can and cannot tell you.',
    metaDescription:
      'How to choose pet activity trackers: movement and sleep monitoring, calorie estimates as rough guides, battery life, comfort, and sharing trend data with your vet.',
    introSummary:
      'Activity trackers are the fitness-band tier of pet wearables: accelerometer-based monitors that count movement, rest, and sleep, and present them as daily patterns. Their honest value is trend-spotting — a dog whose nightly restlessness doubles, or a cat whose activity quietly halves, is showing changes that owners physically cannot notice night to night, and those trends have real veterinary value. Their honest limit: they are not medical devices, their calorie numbers are estimates, and the data means what your vet says it means in context. This guide covers what to expect, how to choose, and how to use the output well.',
    sections: [
      {
        id: 'what-they-measure',
        title: '1. What the data actually is',
        content:
          'The core sensor is an accelerometer reading movement intensity and duration, translated into active minutes, rest blocks, and sleep estimates. From those basics the apps build behavior timelines and goals — minutes of activity per day, sleep architecture changes, restlessness indexes. Calorie burn numbers are estimated from body weight and motion, and they run rough: two dogs of the same weight can burn wildly different calories doing the same-looking activity. Treat every number as a trend line, not a measurement. The genuinely useful outputs are the pattern shifts — activity collapsing on days your dog seemed "fine," sleep fragmentation appearing before appetite changes register, rest increasing in arthritic weather fronts.',
        tips: [
          'Trend lines, not measurements — the shifts matter more than the values.',
          'Calorie numbers are rough estimates; do not feed strictly by them.',
          'Night restlessness and sleep changes are the early signals worth watching.',
        ],
      },
      {
        id: 'choosing',
        title: '2. Choosing one: comfort, battery, and water',
        content:
          'The tracker lives on the collar, so weight and shape decide whether the pet forgets it — and cats especially need the smallest, lightest units on the market. Battery life runs from days to months depending on sampling density and connectivity; a tracker that needs weekly charging eventually stops being worn, which is the failure mode of the whole category. Check the water resistance rating against your real life — rain, puddles, and bowl-adjacent napping are the minimum. Subscription models: some trackers need them for cloud features; know the ongoing cost before the purchase, not after. And the app experience is part of the product: check that it presents trends over time, not just daily vanity numbers.',
        tips: [
          'Cats need the lightest units; weight decides compliance.',
          'Battery life is the make-or-break spec — dead trackers get left in drawers.',
          'Know the subscription cost before buying, and demand trend views in the app.',
        ],
      },
      {
        id: 'using-well',
        title: '3. Using the data well — and within limits',
        content:
          'The right posture with tracker data is curiosity plus your veterinarian. Bring printed or shared trend reports to visits — "her nighttime restlessness doubled in March" is genuinely useful veterinary input that no appointment-time question would surface. The wrong postures: panicking at single-day anomalies (weather and dinner timing swing everything), feeding strictly by the calorie estimates, or treating the sleep data as diagnostic. Trackers do not detect seizures reliably, do not diagnose pain, and do not replace exams — a persistent trend shift is a reason for a vet visit, not a conclusion. Used honestly, they are a running narrative of your pet\'s normal, and the earlier-warning system for when normal quietly changes.',
        tips: [
          'Share trend reports at vet visits — real input no question captures.',
          'Single-day anomalies are noise; multi-week shifts are signals.',
          'Trend changes earn a vet visit — the tracker never diagnoses.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'clock',
        title: 'Trends over numbers',
        items: [
          { highlight: 'Pattern shifts', text: 'are the product — day values are noise.' },
          { highlight: 'Multi-week changes', text: 'are the ones worth acting on.' },
        ],
      },
      {
        icon: 'check',
        title: 'Wearable in practice',
        items: [
          { highlight: 'Light and forgotten', text: 'or eventually unworn.' },
          { highlight: 'Battery and water specs', text: 'matched to the real life.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Vet-adjacent, not vet',
        items: [
          { highlight: 'Reports to appointments', text: 'as early-warning input.' },
          { highlight: 'Never a diagnosis', text: '— a reason to go get one.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are pet activity trackers worth it?',
        answer:
          'For chronic-condition seniors, weight-management plans, multi-pet households, and any owner who wants earlier signals of change — yes: the nightly trend data is something humans cannot otherwise observe. For a young healthy pet whose behavior you see all day, the value is thinner. Either way, buy for battery life and comfort, or it ends up unworn.',
      },
      {
        question: 'Can an activity tracker detect illness?',
        answer:
          'It can surface the behavior changes that precede noticeable illness — dropping activity, fragmenting sleep, rising restlessness. Those shifts justify a veterinary visit, where actual diagnostics happen. The tracker is the smoke detector, not the fire department.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'collars-harnesses-and-leashes/location-trackers': {
    heroTitle: 'Pet GPS Trackers Buying Guide',
    heroSubheadline:
      'Real-time positioning for the flight-risk pet — how GPS, network, and battery realities differ, and what subscriptions actually buy.',
    metaDescription:
      'How to choose pet GPS trackers: real-time versus periodic tracking, cellular coverage and subscription costs, battery trade-offs, weight for cats, and safe-zone alerts.',
    introSummary:
      'GPS trackers answer a specific, urgent question: where is my pet right now? They serve the flight-risk dog, the door-dashing cat, the livestock-guardian who patrols three farms, and the anxious owner whose pet has vanished before. The technology comes with honest constraints — cellular network dependence, subscription costs, battery physics, and weight limits that matter for cats — and it layers on top of physical ID and microchips rather than replacing anything. This guide explains the tracker families, the constraints, and the setup that makes them actually work when the moment comes.',
    sections: [
      {
        id: 'how-they-work',
        title: '1. The technology families and their ranges',
        content:
          'Cellular GPS trackers are the real-time family: the device gets GPS fixes and reports them over the cell network to your phone, from anywhere with coverage — which is both their power and their dependency (no cell signal, no updates, and coverage maps deserve checking at your home and usual haunts). Bluetooth-and-wifi-based tags are the short-range family: cheap, no subscription, but they only report when near your phone or a participating network of other users\' phones — coverage by crowd, thin in rural areas, and useless for a pet actively running through fields. Radio-frequency trackers are the third family: dedicated handheld receivers with real directional homing, line-of-sight range measured in kilometers, no subscription — the working-dog and backcountry choice. Matching family to geography is the first buying decision.',
        tips: [
          'Cellular for true real-time anywhere-with-signal tracking.',
          'Bluetooth tags depend on other people\'s phones — rural coverage is thin.',
          'Radio-frequency trackers pair a handheld receiver — the backcountry tool.',
        ],
      },
      {
        id: 'battery-subscription',
        title: '2. Battery, subscriptions, and the honest costs',
        content:
          'GPS-and-cellular trackers are radios, and radios drain batteries: real-time high-frequency reporting runs batteries down in days, while periodic check-ins stretch to weeks — most devices let you trade update frequency for battery life, and the right setting depends on whether you are monitoring a napping house cat or a dog actively loose. Subscriptions are standard for cellular service — know the monthly cost before buying, because the device without its plan is a paperweight. Water resistance needs to survive rain, puddles, and swimming — check the rating against your pet\'s actual lifestyle. And the attachment question: the tracker rides a collar or harness that fits properly, because a tracker on a slipped collar is tracking the collar.',
        tips: [
          'Update frequency trades directly against battery life — set per situation.',
          'Cellular trackers carry monthly plans; price the total, not the device.',
          'Water rating matched to real weather and swimmers.',
        ],
      },
      {
        id: 'using-well',
        title: '3. Setup that works when it matters, and the limits',
        content:
          'The tracker\'s value is decided before anything goes wrong: set the safe-zone geofence around home with enough margin that the garden and porch sit inside it, and test the escape alert by walking the tracker past the boundary yourself. For cats and small dogs, weight is the compliance problem — the lightest viable units, or the tracker on a harness rather than collar. Live-tracking a loose pet is a sprint-draining, signal-dependent moment: the map shows where the pet was seconds ago, and panicking pets move — think direction of travel, not dots. And the standing limits: a tracker is not a fence, not a recall, and not a substitute for the tag-and-chip return system; it is the search accelerator for the pet who is currently missing.',
        tips: [
          'Geofence the home zone with margin, and test the alert yourself.',
          'Cats and toys: lightest units, sometimes harness-mounted.',
          'Trackers accelerate searches; tags and chips still bring pets home.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Right tech, right place',
        items: [
          { highlight: 'Cellular for real-time', text: 'anywhere the network reaches.' },
          { highlight: 'Radio for backcountry', text: 'and Bluetooth for budget urban.',
          },
        ],
      },
      {
        icon: 'clock',
        title: 'Costs counted fully',
        items: [
          { highlight: 'Subscription reality', text: 'priced into the purchase decision.' },
          { highlight: 'Battery strategy', text: 'frequency settings per situation.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Ready before the escape',
        items: [
          { highlight: 'Tested geofence', text: 'with margin around home.' },
          { highlight: 'Plus tag and chip', text: '— the tracker layers, never replaces.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do pet GPS trackers require a subscription?',
        answer:
          'Cellular-based trackers almost always do — the device is reporting over the mobile network like a tiny phone, and that service is the subscription. Bluetooth crowd-network tags and radio-frequency trackers avoid monthly fees at the cost of range and immediacy. Read the plan terms before buying: the total cost of a tracker is device plus months of service.',
      },
      {
        question: 'Can I put a GPS tracker on my cat?',
        answer:
          'With attention to weight — cats tolerate light units on properly fitted breakaway collars, and every gram matters for compliance. Choose the lightest viable tracker, consider a harness for supervised outdoor time, and test that the collar still releases correctly with the tracker attached. Many cats simply will not wear one; respect that vote.',
      },
      {
        question: 'Will a GPS tracker find my lost dog faster?',
        answer:
          'Usually, dramatically — a live position beats searching blind, and the safe-zone alert tells you the moment the boundary was crossed rather than hours later. The honest caveat: panicking dogs move fast, signal can lag, and batteries die. Trackers accelerate the search; they do not replace the tag, the chip, and the neighborhood poster.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // TRAVEL & OUTDOOR
  // =========================================================================
  'travel-and-outdoor': {
    heroTitle: 'Pet Travel & Outdoor Gear',
    heroSubheadline:
      'Carriers, car restraints, strollers, bike gear, and backpacks — the containment and transport category, chosen around safety first.',
    metaDescription:
      'Shop pet travel and outdoor gear with confidence: carriers, car safety restraints, strollers, bicycle trailers, and backpack carriers — sizing, ventilation, and safety.',
    introSummary:
      'Travel & Outdoor is the getting-there category: carriers that move pets safely between home, vet, and airport; car restraints that keep everyone alive in a sudden stop; strollers for pets whose legs no longer cover the distance; bike trailers and baskets that bring dogs along for the ride; and backpack carriers that strap small pets to willing humans. Every piece shares one rule — containment that fails in motion is worse than no containment — so this category is chosen around safety first, comfort second, convenience third. This overview maps the families and their jobs before the individual guides cover the details.',
    sections: [
      {
        id: 'category-map',
        title: '1. What the category covers',
        content:
          'Carriers handle the vet-run and the flight — hard-shell for durability and airline compliance, soft-sided for cabins and cars. Car travel accessories restrain pets in motion: crash-tested harnesses, seat anchors, barriers, and seat covers that protect both upholstery and dog. Strollers carry seniors, recovering patients, and small pets on long family walks. Bicycle trailers and baskets tow and carry small dogs on rides. Backpack carriers strap cats and small dogs to hikers. Slings and purses round out the carrying options for the smallest pets. Each family has its own safety physics, and each has a dedicated guide in this library.',
        tips: [
          'Every piece here is chosen around restraint physics, not looks.',
          'The right family depends on destination: vet, road trip, trail, or sidewalk.',
          'Size for the pet\'s full adult frame with room to shift.',
        ],
      },
      {
        id: 'sizing-ventilation',
        title: '2. The two shared rules: size and air',
        content:
          'Across every product in this category, two rules repeat. Size: the pet must stand at full height and turn around inside any carrier, trailer, or backpack — cramped containment creates panic, and panicking pets injure themselves and escape. Ventilation: airflow on multiple sides matters in every season, because pets cool by panting and trapped air turns carriers into ovens in minutes, even in mild weather. Both rules get checked before every trip, along with the structural audit — zippers, seams, clips, and anchors hold lives in motion.',
        tips: [
          'Stand-and-turn room inside any containment, always.',
          'Multi-side airflow — panting pets need moving air, not vents.',
          'Pre-trip audits of zippers, clips, seams, and anchors.',
        ],
      },
      {
        id: 'heat-rule',
        title: '3. The rule that outranks everything',
        content:
          'Never leave a pet in a parked vehicle — not in shade, not with windows cracked, not "just for a minute." Interior temperatures climb past safe within minutes on warm days, and cracked windows change that barely at all. This applies to every product in this category: a carrier in a parked car is an oven with a handle. Plan trips around pet-in-car time, use drive-throughs, and leave pets home on warm errand days. The rest of this category\'s safety engineering is meaningless beside this single rule.',
        tips: [
          'No parked-car waits, ever — minutes turn dangerous on warm days.',
          'Cracked windows do not meaningfully cool a car\'s interior.',
          'Errands on warm days happen pet-free.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Right family, right job',
        items: [
          { highlight: 'Carriers, car gear,', text: 'strollers, bike, and backpacks — each has a guide.' },
          { highlight: 'Destination decides', text: 'which family serves the trip.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Sized and ventilated',
        items: [
          { highlight: 'Stand-and-turn room', text: 'inside every containment.' },
          { highlight: 'Multi-side airflow', text: 'for panting-cooled passengers.' },
        ],
      },
      {
        icon: 'heart',
        title: 'The parked-car rule',
        items: [
          { highlight: 'Never unattended', text: 'in vehicles — the category\'s one absolute.' },
          { highlight: 'Errands pet-free', text: 'on warm days, no exceptions.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What should I buy first for a new pet?',
        answer:
          'A carrier sized for the adult pet — it serves vet visits from week one and every travel decision later. Car restraint gear comes next for any dog riding in the car; the rest of the category fills in as your travel life demands it.',
      },
      {
        question: 'Is a harness enough for car safety?',
        answer:
          'A crash-tested harness properly anchored dramatically improves safety for medium and large dogs, though no solution matches a proper crate for pure containment. Look for harnesses tested to a recognized crash standard, anchor to the seatbelt system as instructed, and replace any gear that has already been through a collision — stressed webbing fails quietly the second time.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/carriers': {
    heroTitle: 'Pet Carriers Buying Guide',
    heroSubheadline:
      'Hard-shell, soft-sided, and backpack styles — sizing for stand-and-turn room, airline checks, and the familiarization that makes carriers safe places.',
    metaDescription:
      'How to choose pet carriers: hard-shell versus soft-sided, sizing for standing and turning, airline compliance, top-loading for cats, seatbelt loops, and carrier training.',
    introSummary:
      'The carrier is the most-used travel purchase a pet owner makes — vet visits, emergencies, moves, and flights all route through it. A good one fits the pet standing at full height and turning around, opens and closes one-handed under stress, survives a decade of back-seat duty, and — for cats and anxious pets — loads from the top, which changes the entire struggle at the clinic door. This guide covers the styles, the sizing, the airline dimension of the purchase, and the training that turns a carrier from a fear-object into a den.',
    sections: [
      {
        id: 'styles',
        title: '1. Hard-shell, soft-sided, and the cat question',
        content:
          'Hard-shell carriers are the rugged standard: rigid protection in trunks and cargo holds, easy to disinfect after accidents, and the style airlines require for cargo transport. Soft-sided carriers flex into cabin footwells and car seats, open wide for loading, and suit trained travelers — they are also what most cabin-compliant airline carriers are. Top-load designs matter enormously for cats: lowering a cat down into a front-loading box through a narrow door is a two-person wrestling act, while lowering gently through a wide top opening is routine. Many households keep both: the soft everyday carrier and the hard-shell for flights and emergencies.',
        tips: [
          'Hard-shell for cargo, durability, and disinfecting; soft-sided for cabins and cars.',
          'Top-load doors transform cat loading and vet-day stress.',
          'A dedicated emergency carrier in the hard-shell style is worth owning.',
        ],
      },
      {
        id: 'sizing',
        title: '2. Sizing: stand, turn, and stretch',
        content:
          'The pet should stand at full height without ducking and turn around inside the carrier — measure the pet\'s standing height at the head and body length from nose to tail base, and check interior dimensions rather than exterior, because walls and padding eat inches. Growth is the puppy-and-kitten trap: buy for the projected adult size or accept a second purchase. Weight matters to the human side of the equation: the carrier plus a fifteen-pound cat is liftable forever; the same carrier plus a forty-pound dog needs wheels or a ramp plan before the airport run.',
        tips: [
          'Interior dimensions only — walls and padding eat real inches.',
          'Buy to the adult size for growing pets.',
          'Carrier-plus-pet weight determines whether you need wheels or a strap plan.',
        ],
      },
      {
        id: 'airline-compliance',
        title: '3. Airline travel: confirm before you fly',
        content:
          'Airline pet policies change frequently and differ between carriers, aircraft types, and routes — cabin dimension limits, cargo requirements, breed restrictions, and documentation all vary, so the only reliable procedure is checking your specific airline\'s current pet policy before booking and again before flying. Cabin carriers generally need to fit under the seat in front of you; cargo transport requires hard-shell kennels with fixed food and water dishes and absorbent bedding, plus health documentation your veterinarian provides. Book pet space early — airlines cap the number of animals per cabin, and arriving without a confirmed pet reservation is the classic travel disaster.',
        tips: [
          'Check the airline\'s current pet policy at booking and again before flying.',
          'Cabin carriers must fit under-seat; cargo needs IATA-style hard kennels.',
          'Reserve pet space at booking — cabins cap animal counts.',
        ],
      },
      {
        id: 'carrier-training',
        title: '4. Making the carrier a safe place',
        content:
          'A carrier that only appears for vet visits becomes a panic trigger — the cat who sees it once a year associates it with needles, and the fight at the door gets worse every year. The fix is residency: the carrier lives open on the living room floor with a fleece blanket inside, treats appear in it unpredictably, and pets nap in it voluntarily. Feed nervous pets near it, then in it. By the time travel day comes, loading is a hand on a familiar bed rather than a capture. In-clinic and in-car, a towel draped over the carrier reduces visual stimulation — a calm trick that costs nothing.',
        tips: [
          'The carrier lives open at home — treats and naps inside, always.',
          'Drape a towel for travel: darkness calms most cats and anxious dogs.',
          'Rescue remedy is no substitute for familiarity — build it months ahead.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Sized and styled right',
        items: [
          { highlight: 'Stand-and-turn', text: 'room by interior dimensions.' },
          { highlight: 'Top-load for cats', text: '— the difference between routine and wrestling.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Travel-proof build',
        items: [
          { highlight: 'Solid hardware', text: 'that opens one-handed under stress.' },
          { highlight: 'Airline-confirmed', text: 'before booking, not at the gate.' },
        ],
      },
      {
        icon: 'heart',
        title: 'A den, not a trap',
        items: [
          { highlight: 'Open at home', text: 'with blankets and surprise treats.' },
          { highlight: 'Towel-draped travel', text: 'for calm rides and waiting rooms.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What size carrier do I need?',
        answer:
          'One where your pet stands at full height without ducking and turns around freely — measured against interior dimensions, not exterior. Growing pets get sized to their projected adult frame. When in doubt, size up: cramping causes panic, and panic causes injuries.',
      },
      {
        question: 'How do I get my cat into the carrier without a fight?',
        answer:
          'Keep the carrier out permanently as furniture, top-loading, with a blanket that smells like home. Place treats and meals in and around it for weeks. On travel day, load gently through the top in a small room with the door shut, drape a towel, and go. Cats who only see carriers on vet day learn to fight them — familiarity is the entire strategy.',
      },
      {
        question: 'Can I bring my pet in the airplane cabin?',
        answer:
          'Often yes for pets fitting an under-seat carrier — but policies, dimension limits, fees, and pet-count caps vary by airline and aircraft, and brachycephalic breeds face restrictions on some routes. Confirm the current policy with your airline before booking and reserve pet space immediately after — cabin spots are capped and sell out.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/car-travel-accessories': {
    heroTitle: 'Pet Car Travel Accessories',
    heroSubheadline:
      'Crash-tested restraints, barriers, hammocks, and ramps — the gear that keeps dogs safe in motion and cars survivable after muddy adventures.',
    metaDescription:
      'How to choose dog car travel gear: crash-tested harnesses and anchors, barriers, seat cover hammocks, ramps for SUVs, and the never-leave-in-parked-car rule.',
    introSummary:
      'Car travel gear does two jobs: it restrains the pet so a sudden stop does not turn them into a projectile, and it protects the car so mud, hair, and drool do not end the upholstery. The safety half comes first — an unrestrained dog becomes a danger to itself and every human in the vehicle in a collision, and even a harness clipped to a seatbelt buckle beats nothing by an enormous margin. This guide covers restraint options honestly, the protective layer, and the ramp question for big dogs and bad hips.',
    sections: [
      {
        id: 'restraints',
        title: '1. Restraints: what actually protects',
        content:
          'The strongest option for most dogs is a crash-tested travel harness anchored to the seatbelt system — look for harnesses tested to a recognized crash standard and follow the anchoring instructions exactly, because a strong harness clipped to the wrong point still fails. A secured, appropriately sized travel crate is the other strong option, especially for small dogs and cats: strapped or blocked so it cannot become a projectile itself. Seatbelt-strap tethers that clip to a collar are dangerous — collision forces concentrate on the neck. Zip-line style runs let dogs move side-to-side but build momentum before the stop; they contain, they do not protect. The front seat is off-limits for pets — passenger airbags deploy with forces that injure dogs even in minor collisions.',
        tips: [
          'Crash-tested harness or secured crate — anchored exactly as instructed.',
          'Never clip restraints to collars; never seatbelt-tether a collar.',
          'Front seats are for humans — airbags and dogs do not mix.',
        ],
      },
      {
        id: 'protection',
        title: '2. Protecting the car (and the cleanup)',
        content:
          'Hammock-style seat covers span the back seat, blocking the floor gap, catching hair and mud, and keeping anxious dogs lower and calmer; bench-style covers protect the seat while allowing a human passenger to share it. Cargo-area liners protect trunks and SUV beds, and door protectors save window sills from paw scratches — the most common car damage dogs do. Look for waterproof backing, non-slip undersides, machine-washable fabric, and headrest-attachment straps that hold under a dog\'s weight shifting in corners. Between trips, shake covers out and wash them — accumulated grit grinds into upholstery exactly the way it does into carpet.',
        tips: [
          'Hammocks block the floor gap and keep dogs calmer and lower.',
          'Waterproof, non-slip, machine-washable — the cover trinity.',
          'Door protectors save window sills, the number-one paw-damage zone.',
        ],
      },
      {
        id: 'ramps-and-comfort',
        title: '3. Ramps, barriers, and ride comfort',
        content:
          'SUV tailgates are chest-height for even large dogs, and every jump down loads shoulders, elbows, and hips — senior dogs and heavy breeds need a ramp or steps for the cargo area, introduced with treats like any new equipment. Barriers — mesh or metal — separate cargo-area dogs from the cabin, protecting the driver from a decided lap-dog and containing excitement; they supplement restraint rather than replacing it. On long trips, plan water and walk stops every few hours, keep the car temperate, and never feed a big meal right before departure for the nausea-prone. And the absolute rule that ends this guide and every conversation in this category: pets are never left in parked cars — minutes turn dangerous on warm days, cracked windows do not help meaningfully, and no gear purchases change that physics.',
        tips: [
          'Ramps for seniors and heavy dogs boarding SUVs — save the joints.',
          'Barriers contain; they do not protect. Restraint still rides along.',
          'Walk and water stops every few hours; never a parked car, ever.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Real restraint',
        items: [
          { highlight: 'Crash-tested gear', text: 'anchored exactly as instructed.' },
          { highlight: 'Collar-tethers never', text: '— collision forces hit the neck.' },
        ],
      },
      {
        icon: 'check',
        title: 'Car survived too',
        items: [
          { highlight: 'Hammocks and liners', text: 'with waterproof non-slip backs.' },
          { highlight: 'Door protectors', text: 'for the window-sill scratch zone.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Comfort and the absolute',
        items: [
          { highlight: 'Ramps for seniors', text: 'and heavy breeds boarding tall vehicles.' },
          { highlight: 'Never parked-car', text: '— no accessory changes that rule.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are dog seatbelt harnesses actually safe?',
        answer:
          'The crash-tested ones, properly anchored, meaningfully are — they distribute collision forces across the chest and body and keep the dog from becoming a projectile. The failure modes are fake-tested gear and wrong anchoring: buy harnesses with stated crash testing, follow the mounting instructions exactly, and replace any harness that has been through a collision, even a minor one.',
      },
      {
        question: 'Where is the safest place for my dog in the car?',
        answer:
          'The back seat in a crash-tested harness, or a secured crate in the cargo area for SUVs — never the front seat, where airbags deploy with forces that injure dogs, and never loose anywhere in the cabin. However your dog rides, the arrangement should let you focus on driving rather than managing the passenger.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/strollers': {
    heroTitle: 'Pet Strollers Buying Guide',
    heroSubheadline:
      'Wheels for seniors, recovering patients, and small-city pets — capacity ratings, wheel types, canopy coverage, and the introduction that makes them work.',
    metaDescription:
      'How to choose pet strollers: weight capacity, swivel versus fixed wheels, canopy and mesh coverage, cabin size, folding, and introducing pets to the ride.',
    introSummary:
      'A stroller extends walking life for pets whose legs no longer cover the distance: seniors who still love the smells but not the miles, dogs recovering from surgery on restricted activity, small dogs joining long family outings, and cats who experience the outdoors safely through mesh. Like every product in this category, a stroller is containment in motion — capacity ratings, wheel quality, and cabin security are the safety decisions, and the introduction decides whether the pet rides happily or files a daily protest. This guide covers all of it.',
    sections: [
      {
        id: 'capacity-cabin',
        title: '1. Capacity and cabin: the honest numbers',
        content:
          'Weight ratings are structural — exceed them and the frame flexes, wheels fail, and the fold mechanism wears out early, so check the rating against your pet\'s actual weight with real margin, and remember long dogs need cabin length even when the weight fits. The cabin should let the pet stand and turn; a cramped stroller gets a cramped, unhappy passenger. Multi-pet cabins sound generous but share the same math: two fifteen-pound dogs plus gear approaches a thirty-plus-pound load, which is a different stroller class than either dog alone. Deep cabins with low entry openings load stiff seniors far more gently than shallow tubs with high walls.',
        tips: [
          'Weight rating with margin — the frame, wheels, and fold depend on it.',
          'Cabin length matters for long dogs even when the weight fits.',
          'Two pets plus gear is a bigger stroller class than either pet alone.',
        ],
      },
      {
        id: 'wheels-canopy',
        title: '2. Wheels, terrain, and canopy coverage',
        content:
          'Swivel front wheels turn on a dime for sidewalks and stores; lock them straight for gravel, grass, and speed, because unlocked swivels chatter on rough ground. Fixed-wheel strollers are the joggers and trail models — built for pace and terrain rather than aisles. Canopy coverage is weather plus privacy: mesh panels give airflow, bug protection, and filtered views for stimulated cats; rain covers extend the season; and zippered canopies that close fully contain the escape-minded. On cabin security — the same rule as everywhere in this category: zips and latches get tested before the first ride, because a stroller that opens on a hill is a carrier rolling with the wheels engaged.',
        tips: [
          'Swivel for sidewalks, locked or fixed for trails and speed.',
          'Full mesh airflow for cats; zippered canopies for the escape-minded.',
          'Test zips and latches before the first hill — containment is the product.',
        ],
      },
      {
        id: 'introduction-use',
        title: '3. Introduction and daily use',
        content:
          'Introduce the stroller indoors with the canopy open and treats scattered in the cabin — let the pet climb in and out voluntarily for days before the first ride. First outings are short, flat, and treat-heavy; anxious pets ride better with a familiar blanket and partial canopy coverage that limits visual overwhelm. In daily use: strollers supplement exercise, they do not replace it for able dogs — the senior who rides to the park still gets his slow sniffing walk when he wants it. Watch paw-heat on summer pavement — a stroller lifts pets above the asphalt that burns feet on hot days, one of its quiet genuine benefits.',
        tips: [
          'Treats in the cabin, indoors, days before the first ride.',
          'Familiar blankets and partial canopies for anxious riders.',
          'Rides supplement walks for able dogs; they never replace them.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Rated and roomy',
        items: [
          { highlight: 'Capacity with margin', text: 'for frame, wheels, and fold longevity.' },
          { highlight: 'Stand-and-turn cabin', text: 'with gentle low entries for seniors.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Built for the terrain',
        items: [
          { highlight: 'Right wheels', text: 'swivel for streets, locked for trails.' },
          { highlight: 'Tested zips', text: '— containment rolling is containment failing.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Introduced with treats',
        items: [
          { highlight: 'Indoor first', text: 'with voluntary climbing for days.' },
          { highlight: 'Above-the-asphalt', text: 'rides on hot days spare paws.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are pet strollers ridiculous?',
        answer:
          'For seniors who tire before their curiosity does, recovering surgical patients on restricted activity, cats who deserve outdoor time without the risks, and small dogs on long family outings — they are genuinely kind equipment. The ridicule theory fades the first time a fifteen-year-old dog gets his park smells back without the miles his hips cannot cover.',
      },
      {
        question: 'What weight capacity do I need?',
        answer:
          'Your pet\'s actual weight plus real margin — twenty-five percent is a sensible buffer — and remember cabin length for long-bodied dogs even when the scale fits. Two riders plus a folded rain cover pushes small strollers toward their limits fast; size the stroller to the heaviest realistic configuration, not the empty one.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/backpack-carriers': {
    heroTitle: 'Pet Backpack Carriers Buying Guide',
    heroSubheadline:
      'Ventilated rides for small pets and hiking humans — weight limits that protect both species, rigid bases for spines, and the acclimation that makes it work.',
    metaDescription:
      'How to choose pet backpack carriers: ventilation panels, weight limits for pet and human comfort, padded straps and waist belts, rigid spine support, and gradual acclimation.',
    introSummary:
      'A backpack carrier puts a small dog or cat at shoulder height and lets a human carry the weight where legs go anyway — hikes, city walks, stairs, and crowded events where little paws struggle. The good ones are ventilated on multiple sides, honestly rated for weight (the pet\'s and your spine\'s), built with real suspension — padded straps and a waist belt — and structured so the pet rides on a rigid base rather than sagging fabric. The introduction decides everything, and this guide covers it along with the buying decisions.',
    sections: [
      {
        id: 'ventilation-structure',
        title: '1. Ventilation and structure',
        content:
          'Panting pets need airflow from multiple sides — mesh panels facing front, sides, and top keep air moving in every season, and a single small window turns the pack into a greenhouse on a warm walk. The base should be rigid or semi-rigid: pets ride on structure, not on stretched fabric that sags into a sway-backed hammock, which is uncomfortable for them and unstable for you. Bubble-window style carriers give the pet a view (excellent for curious dogs, overwhelming for anxious ones), and expandable-top styles add standing room at rest stops. Whatever the configuration, zippers get tested before every outing — a pack that opens mid-hike is containment failing at altitude.',
        tips: [
          'Multi-side mesh ventilation — one small window is a greenhouse.',
          'Rigid bases protect spines; sagging fabric does not.',
          'Bubble windows suit the curious; anxious pets prefer enclosed mesh.',
        ],
      },
      {
        id: 'weight-and-fit',
        title: '2. Weight ratings and human ergonomics',
        content:
          'Every backpack carrier lists a pet weight limit — honor it, because seams, zippers, and the frame itself are rated to it. The other weight rating is yours: a twenty-pound pet on your back for three miles is a genuine load that wants padded shoulder straps, a sternum strap, and a load-bearing waist belt, exactly like a hiking pack. Try the loaded pack before committing to a trail day, and adjust the suspension so weight rides on your hips rather than hanging from your shoulders. Pets also shift weight — an unstable cat in a top-heavy pack changes your balance on stairs; expect it and pack a little lower than the manufacturer\'s glamour photos suggest.',
        tips: [
          'Honor the pet weight rating; seams and zippers are engineered to it.',
          'Padded straps plus waist belt — pet weight is real pack weight.',
          'Test loaded on stairs before trails; pets shift and topple balance.',
        ],
      },
      {
        id: 'acclimation',
        title: '3. Acclimation and ride rules',
        content:
          'Introduce the pack as furniture first — open at home with treats inside, pet climbing in voluntarily, then short wears standing still, then a lap of the yard, then real walks. Anxious pets acclimate with the top open and a hand for reassurance. Ride rules that hold on every outing: never zip an anxious pet fully enclosed without gradual practice, check paw temperature and airflow on warm days, offer water at stops, and keep ride length matched to the pet\'s comfort — packs are transport between sniffing sessions, not the whole event. Cats ride with a small harness and a clip inside the pack where possible, the extra layer between a startled cat and open air.',
        tips: [
          'Furniture first, treats always — weeks of voluntary climbing beat one forced ride.',
          'Water and airflow checks on warm days; shade stops on hikes.',
          'Cats ride harnessed and clipped inside — the second containment layer.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Air and structure',
        items: [
          { highlight: 'Multi-side ventilation', text: 'for panting passengers.' },
          { highlight: 'Rigid base', text: '— spines ride on structure, not sag.' },
        ],
      },
      {
        icon: 'check',
        title: 'Honest weight math',
        items: [
          { highlight: 'Pet limit honored', text: 'and your spine counted too.' },
          { highlight: 'Real suspension', text: 'waist-belted load riding on hips.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Willing riders',
        items: [
          { highlight: 'Voluntary entries', text: 'built with treats over weeks.' },
          { highlight: 'Rides between sniffs', text: '— never the whole event.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What pets suit backpack carriers?',
        answer:
          'Small dogs and cats within the weight rating, especially those who tire on long hikes, need elevator transport on stairs, or want outdoor time at a safe vantage. Larger pets exceed honest pack ratings quickly — past the mid-twenties of pounds, the human spine becomes the limiting component, and strollers or wagons serve better.',
      },
      {
        question: 'Can I hike with my cat in a backpack?',
        answer:
          'Many adventure cats do exactly this — with full mesh ventilation, a harness and internal clip as the second containment layer, and weeks of acclimation from furniture to yard to trail. Anxious cats may never enjoy it, and that vote stands. Start short, carry treats, and let the cat set the pace.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/bicycle-trailers': {
    heroTitle: 'Bike Pet Trailers Buying Guide',
    heroSubheadline:
      'Tow-behind rides for dogs who come along — hitch compatibility, suspension and venting, internal tethering, and the slow-speed introduction.',
    metaDescription:
      'How to choose bicycle pet trailers: hitch compatibility with your bike, wheel size and suspension, mesh venting and rain covers, internal leash tethers, flags, and safe introduction.',
    introSummary:
      'A tow-behind trailer brings dogs along for rides their legs cannot match — commuting, rail-trail family days, and camping trips. Pet trailers differ from child trailers in their interior: tethering systems, durable floors, and mesh containment built for a passenger who would rather be steering. The buying decisions are hitch compatibility with your actual bike, wheels and suspension for the terrain you ride, venting and weather coverage, and a flag-and-reflective visibility package, because a low trailer in traffic is the risk you are managing. Then the introduction, which starts with the bike parked.',
    sections: [
      {
        id: 'hitch-wheels',
        title: '1. Hitch, wheels, and suspension',
        content:
          'The hitch couples the trailer to your bike\'s rear axle or frame — check that the coupling fits your bike\'s axle type and that a spare coupler is available, because hitches get left on the wrong bike at the worst times. Wheel size and suspension set the ride quality: small wheels suit pavement, larger wheels and some suspension smooth out gravel and trail chatter that otherwise rattles the passenger. The trailer\'s weight rating covers the pet plus anything you load alongside — water, bowls, and gear count. And remember the riding physics before the first mile: a loaded trailer lengthens your rig, widens your turns, stretches braking distances, and changes how the whole train handles in corners.',
        tips: [
          'Confirm the hitch fits your axle; carry the spare coupler.',
          'Bigger wheels and suspension for anything beyond pavement.',
          'Loaded trailers change braking and turning — practice empty first.',
        ],
      },
      {
        id: 'interior',
        title: '2. Interior: tethering, floors, venting',
        content:
          'The interior needs an internal tether or clip that attaches to the pet\'s harness — a loose dog in a moving trailer is a dog exiting a moving trailer, and the tether is the safety line. Floors should be durable and wipeable; foam pads add comfort but must be anchored so they do not slide in corners. Ventilation comes from full mesh front and side panels with a rain cover that stows on board; the cover deploys for weather and stows for airflow, and both states should be operable with the trailer attached. Escape-proofing for determined dogs means zippered mesh panels that latch, checked before every ride, because trailer doors that bounce open on washboard are the classic failure.',
        tips: [
          'Harness-tethered passengers, always — the internal clip is the safety line.',
          'Anchored pads on wipeable floors; comfort that does not slide.',
          'Zippered mesh panels audited before every ride.',
        ],
      },
      {
        id: 'visibility-introduction',
        title: '3. Visibility and the parked-bike introduction',
        content:
          'Trailers ride low and drivers notice bikes, not trailers — a tall safety flag, reflectors on all sides, and bright colored fabric are the visibility package that earns its keep at every crossing. Ride routes you would trust with the trailer: separated paths and calm streets beat arterials. The introduction happens with the bike parked: treats in the trailer, pet climbing in and out voluntarily, then short sits with the door zipped, then slow laps of a driveway, then a first ride measured in gentle minutes. Dogs who love it announce themselves immediately; dogs who hate it deserve honesty about that, and a stroller or backpack instead.',
        tips: [
          'Flags and reflectors — drivers see bikes, not low trailers.',
          'Introduction with the bike parked; first rides in single-digit minutes.',
          'Hating the trailer is a real outcome — alternate transport exists.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Coupled and rated',
        items: [
          { highlight: 'Axle-compatible hitch', text: 'with the spare coupler in the kit.' },
          { highlight: 'Pet plus gear weight', text: 'inside the stated rating.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Contained comfortably',
        items: [
          { highlight: 'Harness tether', text: 'clipped inside on every ride.' },
          { highlight: 'Mesh venting', text: 'with stowed rain cover for weather.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Seen and settled',
        items: [
          { highlight: 'Flag and reflectors', text: 'making the trailer visible to cars.' },
          { highlight: 'Parked-bike introduction', text: 'before the first rolling minute.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can my dog ride in a bike trailer safely?',
        answer:
          'Yes, with the full package: a trailer rated for the weight, the pet harness-tethered to the interior clip, zippered mesh containment audited each ride, flags and reflectors for visibility, and an introduction that starts with the bike parked. Calm-path riding suits trailers better than traffic arterials, and braking and turning need practice with the loaded rig before it feels natural.',
      },
      {
        question: 'What size trailer does my dog need?',
        answer:
          'One where she stands, turns, and lies down inside the cabin, with the combined weight of dog plus any stowed gear under the rating. Long dogs need cabin length more than volume, and large-breed dogs push standard trailers to their limits — check interior floor dimensions against your dog lying stretched, not curled.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/bicycle-carriers': {
    heroTitle: 'Bike Baskets & Carriers Buying Guide',
    heroSubheadline:
      'Front and rear mounts for small dogs — weight limits that protect handling, quick-release mounts, tether clips, and slow-speed introductions.',
    metaDescription:
      'How to choose dog bike baskets and bicycle carriers: weight limits and bike handling, front versus rear mounting, security tethers, ventilation, and safe introduction.',
    introSummary:
      'A bike basket puts a small dog where the ride is — front-mounted between your arms or rear-mounted over the rack — and turns errands and rail-trail mornings into shared outings. The honest physics: every pound in a basket moves your center of gravity, front mounts steer differently, and the class is for small dogs, full stop — the weight ratings are low for real reasons of handling. The good carriers mount securely with quick-release hardware, tether the harnessed dog to the basket, and get introduced at walking speed. This guide covers the choices.',
    sections: [
      {
        id: 'mount-weight',
        title: '1. Mount style and the weight reality',
        content:
          'Front-mounted baskets sit on the handlebars or a dedicated front rack: the dog is visible, conversational, and right there — and every movement she makes steers the bike, which is charming at five miles an hour and genuinely hazardous above it. Rear-mounted carriers ride on the rack over the back wheel: steering stays clean, weight sits low over the rear axle, and the trade is conversation for stability — the better choice for anything beyond casual neighborhood rolls. Both styles carry low weight ratings, typically small dogs in the teens of pounds — honor them, because handling, not just hardware, is the limit. And wind: a dog\'s face at riding speed catches grit and bugs — consider that before the first fast descent, and the eyewear guide in this library if the route demands it.',
        tips: [
          'Front mounts for slow conversational rides; rear racks for anything faster.',
          'Weight ratings are low for handling physics — honor them exactly.',
          'Wind hits basket dogs at riding speed; route choice matters.',
        ],
      },
      {
        id: 'security-features',
        title: '2. Mounting hardware and passenger security',
        content:
          'Quick-release mounting lets the basket move between bikes or come off when parked — check the clamp system fits your handlebar or rack tube diameters and that it stays tight under vibration, because the mount is the part that fails first. Inside, the passenger needs a short leash-tether clipped to a harness — never a collar — holding her in the basket without slack to leap after a squirrel, which is the accident this category actually produces. Look for high-ish sides that contain leaning, a stable base pad, and drain holes if the basket will see rain. Re-check the mount and tether before every ride: two minutes of hardware auditing prevents the classic story.',
        tips: [
          'Quick-release clamps verified on your tube diameters, re-tightened often.',
          'Harness-tethered passengers, no slack — squirrel leaps are the real risk.',
          'Pre-ride audits of mount and tether, every single ride.',
        ],
      },
      {
        id: 'introduction',
        title: '3. Introduction and riding rules',
        content:
          'Introduce the basket with the bike parked and the dog climbing in for treats; then short stationary sits; then walking-pace laps of a quiet lot with a hand ready; then real rides starting in single-digit minutes. Read the passenger honestly — dogs who lean into the wind love it, and dogs who brace, tremble, or try to exit are voting no, which is a real answer. Riding rules for this class: calm streets and separated paths only, modest speeds, no basket rides for anxious dogs, and a plan for every stop — a parked bike with a dog in the basket is not a place to walk away from. Combine with the harness and eyewear guides when the route calls for them.',
        tips: [
          'Parked-bike introductions, walking-pace first laps, hand ready.',
          'Bracing and trembling are a no vote — respect it.',
          'Never walk away from a parked bike with a basket passenger.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Mounted for the bike',
        items: [
          { highlight: 'Front for slow', text: 'conversational rides; rear for pace.' },
          { highlight: 'Verified clamps', text: 'that stay tight under vibration.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Passenger secured',
        items: [
          { highlight: 'Harness tether', text: 'with zero slack for leaps.' },
          { highlight: 'Containing sides', text: 'and a stable base pad.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Honest first rides',
        items: [
          { highlight: 'Walking-speed practice', text: 'before real minutes.' },
          { highlight: 'The no vote respected', text: '— baskets are not for every dog.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How much weight can a bike basket hold?',
        answer:
          'Less than people expect — the class is built for small dogs, with most ratings in the low-to-mid teens of pounds, and the limit is handling as much as hardware: basket weight moves your center of gravity and changes steering, especially front-mounted. Check the specific rating, weigh your dog honestly, and move up to a tow-behind trailer when the math stops working.',
      },
      {
        question: 'Front or rear basket for my dog?',
        answer:
          'Front for slow, social neighborhood rides where you want eyes on the dog at all times; rear rack-mounted for stability at any pace, since weight rides low over the back wheel and steering stays yours. Wiggly passengers and anything above strolling speed both point rearward.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/slings': {
    heroTitle: 'Pet Slings Buying Guide',
    heroSubheadline:
      'Fabric carries for tiny pets and support slings for seniors — two products sharing a name, both chosen around honest weight and body support.',
    metaDescription:
      'How to choose pet slings: front-pouch carry slings for small pets versus rear-support slings for senior dogs, weight limits, fabric breathability, and vet guidance for recovery use.',
    introSummary:
      'The sling category covers two genuinely different products that share a name. Carry slings are pouch-style fabric carriers that hold a small pet against your chest — companionship transport for tiny dogs and calm cats. Support slings are assistive devices: padded straps under a senior\'s or recovering dog\'s hindquarters that let a human share the load of standing, walking, and stair-climbing. Both are chosen around weight honesty, body support, and fabric that breathes — and support slings carry veterinary guidance that carry slings do not. This guide separates them so neither gets bought for the other\'s job.',
    sections: [
      {
        id: 'two-slings',
        title: '1. Two products, one word',
        content:
          'Carry slings are for transport: a pouch, a shoulder strap, a small passenger riding at chest height for errands, hikes, and crowded spaces — the front-carrier experience with less structure than a backpack. They suit pets in the low double-digits of pounds at most, and the best ones include an internal security clip to a harness, because sling passengers lean. Support slings are for mobility: broad padded bands that slide under the belly or hindquarters, with handles above, letting you lift part of a dog\'s weight so weak rear legs still navigate stairs, stand at the bowl, and make progress on walks. If the product description mentions "rear support," "hip," or "post-surgery," it is the second product.',
        tips: [
          'Carry slings transport; support slings assist — check which you are buying.',
          'Internal harness clips make carry slings escape-resistant.',
          'Post-surgery and mobility language means a support sling.',
        ],
      },
      {
        id: 'carry-slings',
        title: '2. Carry slings: weight, fabric, fit',
        content:
          'Weight ratings on carry slings are real — the strap, stitching, and your shoulder all carry the load, and a pet beyond the rating strains seams and your rotator cuff alike. Fabric should be breathable (both species overheat against a chest in minutes) and washable, because sling fabric collects exactly what chest-level pet collects. The pouch should hold the pet seated with head free — never compressed — and an internal clip to the harness is the difference between a leaning passenger and a launched one. Brief wear is the rule: slings are transport between destinations, not housing. Cats ride in slings only when harness-trained and clipped, and their tolerance vote is final, as with every cat garment decision.',
        tips: [
          'Honor the rating — shoulders and seams both feel the excess.',
          'Breathable, washable fabric; heads free, never compressed.',
          'Cats only harnessed and clipped, with their vote respected.',
        ],
      },
      {
        id: 'support-slings',
        title: '3. Support slings: veterinary guidance and technique',
        content:
          'Support slings enter a pet\'s life through a diagnosis — arthritis, hip dysplasia, post-surgical recovery, degenerative myelopathy — and they work best when your veterinarian or rehabilitation therapist demonstrates the technique: how far forward the band sits, how much lift to apply (share the load, do not carry the pet airborne), and how long the sessions run. The sling itself should be broad and padded so it distributes pressure under the belly without digging, with handles at a height that keeps your own back neutral. Cleanliness matters doubly here — these slings work hard and collect what working slings collect, so machine-washable fabric is a requirement. Used correctly, they extend walking life with dignity; used roughly, they chafe and frustrate, so the fitting lesson is part of the product.',
        tips: [
          'Have the vet or rehab therapist demonstrate technique and lift amount.',
          'Broad padded bands under the belly, handles at back-neutral height.',
          'Washable fabric — working slings soil fast.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'The right sling',
        items: [
          { highlight: 'Carry for transport', text: 'of tiny pets, clipped and brief.' },
          { highlight: 'Support for mobility', text: 'under veterinary guidance.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Comfort on both ends',
        items: [
          { highlight: 'Breathable fabric', text: 'against warm chests and working bodies.' },
          { highlight: 'Padded broad bands', text: 'that share load without digging.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Honest limits',
        items: [
          { highlight: 'Weight ratings honored', text: 'by the stitching and the shoulder.' },
          { highlight: 'Therapist-taught technique', text: 'for recovery-grade use.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can a sling help my senior dog walk?',
        answer:
          'A rear support sling often can — it shares hind-limb load for stairs, standing, and shorter walks, letting weak legs do what they still can. The technique matters as much as the product, so have your veterinarian or a rehabilitation therapist demonstrate the band position and lift amount, and treat the sling as one piece of a mobility plan that may also include joint support and ramps at home.',
      },
      {
        question: 'Are carry slings safe for cats?',
        answer:
          'For harness-trained, clipped-in cats who tolerate close carry — with their preference treated as the deciding vote. The internal clip to a harness is non-negotiable, the head stays free, and sessions run minutes. Many cats decline the entire arrangement, which is a perfectly valid feline ruling.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'travel-and-outdoor/purses': {
    heroTitle: 'Pet Carrier Purses Buying Guide',
    heroSubheadline:
      'Structured carriers disguised as handbags — rigid frames for spines, real ventilation, security clips, and brief-wear rules for small pets.',
    metaDescription:
      'How to choose pet carrier purses: structured versus slouchy builds for spine support, ventilation panels, internal security clips, weight limits, and honest brief-wear use.',
    introSummary:
      'Carrier purses are the civil answer to "she comes with me" — a handbag built around a small pet: structured walls, ventilation panels, and a passenger compartment where the lipstick would normally live. The honest version of this category is a real carrier with better aesthetics; the dishonest version is a fashion bag with a hole in it, and the difference is structure, airflow, and security hardware. This guide separates the two so the purse you buy actually carries the pet safely.',
    sections: [
      {
        id: 'structure',
        title: '1. Structure: the honest dividing line',
        content:
          'A real carrier purse has a rigid or semi-rigid frame — the compartment holds its shape with the pet inside, so her spine stays supported and the bag does not collapse around her when you set it down or bend over. Slouchy bags flex with every movement, compressing the passenger and leaving her riding in a fabric taco. Check the base specifically: a firm floor means the bag sets down level with the pet stable; a soft bottom means every set-down is a balance event. Structure is also what keeps ventilation panels open — mesh windows only breathe when something holds them in shape.',
        tips: [
          'Rigid frames and firm floors — structure is the category\'s dividing line.',
          'Mesh only breathes when the bag holds its shape around it.',
          'Slouchy means compression; the passenger rides in a taco.',
        ],
      },
      {
        id: 'ventilation-security',
        title: '2. Ventilation, security, and access',
        content:
          'Ventilation needs at least two mesh panels on different faces so air moves through rather than pooling — a single porthole is decoration. The top or side opening should be wide enough for two-handed loading of a reluctant passenger, and it must zip or latch, because purse-class escapes happen in restaurants and waiting rooms, not on trails. An internal security clip to the pet\'s harness is the feature that turns a fashion moment into a containment system — a startled cat in an open-topped purse is exactly the story the clip prevents. Exterior zip pockets for keys and phones keep the human cargo out of the pet compartment, where a phone screen and a set of keys are hazards worth separating.',
        tips: [
          'Two or more mesh faces for actual airflow.',
          'Wide zippered openings — two-handed loading of the reluctant.',
          'Internal harness clip: the difference between carrier and escape story.',
        ],
      },
      {
        id: 'weight-wear',
        title: '3. Weight honesty and the wear rules',
        content:
          'Carrier purses suit small pets — the practical ceiling sits in the low double digits of pounds, where the pet\'s weight plus the bag\'s structure still hangs comfortably from one shoulder, and the rating in the listing is the real limit. Straps should be wide, adjustable, and preferably crossbody-capable — thin straps dig within an hour, and a bag that rotates on the shoulder distracts you from the passenger. Wear runs brief by design: these are transport between destinations — cafe, office, appointment — not housing for the afternoon. In warm rooms and cars, the ventilation reality and the parked-car absolute apply exactly as they do to every carrier in this library.',
        tips: [
          'Ratings honored; the practical class is small pets, period.',
          'Wide crossbody straps that do not rotate with a shifting passenger.',
          'Brief transport wear — never housing, never in parked cars.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Structured like a carrier',
        items: [
          { highlight: 'Rigid frame and base', text: '— shape under load, level set-downs.' },
          { highlight: 'True mesh ventilation', text: 'on at least two faces.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Secured like one too',
        items: [
          { highlight: 'Harness clip inside', text: 'and wide zippered openings.' },
          { highlight: 'Separate pockets', text: 'keep keys away from passengers.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Brief and honest',
        items: [
          { highlight: 'Small-pet class', text: 'with ratings genuinely honored.' },
          { highlight: 'Transport between places', text: '— never afternoon housing.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I use a regular designer bag as a pet carrier?',
        answer:
          'For a calm, tiny pet on a two-minute errand, people do — but the honest answer is no bag is a carrier until it has structure, ventilation, and a way to close and secure. A fashion tote flexes around the pet, holds heat, and opens when bumped. Purpose-built carrier purses deliver the look with the safety architecture; that is the entire reason they exist.',
      },
      {
        question: 'What size pet fits a carrier purse?',
        answer:
          'The pets who fit honestly sit in the small-dog and calm-cat range — roughly the low double digits of pounds, and always within the specific listing\'s rating. The pet should sit, stand, and turn in the structured compartment; if she fits only curled, the purse is a photo prop rather than transport, and a soft-sided carrier serves better.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // WELLNESS
  // =========================================================================
  wellness: {
    heroTitle: 'Pet Wellness Products',
    heroSubheadline:
      'Supplements, remedies, and daily-care products — what supports health, what needs a diagnosis first, and how to shop the category honestly.',
    metaDescription:
      'Shop pet wellness products with confidence: supplements and vitamins, itch and digestive remedies, dental, eye, and ear care, DNA tests — with veterinary-consult guidance.',
    introSummary:
      'Wellness is the category where shopping and medicine stand closest together, and it deserves the clearest framing: these products support health and daily care — they do not diagnose, and they do not replace veterinarians. Supplements, remedies, dental and eye and ear care products, and DNA tests all have real, useful places in a pet\'s life, and the skill is knowing which products are daily maintenance, which need a diagnosis behind them, and which belong to conversations with your vet. This overview maps the territory so every subcategory gets shopped in the right spirit.',
    sections: [
      {
        id: 'support-not-substitute',
        title: '1. Support, not substitution',
        content:
          'Wellness products occupy the space between complete nutrition and veterinary medicine. A complete-and-balanced diet meeting AAFCO profiles supplies what healthy pets need; supplements fill specific, verified gaps. Cleaners and daily-care products maintain healthy ears, eyes, and teeth between professional care. Remedies soothe minor, transient issues — and anything persistent, worsening, or sudden belongs to a veterinarian, because the same symptom maps to harmless and dangerous causes, and products chosen without a diagnosis delay the ones that matter. The standing habit: read labels, check what a product actually claims, and route symptoms to the vet while products handle maintenance.',
        tips: [
          'Products maintain and support; veterinarians diagnose and treat.',
          'Persistent or sudden symptoms get appointments before shopping.',
          'Read claim language — "supports" and "treats" are different words.',
        ],
      },
      {
        id: 'quality-marks',
        title: '2. Shopping the category: quality marks and honesty',
        content:
          'A few markers separate serious products from shelf decoration. In supplements, look for the NASC (National Animal Supplement Council) seal on US products and third-party-testing language — quality companies say what verification their products carry. In dental products, the VOHC (Veterinary Oral Health Council) acceptance mark indicates demonstrated effect. Across everything, complete labels — full ingredient lists with amounts, no proprietary-blend fog, clear species labeling (dog, cat, or both), and weight-based dosing — are the baseline of competence. Products that will not say what is in them or at what dose do not get bought.',
        tips: [
          'NASC seal for supplements; VOHC acceptance for dental claims.',
          'Full-disclosure labels with weight-based dosing, or nothing.',
          'Species-specific products matter — dog and cat physiology differ.',
        ],
      },
      {
        id: 'vet-partnership',
        title: '3. The veterinary partnership',
        content:
          'The pets who benefit most from this category — seniors, chronic-condition patients, allergy sufferers, dental-disease breeds — are exactly the pets whose wellness plans should be shaped with a veterinarian. Bring the list of what you are giving to appointments; ask which supplements and products fit the specific animal, and at what doses; and treat persistent symptoms as the appointments they are. The subcategory guides in this library — supplements, itch remedies, joint care, digestive support, dental, eye, ear, and DNA testing — each carry the specifics, with the same framing throughout: good products, honest claims, veterinary partnership for the medical half.',
        tips: [
          'Bring your supplement list to every vet visit.',
          'Seniors and chronic-condition pets get product plans shaped with the vet.',
          'Each subcategory guide carries its own dosing and safety specifics.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Right-sized role',
        items: [
          { highlight: 'Maintenance and support', text: 'between nutrition and medicine.' },
          { highlight: 'Symptoms to the vet', text: '— products do not diagnose.' },
        ],
      },
      {
        icon: 'check',
        title: 'Verified products',
        items: [
          { highlight: 'NASC and VOHC', text: 'marks indicate demonstrated standards.' },
          { highlight: 'Full-disclosure labels', text: 'with real dosing information.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Vet partnership',
        items: [
          { highlight: 'Lists shared', text: 'at every appointment.' },
          { highlight: 'Plans shaped', text: 'for the specific animal.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Does my pet need vitamins if he eats complete food?',
        answer:
          'Usually no — a complete-and-balanced diet meeting AAFCO profiles delivers what healthy pets need, and adding a general multivitamin on top can oversupply. Supplements earn their place for specific, verified purposes — joint support for seniors, omega-3s for diagnosed inflammation, therapeutic diets under veterinary guidance — which is a conversation, not an aisle sweep.',
      },
      {
        question: 'Can wellness products replace vet visits?',
        answer:
          'No — and the framing matters: these products maintain healthy bodies between professional care. Symptoms that persist, worsen, or appear suddenly are diagnostic questions, and products chosen without a diagnosis can delay real treatment while the cause advances. Support your pet\'s health daily; route changes in that health to the professionals.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/supplements-and-vitamins': {
    heroTitle: 'Pet Supplements & Vitamins Buying Guide',
    heroSubheadline:
      'Targeted support for joints, skin, and digestion — choosing verified products, dosing by weight, and the conversations that come first.',
    metaDescription:
      'How to choose pet supplements and vitamins: NASC-labeled products, omega-3 and joint support, weight-based dosing, avoiding human products, and veterinary consults.',
    introSummary:
      'Supplements fill verified gaps: omega-3s from fish oil for diagnosed inflammation and coat support, joint-support compounds for seniors and large breeds, probiotics for digestive transitions, and therapeutic products under veterinary guidance. The honest baseline is that healthy pets eating complete-and-balanced AAFCO diets usually need no general multivitamin at all — supplementation is targeted, not default. The buying skill is choosing verified products with full-disclosure labels, dosing by body weight, keeping human products out of pet mouths, and shaping the plan with a veterinarian for any pet with real medical needs.',
    sections: [
      {
        id: 'do-they-need',
        title: '1. Who actually needs supplements',
        content:
          'The targeted-need roster: seniors with vet-observed joint changes, large-breed dogs on joint-support plans, pets with diagnosed skin conditions where omega-3s from fish oil are commonly recommended, digestive systems in transition (post-illness, diet changes, stress), and any pet on a therapeutic plan a veterinarian has shaped. The no-need default: healthy pets eating complete-and-balanced diets with no symptoms — for them, a general multivitamin is marketing, and adding one on top of complete food can oversupply fat-soluble vitamins the body stores rather than excretes. The first purchase in this category is often a conversation.',
        tips: [
          'Targeted needs only — joint, skin, digestion, therapeutic plans.',
          'Complete-diet healthy pets usually need no multivitamin at all.',
          'Fat-soluble vitamins accumulate; more is not better.',
        ],
      },
      {
        id: 'quality-labels',
        title: '2. Verification and label honesty',
        content:
          'The quality markers in this category are real and checkable. The NASC (National Animal Supplement Council) seal marks US products from companies audited for quality systems; third-party-testing language and certificates of analysis indicate batch verification. Full-disclosure labels list ingredients with amounts — "proprietary blend" fog means you cannot dose what you cannot see. Check species labeling carefully: dog and cat physiology differ, doses differ, and some ingredients safe for one are unsafe for the other. Expiration dating and storage instructions matter for potency, especially omega-3 products, which oxidize — fresh-smelling fish oil is a quality signal, and rancid-smelling product is discarded, not finished.',
        tips: [
          'NASC seal, third-party testing, and full amounts on the label.',
          'Species and weight dosing checked every time.',
          'Rancid fish oil goes in the trash — oxidized omega-3s are counterproductive.',
        ],
      },
      {
        id: 'human-products-danger',
        title: '3. The human-product rule and the vet conversation',
        content:
          'Human supplements are not pet supplements, and some of the differences are dangerous: xylitol — a sweetener common in human gummies and chewables — is acutely toxic to dogs, and human dose concentrations assume human weights and metabolisms. Buy pet-formulated products, dose by the pet\'s weight per the label, and introduce one new supplement at a time so any reaction has a single suspect. For pets on medications, the supplement conversation happens with the veterinarian or pharmacist before the purchase — interactions are real. And progress-check: joint and coat supplements show their effects over weeks and months, so note a start date and evaluate honestly rather than rebuying on faith.',
        tips: [
          'Never human products — xylitol in human gummies is acutely toxic to dogs.',
          'One new supplement at a time, weight-dosed, start-dated.',
          'Medication interactions asked about before the purchase.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Verified and labeled',
        items: [
          { highlight: 'NASC + testing', text: 'marks that mean something.' },
          { highlight: 'Full amounts disclosed', text: 'or the label fails the dose.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Pet-safe by default',
        items: [
          { highlight: 'No human products', text: '— xylitol and dosing differ.' },
          { highlight: 'One at a time', text: 'introduced, weight-dosed, dated.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Vet-shaped plans',
        items: [
          { highlight: 'Targeted needs', text: 'for the specific animal.' },
          { highlight: 'Honest evaluation', text: 'after a real trial window.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I give my healthy dog a daily multivitamin?',
        answer:
          'Usually not — a complete-and-balanced AAFCO diet already delivers the profile, and added fat-soluble vitamins accumulate rather than flush away. Save supplementation for targeted, verified needs: joint support for seniors, omega-3s where recommended, therapeutic plans from your vet. If you suspect a gap, the bloodwork conversation beats the multivitamin purchase.',
      },
      {
        question: 'Do joint supplements actually work?',
        answer:
          'The quality ones, given honestly over months, show modest real effects for many pets — omega-3 (EPA/DHA) from fish oil carries the strongest reputation among common joint nutrients, and glucosamine-chondroitin combinations help enough pets that vets recommend trial runs. Manage expectations: support, not reversal. The effects build over four-to-eight weeks, so start-date and honest evaluation decide whether the product earns its shelf space.',
      },
      {
        question: 'Can I give my dog my fish oil capsules?',
        answer:
          'Fish oil is the near exception — the omega-3s are the same molecules — but human capsules dose for human weights, and some human formulations include additives. The cleaner path is pet-formulated fish oil with weight-based dosing, which also lets you avoid the gelatin-sweetener combinations human gummies carry. Ask your vet for the EPA/DHA amount appropriate to your dog and buy to that number.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/itch-remedies': {
    heroTitle: 'Pet Itch Remedies Buying Guide',
    heroSubheadline:
      'Soothing the scratch while the cause gets diagnosed — honest relief products, the allergy landscape, and the red flags that skip the shelf entirely.',
    metaDescription:
      'How to choose pet itch remedies: colloidal oatmeal and hot-spot sprays for mild relief, the allergy and parasite causes, and the symptoms that mean a vet visit now.',
    introSummary:
      'Itching is the most common skin complaint in dogs and cats, and the honest framing matters: scratching is a symptom with a long cause list — fleas, environmental allergies, food reactions, infections, and dry skin among them — and products soothe symptoms while diagnoses treat causes. There is real, useful relief on this shelf for mild and transient itching, and there are symptoms that skip the shelf and go straight to the veterinarian. This guide covers both halves so the scratching gets soothed and the cause gets found.',
    sections: [
      {
        id: 'causes',
        title: '1. Why pets itch: the cause map',
        content:
          'Fleas lead the list — a single bite can trigger intense reaction in allergic pets, and the first response to sudden itching is always a flea comb and prevention audit before any product purchase. Environmental allergies — pollens, dust mites, molds — produce seasonal scratching, paw-licking, and face-rubbing, and they often worsen with age. Food reactions cause year-round itching, classically at paws and ears, and require proper elimination trials rather than guesswork. Infections — yeast and bacteria — thrive in warm folds and moist ears, and they need prescription treatment. Dry winter skin, over-bathing, and harsh shampoos cause simple transient itching. The map matters because the products differ and the treatment paths diverge entirely.',
        tips: [
          'Flea comb and prevention audit first — always, before the shelf.',
          'Seasonal patterns suggest environmental; year-round suggests food.',
          'Moist folds and odorous ears point toward infection — vet territory.',
        ],
      },
      {
        id: 'relief-products',
        title: '2. Honest relief for mild itching',
        content:
          'Colloidal oatmeal shampoos and rinses soothe mild environmental itching — cool water, contact time per the label, and gentle drying. Hot-spot sprays with soothing ingredients calm localized scratch-zones before they rawen; witch-hazel-style astringents dry weeping spots carefully per label directions. Omega-3 fatty acids from fish oil support skin barrier health over weeks and are commonly recommended alongside other measures. Flea prevention, modern and consistent, is the highest-yield "itch product" in most households. What needs guidance: antihistamines are dosed differently in pets than people and work inconsistently — they belong to veterinary direction, and human anti-itch creams and hydrocortisone products are occasional-use-only under vet advice, never a plan.',
        tips: [
          'Oatmeal soaks and hot-spot sprays for mild, transient comfort.',
          'Omega-3s support the skin barrier over weeks.',
          'Antihistamines and hydrocortisone: veterinary guidance, not self-serve.',
        ],
      },
      {
        id: 'red-flags',
        title: '3. The red flags that skip the shelf',
        content:
          'Some presentations are the vet\'s, immediately: open sores and hot spots that rawen fast, hair loss spreading, skin turning black or thickened, odor from the skin, swelling of the face or eyelids (potential emergency), intense paw-licking to the point of bleeding, head-shaking with ear odor, itching that wakes the pet at night, and any itching in a pet that also seems unwell — eating less, lethargic, feverish. These map to infections, severe allergic reactions, mange mites, and systemic disease, all of which worsen with shelf products and time. The general rule that closes every version of this guide: products soothe, veterinarians diagnose, and anything persistent or intense is a appointment, not a purchase.',
        tips: [
          'Face swelling is an emergency; open sores are same-day appointments.',
          'Odor, hair loss, and night-waking itching belong to the vet.',
          'Unwell-plus-itchy is never a shelf problem.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Cause before comfort',
        items: [
          { highlight: 'Flea audit first', text: '— the most common cause hides in plain sight.' },
          { highlight: 'Patterns read', text: 'seasonal, year-round, or localized.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Honest relief',
        items: [
          { highlight: 'Oatmeal and sprays', text: 'for mild, transient soothing.' },
          { highlight: 'Omega-3 support', text: 'building skin health over weeks.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Red flags honored',
        items: [
          { highlight: 'Sores and swelling', text: 'mean appointments now.' },
          { highlight: 'Unwell and itchy', text: 'is a vet visit, not a purchase.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I use anti-itch cream made for humans on my dog?',
        answer:
          'Occasionally and only with veterinary guidance — many human formulations combine ingredients that are wrong for dogs, and licking delivers them internally. For hot spots and localized itching, pet-formulated sprays with vet-endorsed soothing ingredients are the shelf answer, and persistent spots are a diagnosis, not a cream.',
      },
      {
        question: 'Why is my dog suddenly itching with no fleas?',
        answer:
          'The no-flea list is long: environmental allergies flaring in season, food reactions, yeast or bacterial infection in the skin or ears, dry winter skin, and mange mites among them. Sudden intense itching deserves a veterinary look — the causes range from trivial to needing real treatment, and the exam sorts them faster than the shelf.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/hip-and-joint-care': {
    heroTitle: 'Hip & Joint Care for Pets',
    heroSubheadline:
      'Supports for seniors, large breeds, and athletic dogs — honest products, weight as the real lever, and the diagnosis that comes first.',
    metaDescription:
      'How to choose hip and joint products for dogs and cats: omega-3s and joint compounds, veterinary diets, weight management, ramps at home, and diagnosis before supplementing.',
    introSummary:
      'Joint care is where the wellness category meets the animals it serves most: the senior golden struggling into the car, the shepherd with hips her breed was honest about, the athletic dog whose career deserves support, and the cat who no longer leaps to the counter. The products are real — omega-3s from fish oil, glucosamine-chondroitin combinations, MSM, therapeutic diets — and they sit alongside the two strongest interventions in the whole category: weight management and home modifications like ramps and orthopedic beds. What comes before all of it is the diagnosis, because limping has causes that supplements do not touch. This guide orders the whole plan.',
    sections: [
      {
        id: 'diagnosis-first',
        title: '1. Diagnosis before the shelf',
        content:
          'Limping, stiffness, reluctance to jump, and slowing-down are symptoms, not a supplement indication. The causes span arthritis (helped by support plans), hip and elbow dysplasia, cruciate injuries needing surgery, luxating patellas, neurological disease, and even bone tumors — and the treatments diverge completely. A pet showing new or worsening mobility changes gets a veterinary exam, with imaging where indicated, before a supplement plan gets built. The exam also grades the arthritis where arthritis is the answer, which shapes everything: early cases manage with weight and home changes, advanced cases want multimodal plans that include real medicine alongside the shelf.',
        tips: [
          'New limping or reluctance is an exam, not an errand.',
          'Some causes — cruciate, patella, tumor — need surgery or worse, not supplements.',
          'Graded arthritis shapes the plan: early and advanced differ.',
        ],
      },
      {
        id: 'products',
        title: '2. The honest product shelf',
        content:
          'Omega-3 fatty acids from fish oil (EPA and DHA) carry the strongest support among joint nutrients and are commonly recommended at real doses for diagnosed arthritis. Glucosamine-chondroitin combinations help enough pets that veterinary trial runs are routine — effects build over four-to-eight weeks, so start-date and honest evaluation decide rebuys. MSM appears in combination products and green-lipped mussel in premium formulations; the evidence tier varies and your vet\'s read on your specific pet matters more than the shelf\'s confidence. Therapeutic joint diets concentrate several of these nutrients with proven formulation — a veterinary-guided option worth discussing for arthritis patients. Look for NASC-labeled products with full-disclosure dosing by weight, and skip human formulations entirely.',
        tips: [
          'Omega-3s from fish oil: the best-supported joint nutrient, at real doses.',
          'Four-to-eight week trials, start-dated and honestly evaluated.',
          'NASC-labeled pet products, weight-dosed; therapeutic diets vet-guided.',
        ],
      },
      {
        id: 'strongest-levers',
        title: '3. The strongest levers are not supplements',
        content:
          'Weight management is the single most effective intervention for arthritic joints — every extra pound multiplies load through hips and knees, and careful diet control outperforms any bottle for most patients. Home modifications come next: ramps for cars and furniture (the beds-and-furniture guide in this library covers choosing them), orthopedic bedding, non-slip runners on hard floors, raised bowls where bending is hard, and litter boxes with low entries for arthritic cats. Exercise stays in the plan — motion is lotion for joints — as regular low-impact movement: leashed walks, swimming, and controlled play rather than weekend-warrior ball sessions that flare joints. The multimodal plan — weight, home, movement, supplements, and medicine where prescribed — is how the good years continue.',
        tips: [
          'Weight control outranks every bottle for arthritic joints.',
          'Ramps, orthopedic beds, non-slip floors — home changes compound.',
          'Regular low-impact motion beats weekend-hero exercise for joint health.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Diagnosed, then supported',
        items: [
          { highlight: 'Exam first', text: '— limping has too many causes to guess.' },
          { highlight: 'Multimodal plans', text: 'built on what the exam found.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Honest products',
        items: [
          { highlight: 'Omega-3s first', text: 'among joint nutrients, at real doses.' },
          { highlight: 'Dated trials', text: 'evaluating honestly over two months.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Strongest levers used',
        items: [
          { highlight: 'Weight and home', text: 'changes outperform bottles.' },
          { highlight: 'Low-impact motion', text: 'as the daily joint medicine.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'When should I start my dog on joint supplements?',
        answer:
          'When the signs exist and the exam says arthritis: stiffness on rising, slowing on stairs, reluctance into the car. Large and giant breeds and athletic dogs sometimes start support plans earlier on veterinary advice as a preventive measure — but "early start" never replaces the exam when actual symptoms arrive, because limping deserves a diagnosis before a bottle.',
      },
      {
        question: 'Do joint supplements actually work for dogs?',
        answer:
          'Modestly and honestly for many pets: omega-3s from fish oil carry the best support, glucosamine-chondroitin helps enough patients that vets recommend real trials, and effects build over one to two months. They do not reverse arthritis — nothing on the shelf does. The pets who do best pair the supplements with weight control, home modifications, and movement; the bottle is one lever among several stronger ones.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/eye-care': {
    heroTitle: 'Pet Eye Care Buying Guide',
    heroSubheadline:
      'Gentle daily maintenance for healthy eyes — tear-stain wipes, saline, and the symptoms that belong to the veterinarian immediately.',
    metaDescription:
      'How to choose pet eye care products: tear-stain wipes for light coats, sterile saline, hair trimming, and the eye symptoms that mean an urgent vet visit.',
    introSummary:
      'Eye care for healthy pets is gentle maintenance: wiping away morning debris, managing the tear staining that light-coated breeds collect, and keeping facial hair out of the eyes. Eye medicine is veterinary territory entirely — eyes deteriorate fast, tiny problems become vision-threatening in days, and the shelf products that seem safe can actively worsen conditions. This guide covers the honest maintenance shelf and draws the line to veterinary care clearly, because with eyes, the line is where vision lives.',
    sections: [
      {
        id: 'maintenance',
        title: '1. The honest maintenance shelf',
        content:
          'Sterile saline solution rinses dust and debris from healthy eyes — a flush for the gritty post-beach or post-wind day, used sparingly and gently. Tear-stain wipes manage the reddish-brown staining that light-coated dogs and flat-faced cats collect — a cosmetic routine of daily-or-regular wiping that keeps staining from building. (Note that heavy tearing itself can have causes worth a vet\'s look once, before settling into cosmetic management.) Blunt-tip grooming scissors or a careful groomer keep facial hair out of direct eye contact for long-faced breeds — hair abrading the cornea is a real and silent irritation source. Beyond those three, the shelf ends: eyes are organs, not surfaces.',
        tips: [
          'Sterile saline for debris; gentle tear-stain wipes for cosmetics.',
          'Have heavy tearing looked at once before calling it cosmetic.',
          'Facial hair kept clear of the cornea for long-coated faces.',
        ],
      },
      {
        id: 'symptoms-vet',
        title: '2. Symptoms that belong to the vet, fast',
        content:
          'Eyes fail on their own schedule, and these symptoms mean same-day or emergency care: squinting or holding the eye shut (pain — often corneal), cloudiness or a blue haze, sudden redness or swelling around the eye, a visible defect or bulge, thick green or yellow discharge, one eye suddenly bulging (glaucoma can take vision in hours), pupils of different sizes, or any eye that looks different from its partner overnight. Flat-faced breeds — pugs, bostons, persians — are prone to corneal ulcers from exposure and injury, and they earn lowered thresholds for exams. The general rule: the eye has no spare, and "waiting a few days to see" has cost pets their vision more times than any shelf product ever saved it.',
        tips: [
          'Squinting, cloudiness, or difference-between-eyes: same-day vet.',
          'Sudden bulging or size-mismatched pupils: emergency, hours matter.',
          'Flat-faced breeds get lower thresholds for eye exams.',
        ],
      },
      {
        id: 'dangers',
        title: '3. The products that do harm',
        content:
          'Human eye drops do not belong in pet eyes — steroid-containing drops can actively worsen ulcers, and "get the red out" vasoconstrictors mask symptoms while causes advance. Human-contact-lens solutions are not ophthalmic saline for pets. Tear-stain "supplements" deserve their own caution: some oral tear-stain products historically contained antibiotics, and veterinary guidance has moved against routine use of them — ask your vet before any oral tear-stain product, and prefer topical wiping routines. Old or contaminated eye products — human or pet — grow organisms that eyes cannot afford; opened bottles get dated and retired on schedule, and anything touched to a diseased eye is discarded after the course, not saved for next time.',
        tips: [
          'Human drops — especially steroids — can worsen pet eye conditions.',
          'Oral tear-stain products: ask the vet first; topical wipes are the safer routine.',
          'Opened eye products get dated, scheduled, and never reused across episodes.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Gentle maintenance only',
        items: [
          { highlight: 'Saline and wipes', text: 'for healthy eyes\' daily care.' },
          { highlight: 'Hair kept clear', text: 'of the cornea it abrades.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Fast veterinary lines',
        items: [
          { highlight: 'Squint or cloud', text: 'means same-day appointments.' },
          { highlight: 'No spare organs', text: '— eyes have none.',
          },
        ],
      },
      {
        icon: 'heart',
        title: 'Nothing risky instilled',
        items: [
          { highlight: 'No human drops', text: '— steroids worsen ulcers.' },
          { highlight: 'Fresh products only', text: 'dated and retired on schedule.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I get rid of my dog\'s tear stains?',
        answer:
          'For light-coated breeds, a consistent topical routine does the daily work: gentle tear-stain wipes or a soft cloth with vet-approved cleaner, daily or near-daily, keeping the stained hair clean and dry. Have heavy tearing assessed once — blocked tear ducts and dental-root issues can drive it. Ask your veterinarian before any oral tear-stain product, as some have carried antibiotics; the topical routine is the safer default.',
      },
      {
        question: 'Can I use human eye drops on my dog?',
        answer:
          'No — and specifically not the common ones: steroid drops can worsen corneal ulcers dramatically, redness-removers mask symptoms, and even plain lubricants are formulated for humans. For debris in a healthy eye, sterile saline formulated for eyes is the gentle exception. For anything beyond that, the answer is a veterinary exam, because eyes change faster than shipping times.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/ear-care': {
    heroTitle: 'Pet Ear Care Buying Guide',
    heroSubheadline:
      'Cleaners, drying aids, and cotton for healthy ears — the weekly check habit, the swab rule, and the symptoms that mean infection, not maintenance.',
    metaDescription:
      'How to choose pet ear care products: vet-endorsed ear cleaners, cotton balls instead of swabs, drying after swims, weekly checks, and infection symptoms that need prescriptions.',
    introSummary:
      'Ear care is a maintenance category with a medical boundary: gentle cleaners and drying aids keep healthy ears healthy, especially for the floppy-eared and swimming populations, while actual infections — yeast, bacteria, mites — are prescription territory that cleaners cannot cure. The habits are simple: weekly checks, cleaning only when ears need it, cotton balls instead of swabs, and drying after water. The boundary is clear: odor, head-shaking, and pain are the veterinarian\'s, immediately. This guide covers both sides.',
    sections: [
      {
        id: 'cleaners',
        title: '1. The maintenance shelf',
        content:
          'A gentle, vet-endorsed ear cleaner — the pH-balanced liquid kind — is the core product: a small amount into the ear canal, gentle base massage, then letting the pet shake out the debris, followed by a cotton-ball wipe of the visible folds. Clean when the ear looks dirty or smells waxy, not on a rigid schedule, because over-cleaning strips the ear\'s natural balance and creates the irritation it prevents. Drying rinses or after-swim ear solutions suit the floppy-eared swimmers — dogs whose ears never dry are the yeast population. Cotton balls or soft gauze do the wiping; cotton swabs never enter the canal, because they pack wax deeper against the eardrum and turn maintenance into injury.',
        tips: [
          'Gentle cleaner, massage, shake-out, cotton-ball wipe of visible folds.',
          'Clean when dirty, not by calendar — over-cleaning irritates.',
          'Cotton balls only; swabs pack wax against the eardrum.',
        ],
      },
      {
        id: 'who-needs',
        title: '2. The populations this shelf serves',
        content:
          'Floppy-eared breeds — spaniels, hounds, labs — trap moisture and need the most ear attention. Swimmers and bathers of every breed want drying after water. Cats and allergies tie together: allergic cats develop inflamed ears and wax, and recurrent "dirty" ears often have allergy underneath — worth the veterinary conversation rather than the eternal cleaning cycle. Puppies and kittens with crumbly dark discharge and head-shaking may have ear mites, which are treatable but prescription-managed. Hair-plucked ear canals — the poodle-family tradition — are best left to groomers and vets with opinions on the practice. For every population the habit is the same: the weekly one-minute ear check, catching changes before they become infections.',
        tips: [
          'Floppy ears and swimmers: the drying-rinse population.',
          'Recurrent dirty ears often mean allergy underneath — ask the vet.',
          'Crumbly dark discharge in young pets suggests mites — prescription.',
        ],
      },
      {
        id: 'infection-line',
        title: '3. The infection line',
        content:
          'These signs are the veterinarian\'s, not the cleaner\'s: odor from the ear (the classic yeast signature), head-shaking and scratching that persists, redness and swelling, discharge that is yellow, green, or bloody, a head tilt or loss of balance (inner-ear territory — urgent), and pain at the touch or a pet guarding the ear. Pouring cleaner into a potentially ruptured eardrum can damage the middle ear — which is why painful ears get examined before anything gets instilled. Infections need cytology and prescriptions; untreated ones narrow the canal, chronicify, and cost far more than the early visit. The one-minute weekly check exists precisely to catch ears on the right side of this line.',
        tips: [
          'Odor and persistent head-shaking: the vet, not the cleaner.',
          'Head tilt or balance trouble is urgent — inner ear matters.',
          'Painful ears get examined before anything gets poured in.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Gentle routines',
        items: [
          { highlight: 'Clean when dirty', text: 'with vet-endorsed solution.' },
          { highlight: 'Cotton balls only', text: 'in the visible folds.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Weekly minute',
        items: [
          { highlight: 'The ear check habit', text: 'that catches infections early.' },
          { highlight: 'Drying after swims', text: 'for the floppy-eared team.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Infection line honored',
        items: [
          { highlight: 'Odor and pain', text: 'mean prescriptions, not cleaners.' },
          { highlight: 'Examined before', text: 'anything gets instilled.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How often should I clean my dog\'s ears?',
        answer:
          'When they need it — visible wax, mild odor, post-swim dampness — rather than on a schedule, since over-cleaning strips protective wax and irritates the canal. Floppy-eared swimmers might need attention weekly; upright-eared dry cats might rarely need any. The weekly habit that matters more than cleaning is the one-minute look-and-sniff check.',
      },
      {
        question: 'Can I use cotton swabs in my dog\'s ears?',
        answer:
          'Not in the canal — swabs push wax deeper against the eardrum and risk packing a plug or damaging the drum itself. Cotton balls and soft gauze clean the visible folds after the shake-out. Deeper debris in a hairy or messy canal is a groomer\'s or veterinarian\'s job with proper tools and visualization.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/dna-tests': {
    heroTitle: 'Pet DNA Tests Buying Guide',
    heroSubheadline:
      'Breed mix, traits, and genetic risk screening — what these tests honestly deliver, what they are not, and how to use results with your vet.',
    metaDescription:
      'How to choose pet DNA tests: breed mix identification, genetic health-marker screening, accuracy limits, sample quality, and sharing results with your veterinarian.',
    introSummary:
      'Pet DNA tests read a cheek swab against a reference database and report three things: a breed mix estimate, trait predictions, and genetic health markers — variants associated with breed-linked disease risks. The good ones screen hundreds of known variants and their results genuinely help: knowing a mixed breed carries variants for degenerative myelopathy or MDR1 drug sensitivity changes veterinary decisions. The honest framing: these are screening tools, not diagnoses — a risk variant is probability, not disease; breed mix is estimation, not registration papers; and the results land best in your veterinarian\'s hands, where they inform rather than replace exams. This guide covers choosing and using them.',
    sections: [
      {
        id: 'what-they-report',
        title: '1. What the results actually are',
        content:
          'Breed mix estimates compare your dog\'s DNA against reference panels — useful and fun, with accuracy that depends on the company\'s database size and reference quality, and mixed-breed estimates carrying honest error bars the deeper the mix. Trait predictions (coat, size potential) are the novelty layer. Genetic health screening is the serious value: leading tests screen for hundreds of known disease-associated variants — from MDR1 drug sensitivity, which changes medication doses, to degenerative myelopathy, progressive retinal atrophy, and breed-specific risks. Cat tests exist with smaller but real panels. The screening layer is why many veterinarians like these tests: known risks change monitoring and prescribing.',
        tips: [
          'Breed mix is an estimate with error bars — enjoy it as such.',
          'Health-marker screening is the durable value of the category.',
          'MDR1 and similar results directly change medication decisions.',
        ],
      },
      {
        id: 'choosing',
        title: '2. Choosing a test',
        content:
          'Compare tests on three axes: the number of genetic markers screened (leading tests advertise hundreds of health variants — more is genuinely better here), the database size behind breed calls (bigger references, better estimates), and the reporting quality (clear variant explanations with citations rather than scary probabilities without context). Check species-specificity — dog and cat panels are different products entirely. Sample quality decides your result: follow the swab instructions exactly, swab before meals (food DNA contaminates), and seal promptly; failed samples are the number-one support ticket. Vets, breeders, and breed clubs can tell you which panels matter for the breeds in your pet\'s likely mix.',
        tips: [
          'Count health markers first; database size second.',
          'Swab before food and follow the protocol exactly.',
          'Ask your vet which breed-linked panels matter for your pet.',
        ],
      },
      {
        id: 'using-results',
        title: '3. Using results well',
        content:
          'The mature posture toward results: information, not anxiety. A risk variant means the pet carries the gene — many carriers never develop disease, and even higher-risk genotypes vary in expression. Positive results for actionable variants (MDR1, for example) go to your veterinarian and get noted in the file; monitoring-relevant results (PRA carrier status, hip-related risk in large mixes) shape screening schedules and conversations. Negative results do not guarantee health — most disease is not genetic, and clear panels still earn normal exams. Avoid the failure modes: breeding decisions made on consumer panels alone (responsible breeding uses deeper, targeted testing), and doomspirals from probability language without veterinary translation. The test is a flashlight into the genome; the walking-around health of your pet still gets decided at the exam table.',
        tips: [
          'Carry-status is information, not diagnosis — many carriers stay healthy.',
          'Actionable positives go in the veterinary file and change real decisions.',
          'Clear panels still earn routine exams — most disease is not genetic.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Chosen on substance',
        items: [
          { highlight: 'Marker counts', text: 'and database size over marketing.' },
          { highlight: 'Clean samples', text: 'collected exactly per protocol.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Results in context',
        items: [
          { highlight: 'Risk is probability', text: '— not diagnosis, not doom.' },
          { highlight: 'Vet conversations', text: 'translate variants into plans.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Actionable, not anxious',
        items: [
          { highlight: 'MDR1-class results', text: 'noted in the medical file.' },
          { highlight: 'Monitoring shaped', text: 'where markers warrant it.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are pet DNA tests accurate?',
        answer:
          'The health-marker screening is a laboratory reading of specific variants — highly reliable when the sample is clean and the lab is reputable. Breed-mix estimates are honest approximations that improve with the company\'s reference database and get fuzzier in deep mixes. Treat the health panel as solid information and the breed pie chart as informed, enjoyable estimation.',
      },
      {
        question: 'Can a DNA test tell me if my dog will get sick?',
        answer:
          'It can tell you which disease-risk variants your dog carries — probability-relevant information, not destiny. Many carriers never develop their associated conditions, and most illness is not genetic at all. The value is preparation: knowing which risks exist shapes monitoring, medication choices, and conversations — while the routine exams still do the health-maintenance work.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/digestive-remedies': {
    heroTitle: 'Pet Digestive Remedies Buying Guide',
    heroSubheadline:
      'Probiotics, fiber support, and hairball help — soothing mild tummy trouble while the serious cases skip the shelf entirely.',
    metaDescription:
      'How to choose pet digestive remedies: dog-specific probiotics, pumpkin fiber, hairball gels for cats, transition feeding, and the symptoms that mean urgent veterinary care.',
    introSummary:
      'Digestive remedies serve the mild end of gut life: the diet transition that softens stools, the stress-diarrhea of a boarding week, the hairball-prone longhair, the post-antibiotic gut that needs rebuilding. The shelf is genuinely useful there — probiotics formulated for pets, plain pumpkin fiber, hairball lubricants. The boundary around the shelf is strict, because vomiting and diarrhea are also how serious disease announces itself: obstruction, pancreatitis, parasites, and organ disease all wear the same first costume as a bad day. This guide covers the useful products and the lines that send symptoms to the veterinarian.',
    sections: [
      {
        id: 'products',
        title: '1. The honest shelf',
        content:
          'Probiotics for pets carry dog- and cat-specific strains — the formulated-for-pets part matters, because gut populations are species-shaped — and they earn their place through diet transitions, antibiotic courses, and stress events. Plain canned pumpkin (not spiced pie filling) is the classic mild fiber aid: a spoonful firming loose stools and adding bulk, cheap and gentle. Hairball remedies — lubricant gels and pastes — help longhaired cats pass what brushing misses, alongside the brushing itself, which does the real work. bland-diet guidance and anything beyond mild, occasional symptoms belongs to the veterinarian rather than the shelf. As always: NASC-labeled products, species-correct formulations, and doses by weight.',
        tips: [
          'Pet-specific probiotic strains for transitions, antibiotics, and stress.',
          'Plain canned pumpkin — never the spiced pie filling.',
          'Hairball gels partner with brushing, not instead of it.',
        ],
      },
      {
        id: 'gut-life',
        title: '2. Feeding for gut stability',
        content:
          'Most mild digestive grumbling is a feeding story: diet changed too fast, too many treat families at once, garbage interventions, or a food that no longer suits. Transition foods gradually — the classic seven-to-ten-day mix from old to new — and change one thing at a time so reactions have single suspects. Treats count in the budget and in the gut: the roughly-ten-percent calorie guideline is also a digestive-stability guideline. Food-storage hygiene from that guide in this library applies: rancid fats and buggy kibble cause exactly the symptoms this shelf tries to soothe. And water access — clean, plentiful, appealing — quietly underwrites every gut function on the list.',
        tips: [
          'Seven-to-ten-day transitions, one dietary change at a time.',
          'Treat discipline is gut discipline — same budget, same rules.',
          'Fresh water and properly stored food prevent half this shelf\'s use cases.',
        ],
      },
      {
        id: 'urgent-lines',
        title: '3. The lines that skip the shelf',
        content:
          'Urgent veterinary care: vomiting that repeats through the day or contains blood; a distended, tight abdomen with unproductive retching (bloat in deep-chested dogs — a true emergency measured in hours); known or suspected foreign-body swallowing (the toy-chewer\'s risk); diarrhea with blood, black tarry stool, or lasting beyond a day or two; complete appetite loss beyond a day; lethargy plus gut symptoms together; and dehydration — dry gums, skin tenting, sunken eyes — in any pet, with kittens and puppies crossing every line faster than adults. Gut symptoms plus "just not right" is always the vet\'s. The mild shelf serves the mild day; the exam serves everything else.',
        tips: [
          'Repeat vomiting, blood, bloat signs, or suspected swallowings: urgent care.',
          'Kittens and puppies cross lines faster — lower every threshold.',
          'Gut symptoms plus lethargy or appetite loss: the vet, same day.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Mild-day shelf',
        items: [
          { highlight: 'Pet probiotics', text: 'for transitions and stress events.' },
          { highlight: 'Plain pumpkin', text: 'and hairball gels for the longhairs.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Stability by feeding',
        items: [
          { highlight: 'Slow transitions', text: 'and single-suspect changes.' },
          { highlight: 'Fresh water', text: 'underwriting the whole system.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Urgent lines honored',
        items: [
          { highlight: 'Blood, bloat, blockage', text: '— emergency care, hours matter.' },
          { highlight: 'Babies dehydrate', text: 'fast: lowest thresholds of all.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I give my dog probiotics for diarrhea?',
        answer:
          'Pet-formulated probiotics genuinely help the mild, transient cases — stress events, diet transitions, antibiotic courses — and they are safe to try alongside watchful monitoring. Diarrhea with blood, lasting more than a day or two, paired with lethargy or appetite loss, or in a young puppy means the veterinarian, not the shelf. Probiotics are the gentle tool for the gentle problem.',
      },
      {
        question: 'Does pumpkin really help dog digestion?',
        answer:
          'Plain canned pumpkin is a legitimate mild-fiber aid — a spoonful adds bulk that firms loose stool and helps mild irregularity in both directions. Use pure pumpkin, never spiced pie filling, and keep it a short-term aid: persistent symptoms have causes that fiber does not address.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  'wellness/dental-care': {
    heroTitle: 'Pet Dental Care Buying Guide',
    heroSubheadline:
      'Brushing as the standard, VOHC-accepted chews as the assist — building a dental routine that survives real life and the vet visits that finish the job.',
    metaDescription:
      'How to choose pet dental care: pet toothpaste and brushes, VOHC-accepted chews, water additives, the too-hard-chew rule, and professional cleaning with anesthesia.',
    introSummary:
      'Dental disease is the quiet majority-health problem of dogs and cats — most pets show periodontal disease by midlife, and it advances through bad breath, painful roots, and lost teeth while affecting overall health. The honest hierarchy of home care: daily brushing with pet toothpaste is the standard everything else is measured against; VOHC-accepted chews and products are real assists; and professional cleaning under anesthesia is the only thing that addresses what has already formed below the gumline. This guide builds the routine in that order, with the safety notes the shelf deserves.',
    sections: [
      {
        id: 'brushing',
        title: '1. Brushing: the standard',
        content:
          'Daily tooth brushing with pet-formulated toothpaste is the single most effective home dental care — the mechanical scrubbing that removes plaque before it mineralizes. Pet toothpaste is enzymatic and safe to swallow, in flavors pets accept (poultry and fish, no mint marketing); human toothpaste is never used — fluoride and xylitol concerns make it a genuine hazard, and pets cannot rinse and spit. Tools: finger brushes suit starting and small mouths; long-handled pet brushes reach back teeth better in cooperative dogs. The technique is gentle circles at the gumline, outside surfaces first, and the gradual introduction — toothpaste licked from a finger, then a brush touched briefly, then seconds of brushing built up over weeks — that turns it into routine rather than wrestling.',
        tips: [
          'Pet toothpaste only — enzymatic and swallow-safe; human paste is a hazard.',
          'Daily is the standard; consistency beats intensity and duration.',
          'Seconds-long introductions built over weeks create the habit that lasts.',
        ],
      },
      {
        id: 'assists',
        title: '2. The assist products',
        content:
          'VOHC (Veterinary Oral Health Council) acceptance is the marker that matters on this shelf: products carrying the seal have demonstrated plaque or tartar effect in controlled trials, and the difference between accepted and unaccepted chews is the difference between claim and evidence. Accepted dental chews deliver real mechanical benefit with calories counted in the daily budget — the treat guide\'s roughly-ten-percent rule applies. Water additives and oral rinses carry modest evidence — VOHC-accepted versions exist and are the ones worth buying. Dental toys work the same way chews do: look for texture and give rather than hardness. Nothing on this shelf replaces brushing; everything on it can complement brushing honestly.',
        tips: [
          'VOHC acceptance — the dental shelf\'s one meaningful certification.',
          'Chew calories count in the daily budget like any treat.',
          'Additives and rinses: accepted versions or nothing.',
        ],
      },
      {
        id: 'safety-professional',
        title: '3. Safety notes and the professional finish',
        content:
          'The too-hard rule from the chew-toy guide applies double here: bones, antlers, and rock-hard nylon-style chews crack teeth — the veterinary dental guidance says a chew should dent under a thumbnail, and fractured carnassial teeth are a common and expensive outcome of "natural" hard chews. On the professional side: bad breath that persists beyond home care, red or bleeding gums, difficulty eating, and pawing at the mouth are exam signals. Professional cleaning happens under anesthesia — it is the only way to clean below the gumline and radiograph roots — and "anesthesia-free" cosmetic scaling leaves the disease exactly where it lives, under the gumline, while giving the appearance of care. The American Veterinary Dental College\'s position is blunt on this; so is this guide.',
        tips: [
          'Thumbnail rule for chews — hard enough to crack teeth is hard enough to regret.',
          'Persistent odor, red gums, or eating changes: the exam list.',
          'Real cleaning is under anesthesia — below the gumline is where disease lives.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Brushing as the base',
        items: [
          { highlight: 'Daily, enzymatic', text: 'pet paste, gentle gumline circles.' },
          { highlight: 'Gradual introduction', text: 'that builds a lasting habit.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Evidence-backed assists',
        items: [
          { highlight: 'VOHC-accepted', text: 'chews and products only.' },
          { highlight: 'Calories counted', text: 'in the daily budget.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Professional finish',
        items: [
          { highlight: 'Anesthetized cleanings', text: 'that reach below the gumline.' },
          { highlight: 'Hard-chew rule', text: 'protecting the teeth you have.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do dental chews actually work?',
        answer:
          'The VOHC-accepted ones measurably reduce plaque and tartar — the acceptance seal exists precisely because unaccepted products claim the same without evidence. Chews are genuine assists to brushing, not replacements: the chewing action scrubs some surfaces and misses others. Buy the seal, count the calories, and brush what the chew misses.',
      },
      {
        question: 'Why does professional cleaning require anesthesia?',
        answer:
          'Because the disease lives below the gumline: cleaning under the gums, probing pockets, and radiographing roots requires an immobilized, pain-controlled patient. Anesthesia-free scaling removes visible tartar above the gumline — cosmetics — while periodontal disease advances underneath, and it can mask worsening. The American Veterinary Dental College recommends against it; modern anesthesia protocols are far safer than untreated dental disease.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },

  // =========================================================================
  // GROOMING AT HOME (root)
  // =========================================================================
  'grooming-at-home': {
    heroTitle: 'Grooming at Home: Where to Start',
    heroSubheadline:
      'Setting up a home grooming routine — the starter tools, the order of operations, and knowing which jobs belong to the salon.',
    metaDescription:
      'How to start grooming your dog or cat at home: the starter toolkit, brushing and bathing order of operations, handling practice, and when to book the professionals.',
    introSummary:
      'Home grooming keeps coats healthy between salon visits and keeps vet handling easy — and it succeeds when it is built deliberately: a few honest tools, a calm order of operations, and a realistic line between home care and professional work. This guide covers the starter kit for your pet\'s coat type, the sequence that grooming itself follows — brush, then bathe, then detail — and the handling practice that makes every session, ours or yours, boring for the pet.',
    sections: [
      {
        id: 'starter-kit',
        title: '1. The starter kit, by coat',
        content:
          'Short coats start with a grooming glove and shampoo — five minutes a week is the whole commitment. Double coats add an undercoat rake and a slicker for the tangles that rake finds. Curly and wool coats live on the slicker-and-comb pairing (line brushing plus comb-verification, covered in the brush guide in this library). Long silky coats want a pin brush and the patience of daily minutes. Every kit shares the finish items: blunt-tip scissors for the hygiene trims, styptic powder for the nail occasions, and pet-formulated shampoo — never human product, per the shampoo guide\'s pH rule. The grooming-essentials category in this library itemizes each tool family in depth.',
        tips: [
          'Match the kit to the coat — the glove-to-rake-to-slicker ladder.',
          'Blunt-tip scissors and styptic powder before any trimming or nails.',
          'Pet shampoo only; the pH difference is dermatology, not marketing.',
        ],
      },
      {
        id: 'order-of-operations',
        title: '2. The order of operations',
        content:
          'Grooming has a sequence and it exists for reasons: brush fully first, because water tightens small tangles into solid mats — bathing a matted coat is how shave-downs happen; bathe second, lukewarm and fully rinsed (residue is the classic post-bath itch); dry low and patient; detail last — face, feet, sanitary trims, and nails on a calm, dry, brushed-out pet. Nails suit their own short sessions rather than the end of a long one — the clippers-versus-grinder guide covers the tools and the noise-desensitization protocol that decides whether your pet tolerates them. Frequency follows the coat and the lifestyle, from the shampoo guide\'s four-to-eight-week bathing baseline up through daily brushing for the mat-prone.',
        tips: [
          'Brush, bathe, dry, detail — the order prevents the mats and the misery.',
          'Nails as their own short sessions, never the tired end of a long one.',
          'Full rinsing — post-bath itching is usually residue, not allergy.',
        ],
      },
      {
        id: 'handling-and-line',
        title: '3. Handling practice and the home line',
        content:
          'The grooming skill that outearns every tool is handling: paws held, ears touched, mouth handled, in minutes-long daily doses from day one — pets who find handling boring are pets who sail through grooms and vet visits alike. Sessions run short and treat-framed, ended before the pet ends them, because forced sessions teach tool-fear that takes months to unwind. And the home line stays honest: home care covers brushing, bathing, hygiene trims, and nails; the salon earns the mat removals, the breed-pattern cuts, the coat resets, and the nervous-pet handling our fear-free protocols exist for. The two systems work best feeding each other — home maintenance between visits, professional depth on schedule.',
        tips: [
          'Daily handling minutes — paws, ears, mouth — from the first week home.',
          'Short treat-framed sessions ended before the pet ends them.',
          'Home for maintenance; salon for mats, patterns, and the hard days.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Kit matched to coat',
        items: [
          { highlight: 'Glove to slicker', text: 'ladder by coat type.' },
          { highlight: 'Finish items', text: '— blunt scissors, styptic, pet shampoo.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Sequence respected',
        items: [
          { highlight: 'Brush before bath', text: 'every time, fully.' },
          { highlight: 'Nails separately', text: 'and briefly, desensitized first.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Handling as the skill',
        items: [
          { highlight: 'Daily minutes', text: 'of paws and ears and calm.' },
          { highlight: 'Salon partnership', text: 'for the jobs that need depth.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I groom my dog myself instead of using a groomer?',
        answer:
          'Maintenance grooming — brushing, bathing, hygiene trims, nails — is genuinely home work with the right tools and practice. Full grooms (breed patterns, mat removals, coat resets) stay salon work: the skill, the equipment, and the scared-or-senior handling are what professionals carry. Most coats do best with home maintenance between scheduled salon visits.',
      },
      {
        question: 'What do I need to groom my dog at home?',
        answer:
          'The coat-matched brush pair (see the brush guide), pet-formulated shampoo, towels and a low-heat dryer, blunt-tip scissors, styptic powder, and nail tools — plus the handling practice that makes them usable. The grooming-essentials category in this library itemizes each tool family, and our counter team matches kits to coats daily.',
      },
    ],
    heroImageUrl: GROOMING_HERO,
    heroImageAlt: GROOMING_HERO_ALT,
    author: GROOMER_AUTHOR,
  },
  // =========================================================================
  // FEEDING & WATERING — food storage (the one child this file fixes)
  // =========================================================================
  'feeding-and-watering/food-storage': {
    heroTitle: 'Pet Food Storage Buying Guide',
    heroSubheadline:
      'Airtight, pest-proof, and batch-traceable — storing kibble and treats so they stay fresh, safe from rodents and moths, and traceable if a recall lands.',
    metaDescription:
      'How to choose pet food storage: airtight containers, BPA-free materials, pest-proof metal versus plastic, sizing to purchase volume, scoop hygiene, and keeping bag codes for recalls.',
    introSummary:
      'Food storage is the quiet infrastructure of pet feeding: kibble and treats oxidize, absorb moisture, and attract precisely the pests that specialize in grain and protein — pantry moths, ants, and rodents that chew through plastic. Good storage keeps fats from going rancid, keeps bugs out, keeps portions honest, and — the detail that pays for itself during recalls — keeps the original bag\'s lot codes traceable. This guide covers the container choices, the sizing math, and the hygiene habits that make stored food stay as good as the day you opened it.',
    sections: [
      {
        id: 'containers',
        title: '1. Containers: seal, material, and pests',
        content:
          'Airtight is the baseline feature: gasket-sealed lids slow oxidation and moisture, and stale or rancid kibble loses both nutrition and the appetite it came with. On material: quality food-grade plastic (BPA-free) is light and fine for most households; metal cans defeat the chewers — rodents literally eat through plastic bins, so homes with mouse pressure want metal. Bug-screening matters for dry food of every kind: pantry moth larvae arrive inside bags and hatch into populations — a tight seal contains even that scenario, and a bay leaf or two in the bin is the traditional harmless deterrent. Whatever the container: it fits where you plan to keep it, and it opens one-handed under a feeding schedule.',
        tips: [
          'Gasket-sealed lids — airtight is the whole point of the purchase.',
          'Metal for mouse pressure; quality BPA-free plastic otherwise.',
          'Tight seals contain moth hatches; the traditional bay leaf does no harm.',
        ],
      },
      {
        id: 'sizing-hygiene',
        title: '2. Sizing and the scoop',
        content:
          'Size the container to your buying pattern: it should hold one full bag with minimal sloshing headspace, because half-empty bins are just air doing its oxidizing work — and giant bins for small-bag households store stale air, not fresh food. Buy the bag size your pet finishes inside the food\'s fresh window, and let the container match. The scoop deserves its own attention: a dedicated cup or scoop that lives in the bin, washed periodically, calibrated honestly — feeding by "about a bowlful" is how pets gain weight invisibly, and a marked scoop is portion control that costs nothing. Between bags, wash and fully dry the container — residual fats and crumbs at the bottom turn rancid and seed the next bag with off-flavors.',
        tips: [
          'Container matches bag size; minimal headspace, minimal air.',
          'A dedicated, marked scoop is honest portion control for free.',
          'Wash and dry between bags — old fats poison new food\'s flavor.',
        ],
      },
      {
        id: 'recalls-freshness',
        title: '3. The recall habit and freshness checks',
        content:
          'The detail that redeems the whole category during a recall: keep the original bag — or photograph the lot code and best-by panel — until the food is finished, because the code on the bag is the only way to know whether your pet\'s food is in the affected batch. (Decanting into an unlabeled bin and discarding the bag is how owners discover they cannot answer the recall notice.) Store food in a cool, dry spot away from cleaning chemicals and hot appliances, check best-by dates at purchase, and give every new bag a sniff — kibble that smells sharp, paint-like, or flatly off is rancid, and pets refuse it for the reason. Canned food: dented, bulging, or rusted cans are discarded, not discounted.',
        tips: [
          'Keep the bag or photograph the lot code until the food is finished.',
          'Cool, dry, chemical-free storage; sniff every new bag.',
          'Bulging or deeply dented cans go in the trash, not the bowl.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Sealed and pest-proof',
        items: [
          { highlight: 'Gasket lids', text: 'against air, moisture, and moths.' },
          { highlight: 'Metal under pressure', text: 'from the chewing population.' },
        ],
      },
      {
        icon: 'check',
        title: 'Fresh by design',
        items: [
          { highlight: 'Right-sized bins', text: 'storing food, not air.' },
          { highlight: 'Washed between bags', text: 'so old fats stay behind.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Recall-ready',
        items: [
          { highlight: 'Lot codes kept', text: 'on the bag or in a photo.' },
          { highlight: 'Sniff-dated bags', text: 'rejected before the bowl.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I keep kibble in the original bag or decant it?',
        answer:
          'Both, ideally: the bag inside a sealed container gives you the barrier plus the lot codes, and decanting without the bag loses the recall traceability that matters when a notice lands. If you prefer a clean bin, cut out and keep the panel with the code and dates — that panel is the entire recall system for your household.',
      },
      {
        question: 'How long does dry food stay fresh after opening?',
        answer:
          'Check the bag\'s own guidance — generally, use opened kibble within about four to six weeks, storing it sealed, cool, and dry. Fats oxidize from the moment of opening, so buy bag sizes your pet finishes comfortably inside that window; a giant bag for a small eater is a slow walk to rancid.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
  },
};

export interface BuyingGuideProfile extends ProductGuideProfile {
  /** The three "Why All About Pawz" pillars for the single-segment guide pages. */
  whyFeatures: WhyFeatureItem[];
}

/**
 * Single-segment Buying-Guides pillar pages (GUIDES_DIRECTORY, archetype
 * buying_guide). These previously fell through to the grooming-salon
 * fallback; each entry here replaces it with topic-true content.
 */
export const BUYING_GUIDE_PROFILES: Record<string, BuyingGuideProfile> = {
  'harness-fitting-guide': {
    heroTitle: 'Harness Fitting: No-Pull, Step-In & Vest Styles',
    heroSubheadline:
      'The three harness families, the two measurements that size them, and the fit checks that keep shoulders free and pulls under control.',
    metaDescription:
      'Dog harness fitting guide: no-pull front-clip versus step-in versus vest styles, girth measurement, the two-finger rule, chafe checks, and escape-proofing.',
    introSummary:
      'A harness is the humane connection point between dog and leash — it moves pressure to the chest and shoulders instead of the throat. But the harness only does that job when two things are true: the style suits the dog\'s walking behavior, and the fit is measured rather than guessed. This guide covers the three main harness families — front-clip no-pull, step-in, and vest — with a comparison table, the measuring protocol, and the fit checks that catch chafing and escape artistry before they become problems.',
    sections: [
      {
        id: 'harness-families',
        title: '1. The three harness families',
        content:
          'Front-clip harnesses attach the leash at the chest, so pulling turns the dog gently sideways instead of letting her lean into opposition — the humane training standard for dogs who pull. Back-clip harnesses attach at the shoulders and suit dogs who already walk politely, plus small dogs whose leashes would flip over their heads. Step-in harnesses dress like pants — paws in, pull up, clip — ideal for wigglers who treat overhead gear as a game. Vest-style harnesses trade broad soft panels for minimal straps: comfortable for small breeds and seniors, warmer for thick coats. Dual-clip harnesses carry both front and back rings, which many trainers use for the training-walk/free-walk distinction.',
        tips: [
          'Front clip for pull-in-training; back clip for polite walkers.',
          'Step-ins suit dogs who dodge the overhead dress.',
          'Vests comfort small and senior frames but run warmer.',
        ],
      },
      {
        id: 'comparison-table',
        title: '2. Style comparison',
        content:
          'The families trade off in four practical dimensions: how well they reduce pulling, how quickly they go on, which bodies they suit best, and what to watch for in fit.',
        tableData: {
          headers: ['Style', 'Clip point', 'Pull reduction', 'Best for', 'Watch for'],
          rows: [
            ['Front-clip no-pull', 'Chest ring', 'Strong (redirects)', 'Pullers in training', 'Chest strap riding into armpits'],
            ['Back-clip', 'Shoulder ring', 'None (comfort fit)', 'Trained walkers, small dogs', 'Leash flipping over the head'],
            ['Step-in', 'Back, after dress', 'Mild', 'Wigglers, flat faces', 'Twisting sideways on lively dogs'],
            ['Vest', 'Back, broad panel', 'Mild', 'Small breeds, seniors', 'Heat in thick coats; sizing precision'],
            ['Dual-clip', 'Chest + shoulder', 'Strong (front used)', 'Training plus free walking', 'Ring hardware weight on toys'],
          ],
        },
      },
      {
        id: 'measuring',
        title: '3. Measuring and the two-finger rule',
        content:
          'Two measurements size almost every harness: the girth — the widest ribcage circumference just behind the front legs — and sometimes the neck girth for vest styles. Measure with a soft tape snug to the body, and use the maker\'s own size chart, because size names are not standardized across brands. On the body, the two-finger rule governs every strap: two fingers slide under comfortably, no more. The front strap must sit on the chest, clear of the armpits — the number-one chafe point on badly fitted harnesses — and the belly straps should not press the soft abdomen. Part the hair behind the elbows after the first several walks: rubbed or thinning hair means adjust before it becomes a sore.',
        tips: [
          'Girth behind the front legs sizes the harness; the maker\'s chart interprets it.',
          'Two fingers under every strap; front strap clear of armpits.',
          'Hair-rub checks behind elbows after the first week of walking.',
        ],
      },
      {
        id: 'fit-problems',
        title: '4. Chafe, escape, and the off-indoors habit',
        content:
          'The classic fit failures have signatures: a harness that rotates sideways is too loose; raw armpits are too low or tight; a dog who backs out of a "properly fitted" harness is a houdini candidate for a double-clip escape-resistant style. Sighthound-shaped dogs — deep chest, narrow waist — need sighthound-cut charts, because standard harnesses misfit them badly in both directions. And the daily habit: harnesses come off indoors for most dogs, because constant wear rubs hair, traps moisture, and irritates skin, especially in dense coats. A flat collar carries the ID while the harness hangs by the door.',
        tips: [
          'Rotation means too loose; raw armpits mean too low or tight.',
          'Houdinis get double-clip escape-resistant harnesses.',
          'Off indoors — constant wear irritates; the collar holds the ID.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Style by behavior',
        items: [
          { highlight: 'Front clip', text: 'for pull-in-training dogs.' },
          { highlight: 'Step-in and vest', text: 'for wigglers and small frames.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Fitted, not guessed',
        items: [
          { highlight: 'Girth measured', text: 'against the maker\'s own chart.' },
          { highlight: 'Two-finger rule', text: 'with armpits kept clear.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Chafe-free walking',
        items: [
          { highlight: 'Elbow-hair checks', text: 'after the first week.' },
          { highlight: 'Off indoors', text: 'to protect coat and skin.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do no-pull harnesses really stop pulling?',
        answer:
          'They genuinely reduce it for most dogs — the front clip turns forward momentum into a sideways redirect, removing the oppositional lean that collars and back-clip harnesses allow. Harnesses assist training rather than replace it: paired with loose-leash reinforcement, the pulling fades; harness alone, the dog simply walks redirected.',
      },
      {
        question: 'How do I stop my dog from backing out of her harness?',
        answer:
          'First re-check the fit — a harness that slides over the head when you pull the shoulders is too loose even if it looks fine standing. For true houdini breeds, escape-resistant double-clip harnesses add a second closure behind the ribs that shrugs cannot defeat. Sighthound-shaped dogs need harnesses cut for their proportions in the first place.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Fitted by measurement, not by guess', description: 'We stock harnesses in the girth ranges Memphis dogs actually measure, and our team walks you through the two-finger fit and armpit check before you leave with it.' },
      { icon: 'tools', title: 'Every walking style covered', description: 'Front-clip no-pull, step-in, vest, and dual-clip harnesses in sizes from teacup to giant breed — one shopping stop for however your dog walks.' },
      { icon: 'services', title: 'Bring the dog in', description: 'Fittings happen with the dog standing right here — wigglers, squirmers, and skeptics included, with treats on the counter.' },
    ],
  },

  'collar-buying-guide': {
    heroTitle: 'Collar Buying: Breakaway, Martingale & Flat',
    heroSubheadline:
      'The three collar styles, the safety feature cats cannot skip, and the fit rules that keep collars comfortable and pets identifiable.',
    metaDescription:
      'Collar buying guide: flat versus martingale versus breakaway collars, materials, the two-finger fit rule, cat breakaway requirements, and ID tag pairing.',
    introSummary:
      'The collar is the ID platform and the light-duty walking attachment — the piece of gear every pet wears every day. Choosing one means picking the style that matches the neck: flat collars for everyday dogs, martingales for narrow-headed breeds and back-out artists, breakaway collars for cats, always, and rolled or wide styles for special coats. The fit rules are simple and non-negotiable, and the tag the collar carries matters more than anything the collar itself is made of. This guide walks all of it, with a comparison table for the three main styles.',
    sections: [
      {
        id: 'three-styles',
        title: '1. The three styles and their jobs',
        content:
          'Flat collars are the everyday standard: a band, a buckle, a D-ring — right for dogs who walk politely and need to carry ID. Martingales are limited-slip collars that tighten to a safe maximum under tension, closing the escape window for greyhounds, whippets, and narrow-headed dogs who can back out of flat collars — the humane standard in many rescue settings. Breakaway collars are the cat requirement: the buckle releases under real snag-load, trading a lost collar for a cat who does not hang on a fence branch. Choke chains and prong collars are aversive-era tools with real injury potential — modern training has better options, so those conversations belong with certified trainers, not shelf defaults.',
        tips: [
          'Flat for everyday dogs; martingale for narrow heads and back-out artists.',
          'Breakaway is the cat standard — non-negotiable, always.',
          'Choke and prong chains: certified-trainer conversations only.',
        ],
      },
      {
        id: 'comparison-table',
        title: '2. Style comparison',
        content:
          'The practical differences between the styles come down to escape security, safety under snag-load, and who each style serves.',
        tableData: {
          headers: ['Style', 'Escape security', 'Snag safety', 'Best for', 'Notes'],
          rows: [
            ['Flat', 'Low (back-out possible)', 'Moderate', 'Polite everyday dogs', 'The ID-carrying default'],
            ['Martingale', 'High (limited slip)', 'Lower — supervise', 'Sighthounds, houdinis', 'Never for tie-out; leash-only'],
            ['Breakaway', 'N/A (releases)', 'Highest', 'Cats, always', 'Test the buckle on arrival'],
            ['Rolled', 'Moderate', 'Moderate', 'Long coats, less matting', 'Part hair instead of pressing it'],
          ],
        },
      },
      {
        id: 'materials-fit',
        title: '3. Materials, width, and the two-finger fit',
        content:
          'Nylon is the everyday material — strong, washable, inexpensive. Leather breaks in beautifully and lasts for years with care; biothane-coated webbing delivers leather looks with zero water absorption, the choice for swimming and swamp-weather dogs. Width follows the dog: wide bands spread pressure across big necks; narrow bands fit toys and cats. Metal hardware at the buckle and D-ring for anything bigger than a kitten. The fit: two fingers slide under the band and no more — loose enough to breathe, tight enough not to slide over the head. Puppies and kittens outgrow collars silently, so check weekly. Wash collars when they smell; they carry what necks carry.',
        tips: [
          'Nylon for value, leather for years, biothane for water lives.',
          'Width by weight; metal hardware at the load points.',
          'Two fingers under, weekly checks on the growing.',
        ],
      },
      {
        id: 'id-pairing',
        title: '4. The tag outranks the collar',
        content:
          'Whatever the collar is made of, its first job is bringing the pet home: a legible ID tag with a working phone number rides on every collared pet, alongside a registered microchip that catches the collar-off cases. Position the tag where it hangs freely without tangling other attachments, check the engraving yearly for wear, and update the chip registry after every move or number change. Cats who go outdoors should ideally carry nothing but the breakaway collar and a light tag — decorations fight the release mechanism. The tag-plus-chip pairing is the cheapest insurance in pet care; the collar is just the vehicle.',
        tips: [
          'Legible tag, working number, yearly engraving check.',
          'Microchip registry updated after every move.',
          'Outdoor cats: breakaway collar plus light tag, nothing more.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Style by neck',
        items: [
          { highlight: 'Flat, martingale, breakaway', text: 'for dogs, houdinis, and cats.' },
          { highlight: 'Materials matched', text: 'to water lives and coats.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safe under load',
        items: [
          { highlight: 'Breakaway tested', text: 'on every cat collar, on arrival.' },
          { highlight: 'Martingales leashed', text: '— never tied out.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Home-bound by default',
        items: [
          { highlight: 'Tag and chip', text: 'riding on every collar.' },
          { highlight: 'Weekly growth checks', text: 'on the young ones.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Which collar is safest for a cat?',
        answer:
          'A breakaway collar, always — one whose buckle releases under snag-load, tested by a firm tug on arrival. The collar that cannot release is the collar that strangles on fences, branches, and vents. Add the lightest possible ID tag, keep the chip registered, and accept that an outdoor cat may lose a collar now and then — that is the system working.',
      },
      {
        question: 'Are martingale collars cruel?',
        answer:
          'Properly limited martingales are humane — they tighten only to a safe maximum that closes the escape window without choking, which is why rescues use them for greyhound-shaped dogs. The cruelty line is unlimited slip (choke chains) and prongs, which work by pain. A martingale stays leashed-only — never tie a dog out on one — and fits with the same two-finger rule.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'The styles vets and rescues recommend', description: 'Flat, martingale, and breakaway collars — the styles shelters and veterinary teams actually put on animals, in the widths and weights Memphis pets measure.' },
      { icon: 'tools', title: 'Hardware that holds', description: 'Metal buckles and D-rings at every load point, reflective options for dusk walkers, and tags engraved while you wait.' },
      { icon: 'services', title: 'Fitted here, worn home', description: 'Bring the pet — we check the two-finger fit, test breakaway releases, and send every collar out carrying real identification.' },
    ],
  },

  'bed-buying-by-sleep-style': {
    heroTitle: 'Orthopedic Dog Beds by Sleep Style',
    heroSubheadline:
      'Curlers, sprawlers, side-sleepers, and burrowers each want a different bed — matching sleep style to bed style, with honest fill guidance.',
    metaDescription:
      'Dog bed buying guide by sleep style: bolster and donut beds for curlers, mats for sprawlers, orthopedic foam for side-sleepers and seniors, and cave beds for burrowers.',
    introSummary:
      'The best dog bed is the one built for how your dog actually sleeps — and dogs tell you, nightly, if you watch: the curled tight donut on the sofa corner, the full-body sprawl across the kitchen floor, the deep side-sleep with legs running, the head-under-blanket burrow. Sleep style predicts bed style better than breed or size charts do. This guide maps each sleep style to the bed family that serves it, with the fill and cover decisions that make the bed last — and the senior-dog upgrade that deserves its own conversation.',
    sections: [
      {
        id: 'sleep-styles',
        title: '1. Watch three nights, buy the fourth',
        content:
          'Curlers sleep tight and round — paws tucked, nose to tail — conserving heat and feeling secure; they want raised edges to lean against, which makes bolster and donut beds their family. Sprawlers rotate positions all night and use every square inch — they need flat, oversized surfaces with no walls to fight: mats, big pillow beds, and cots. Side-sleepers lie deeply with legs extended, often twitching through dreams — they spend real hours compressing whatever is underneath, which makes solid and memory foams the fill that matters. Burrowers dig and tunnel before settling, vanishing under blankets — cave and hooded beds are built for them. Mixed sleepers exist too, and they vote for beds with a low rear bolster they can sprawl against or ignore.',
        tips: [
          'Curlers: bolster and donut beds with edges to lean on.',
          'Sprawlers: oversized flat surfaces, cots, and mats — no walls.',
          'Burrowers: cave beds; side-sleepers: supportive solid foam.',
        ],
      },
      {
        id: 'style-table',
        title: '2. Sleep style to bed style',
        content:
          'The mapping, with the fill that typically serves each best:',
        tableData: {
          headers: ['Sleep style', 'Bed family', 'Fill that serves it', 'Notes'],
          rows: [
            ['Curler (tight donut)', 'Bolster / donut', 'Polyfiber plush', 'Raised rim = security; check interior size'],
            ['Sprawler (full rotation)', 'Flat mat / cot / oversized pillow', 'Varies; airflow for hot sprawlers', 'Size generously — bigger than you think'],
            ['Side-sleeper (deep, dreaming)', 'Solid foam / memory foam', 'Solid furniture-grade foam', 'The orthopedic conversation'],
            ['Burrower (tunnels under)', 'Cave / hooded bed', 'Plush with structured roof', 'Washability matters most here'],
            ['Senior or arthritic', 'Orthopedic, low entry', 'Memory foam', 'Waterproof liner + easy ingress'],
          ],
        },
      },
      {
        id: 'sizing-fill',
        title: '3. Sizing and the fill honesty',
        content:
          'Measure nose to tail-base with the dog stretched fully out, then add margin — the expensive bed mistake is the too-small one that gets abandoned for the floor. For bolstered styles, check the interior sleeping surface inside the rim, not the exterior footprint. On fill: polyfiber plush is soft, cheap, and suits curlers and light pets, but mats down under heavy dogs and needs weekly fluffing. Solid furniture-grade foam holds its shape under large bodies; memory foam conforms and is the standard recommendation for seniors and joint patients — the palm-press test in the aisle tells you which is which (fiber bottoms out, foam pushes back). Growing puppies get sized in stages, not bought once at adult size and left to rattle in.',
        tips: [
          'Nose-to-tail plus margin; interior dims for bolstered styles.',
          'Palm-press the fill: fiber bottoms out, quality foam pushes back.',
          'Puppies sized in stages — the adult bed is a later purchase.',
        ],
      },
      {
        id: 'covers-seniors',
        title: '4. Covers, and the senior upgrade',
        content:
          'A bed earns its years through its cover cycle: zip-off covers that survive hot washing, weekly, manage the hair and dander load honestly, and waterproof liners protect the foam from accidents — near-mandatory for seniors, puppies, and droolers, though liners sleep warmer. And the senior upgrade deserves its own paragraph: when dogs slow down — stiff rising, reluctant jumping, shorter comfortable stretches — an orthopedic memory-foam bed with a low entry height genuinely helps. Pair it with the stairs for furniture in this library\'s beds-and-furniture guide, and raise the conversation with your veterinarian alongside, because comfort gear works best inside a joint-care plan.',
        tips: [
          'Zip-off hot-wash covers are the durability decision.',
          'Waterproof liners for seniors and puppies; breathable ones sleep cooler.',
          'Stiff-rising seniors earn the memory-foam upgrade conversation.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Sleep style first',
        items: [
          { highlight: 'Three nights watched', text: 'predicts the bed better than any chart.' },
          { highlight: 'Style mapped', text: 'to bolster, mat, foam, or cave.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Honest fill',
        items: [
          { highlight: 'Foam for heavies', text: 'and side-sleepers; plush for curlers.' },
          { highlight: 'Palm-press test', text: 'at the shelf every time.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Years of service',
        items: [
          { highlight: 'Hot-wash covers', text: 'keep beds hygienic long-term.' },
          { highlight: 'Senior upgrades', text: 'paired with the vet\'s joint plan.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What bed is best for a dog who curls up?',
        answer:
          'Bolster and donut beds — the raised rim gives curlers something to lean against and the enclosed shape they are already choosing on your sofa. Check the interior sleeping surface inside the rim against your dog curled, not the exterior footprint, and size so the curl fits without hanging off.',
      },
      {
        question: 'Are orthopedic beds only for old dogs?',
        answer:
          'Side-sleepers of any age compress their bedding for hours nightly and benefit from solid foam; large breeds load beds hard enough that foam outlasts fiber fill many times over. But the upgrade earns its urgency with seniors — stiff rising, reluctant jumping, shorter comfortable stretches — where memory foam plus low entry heights plus the vet\'s joint plan genuinely improve daily comfort.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Every sleep style stocked', description: 'Bolsters, donuts, mats, cots, cave beds, and memory-foam orthopedics in the sizes Memphis dogs actually measure — curled, sprawled, or buried.' },
      { icon: 'tools', title: 'Beds built to be washed', description: 'Zip-off covers that survive hot cycles, waterproof liners for seniors and puppies, and tough canvas for the diggers and chewers.' },
      { icon: 'services', title: 'Sized in the aisle', description: 'We measure your dog nose-to-tail with you and match the interior dimensions — the too-small bed is the mistake we exist to prevent.' },
    ],
  },

  'brush-guide-by-coat-type': {
    heroTitle: 'Brushes by Coat Type: Slicker, Pin & Undercoat',
    heroSubheadline:
      'The five brush families mapped to the coats they serve — matching tools to coat type, with line-brushing technique and the bathe-after rule.',
    metaDescription:
      'Pet brush guide by coat type: slicker brushes for mats and curls, pin brushes for long silky coats, undercoat rakes for double coats, gloves for short coats and cats.',
    introSummary:
      'The right brush is the one built for the coat in front of you — and most brushing frustration comes from the mismatch, not the dog. Slickers detangle and define curls, pin brushes glide through long silk, undercoat rakes pull the shed a double coat is hiding, gloves collect the loose hair short coats shed anyway, and combs do the finish-check work on faces and feet. This guide maps the five families to their coats, then covers the technique — line brushing — that separates grooming that works from grooming that pets endure.',
    sections: [
      {
        id: 'brush-families',
        title: '1. The five families',
        content:
          'Slicker brushes carry fine bent-wire pins on a rectangular pad — they grab tangles and work through medium, curly, and wool coats, and they are the doodle-family essential. Pin brushes carry straight pins with rounded tips on a cushioned base — they flow through long silky coats (Yorkies, Maltese, Afghans) without snagging, finishing rather than fighting. Undercoat rakes and deshedding tools reach beneath the guard hair to pull loose undercoat — the double-coat answer for huskies, shepherds, and golden retrievers. Grooming gloves collect loose hair from short coats while petting — the low-stress choice for boxers, beagles, and most cats. Steel combs finish: they verify that brushing is actually complete, and they detail faces, feet, and sanitary trims where brushes cannot safely work.',
        tips: [
          'Slickers for mats and curls; pins for long silk — different tools, both needed.',
          'Undercoat rakes reach the shed that brushes skate over.',
          'Combs verify — a comb that passes proves the brushing worked.',
        ],
      },
      {
        id: 'coat-table',
        title: '2. Coat type to tool',
        content:
          'The mapping, with brushing frequency that each coat typically wants:',
        tableData: {
          headers: ['Coat type', 'Primary tool', 'Supporting tool', 'Typical frequency'],
          rows: [
            ['Short & smooth (boxer, beagle)', 'Grooming glove / rubber curry', 'Soft bristle for shine', 'Weekly'],
            ['Double coat (husky, shepherd, golden)', 'Undercoat rake', 'Slicker for tangles; comb to verify', '2-3x weekly, daily in shed season'],
            ['Curly & wool (poodle, doodle)', 'Slicker', 'Steel comb for finish', 'Daily to every other day'],
            ['Long & silky (Yorkie, Maltese)', 'Pin brush', 'Comb for face and feet', 'Daily'],
            ['Cat — short coat', 'Grooming glove', 'Soft bristle', 'Weekly'],
            ['Cat — long coat (Persian)', 'Pin brush + comb', 'Slicker for mats, gently', 'Daily to every other day'],
          ],
        },
      },
      {
        id: 'line-brushing',
        title: '3. Line brushing: the technique that matters',
        content:
          'Surface petting — a few strokes over the top of the coat — is the most common brushing mistake: the top inch looks fluffy while a carpet of under-matting tightens against the skin. Line brushing is the professional method: part the coat with your fingers until skin is visible, brush that exposed line, then move up an inch and repeat — systematic rows from skin outward. Work mats with fingers first, then the slicker at the mat\'s edge, and never saw straight through a tight mat against the skin. For double coats, rake with the grain in short strokes and stop to remove collected undercoat frequently. The tell that brushing actually worked: the comb passes everywhere you brushed.',
        tips: [
          'Part to skin, brush the line, move up an inch — rows, not strokes.',
          'Fingers first on mats; never saw through a tight one against skin.',
          'The comb is the proof — it passes only where brushing finished.',
        ],
      },
      {
        id: 'bath-order',
        title: '4. Brush before the bath, and the session rules',
        content:
          'Brush out before every bath: water and drying tighten small tangles into solid mats, and a clean-but-matted dog is a shave-down waiting to happen. (The doodle guide in this library covers why never-bathe-a-matted-coat is gospel.) Keep sessions short and treat-framed — five quality minutes beat forty fighting ones — and end before the pet ends them. Watch skin reactions to tool pressure: wire pins should never scratch (light pressure, angled strokes), and pink or irritated skin after brushing means gentler tools or lighter hands next session. Every tool gets cleaned: hair pulled from bristles between sessions and periodic wash-and-dry for the tools that touch skin oils.',
        tips: [
          'Brush out fully before every bath — water tightens tangles into mats.',
          'Five treated minutes beat forty fought ones; end before they do.',
          'Irritated skin after brushing means lighter hands or gentler tools.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Tool matched to coat',
        items: [
          { highlight: 'Five families', text: 'serving every coat this library covers.' },
          { highlight: 'Comb-verified', text: 'brushing that provably finished.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Technique over tools',
        items: [
          { highlight: 'Line brushing', text: 'from the skin outward, in rows.' },
          { highlight: 'Short treat-framed', text: 'sessions pets tolerate daily.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Order of operations',
        items: [
          { highlight: 'Brush before bath', text: 'every single time.' },
          { highlight: 'Shed-season frequency', text: 'raised before the hair does.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What brush is best for a doodle?',
        answer:
          'A slicker for the daily work and a steel comb for the verification — the combo every doodle groomer recommends. Line-brush with the slicker part to skin, then run the comb everywhere the slicker touched: anywhere it catches, the slicker goes back. The doodle coat guide in this library covers the full protocol.',
      },
      {
        question: 'How do I brush a dog who hates it?',
        answer:
          'Shorter, calmer, and paid better: five-minute sessions, high-value treats, one body region per session, and always ending before the dog ends it. Mismatched tools cause half the hatred — check that the brush suits the coat and your pressure is light. Patience wins: dogs who are bribed through brushing weekly become dogs who nap through it.',
      },
    ],
    heroImageUrl: GROOMING_HERO,
    heroImageAlt: GROOMING_HERO_ALT,
    author: GROOMER_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Tools groomers actually use', description: 'The same slickers, rakes, and combs our salon station keeps stocked — chosen for the coats Memphis actually brings through the door.' },
      { icon: 'tools', title: 'Coat-matched recommendations', description: 'Tell us the coat — doodle wool, husky undercoat, boxer shine — and we match the tool and show the technique at the counter.' },
      { icon: 'services', title: 'Salon backup when home needs it', description: 'Mats that outrank the home kit get handled gently in the salon — fear-free protocols, no judgment, and the aftercare lesson included.' },
    ],
  },

  'shampoo-guide-by-skin-type': {
    heroTitle: 'Pet Shampoo by Skin Sensitivity',
    heroSubheadline:
      'Mild, moisturizing, and medicated — matching shampoo to skin, the cat-and-dog-product rule that keeps cats safe, and the frequency question.',
    metaDescription:
      'Pet shampoo guide by skin type: gentle everyday formulas, oatmeal for dry itchy skin, fragrance-free for allergies, veterinary medicated shampoos, and cat safety rules.',
    introSummary:
      'Shampoo is where skin care meets coat care, and the honest guide starts with skin type: normal coats want mild balanced formulas, dry and itchy skin wants moisturizing soothers, allergy-prone and sensitive skin wants fragrance-free simplicity, and diagnosed skin conditions want the prescription medicated shampoos veterinarians dispense — not their over-the-counter imitators. Two safety lines run through the whole category: never use dog products on cats (the permethrin-family ingredient danger is real and severe), and never use human shampoo on pets (different skin pH). This guide maps the shelf to skin, then covers frequency — the question every owner gets wrong.',
    sections: [
      {
        id: 'skin-types',
        title: '1. Shampoo by skin type',
        content:
          'Normal skin and coat: a mild, pH-balanced pet shampoo does the whole job — no medicated claims needed, no fragrance necessary. Dry, flaky, or mildly itchy skin: moisturizing formulas with colloidal oatmeal, aloe, or similar soothers support the skin barrier between baths. Sensitive and allergy-prone skin: fragrance-free, dye-free, and limited-ingredient formulations reduce the reactant list — "hypoallergenic" is a marketing word, but short ingredient lists are verifiable. Diagnosed conditions — bacterial and yeast infections, seborrhea, mange: prescription medicated shampoos from your veterinarian, used on the prescribed protocol; the over-the-counter "medicated" shelf does not carry the active concentrations those conditions need. Puppies and kittens: gentle, age-labeled formulations until their skin matures.',
        tips: [
          'Normal skin: mild and pH-balanced; skip the medicated aisle entirely.',
          'Dry and itchy: oatmeal- and aloe-style soothers between baths.',
          'Diagnosed conditions: prescription shampoos on the vet\'s protocol.',
        ],
      },
      {
        id: 'safety-lines',
        title: '2. The two safety lines',
        content:
          'The first line: dog products never touch cats. Permethrin and related pyrethroid ingredients — common in dog shampoos and spot-on treatments — are severely toxic to cats, and the exposure window is small: a cat licking a recently-washed dog, grooming against a treated dog, or sharing the rinse towel. Cat-only products for cats, every time, and freshly-washed dogs stay separate from cats until fully dry. The second line: human shampoo never touches pets. Pet skin runs a different pH than human skin, and human products — including baby shampoo — strip the lipid barrier that keeps pet skin healthy, leaving dryness and itching that look like the conditions the bath was meant to fix. The pet shelf is pet-formulated for a reason; that reason is dermatology.',
        tips: [
          'Dog products and cats never mix — permethrin toxicity is severe and real.',
          'Human shampoo — baby shampoo included — is pH-wrong for pet skin.',
          'Washed dogs stay away from cats until fully dry.',
        ],
      },
      {
        id: 'frequency',
        title: '3. Frequency and the bath protocol',
        content:
          'Most healthy dogs want a bath every four-to-eight weeks, with breed and lifestyle adjusting — swimming dogs and mud-rollers bathe more, single-coated house dogs less, and cats mostly never (they are self-cleaning, with longhaired seniors as the assisted-bath exception). Over-bathing strips oils and creates the dry, itchy coat it was meant to prevent — when odor or dirt calls between full baths, waterless shampoos and grooming wipes bridge without the full strip. The protocol: brush out fully first (the pre-bath rule from the brush guide), lukewarm water, pet-formulated shampoo worked to the skin, full rinse — rinsing is where most home baths fail, and residue is the classic post-bath itch — then towel and low-heat dry. Medicated baths follow the contact-time instructions exactly: those minutes on the skin are the treatment.',
        tips: [
          'Four-to-eight weeks covers most healthy dogs; cats mostly never.',
          'Rinse longer than feels necessary — residue is the post-bath itch.',
          'Medicated contact time is the treatment; follow the label\'s minutes.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Skin-matched shelf',
        items: [
          { highlight: 'Mild, moisturizing,', text: 'fragrance-free, and prescription tiers.' },
          { highlight: 'Age-labeled', text: 'formulas for puppies and kittens.' },
        ],
      },
      {
        icon: 'shield',
        title: 'The safety lines held',
        items: [
          { highlight: 'Dog products', text: 'never on cats — the pyrethroid danger.' },
          { highlight: 'Pet pH only', text: '— human shampoo strips pet skin.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Frequency honesty',
        items: [
          { highlight: 'Four-to-eight weeks', text: 'for most healthy dogs.' },
          { highlight: 'Full rinsing', text: 'and pre-bath brushing every time.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What shampoo is safe for cats?',
        answer:
          'Cat-labeled shampoo, full stop — the formulation difference is a safety line, not a marketing line, because ingredients common in dog products (the permethrin family especially) are severely toxic to cats. Most healthy cats need no baths at all; longhaired seniors and grease-prone coats are the assisted-bath exceptions, and those baths use cat-formulated products only.',
      },
      {
        question: 'Can I use baby shampoo on my dog?',
        answer:
          'It is the classic fallback and still the wrong tool — baby shampoo is formulated for human skin pH, which differs from canine skin, and repeated use strips the lipid barrier into dryness and itching. A mild pH-balanced dog shampoo costs the same and is built for the skin it touches. Reserve improvisation for true emergencies and one-offs.',
      },
      {
        question: 'How often should I bathe my dog?',
        answer:
          'Every four-to-eight weeks suits most healthy dogs, adjusted by lifestyle: swimmers, mud-lovers, and allergy-prone skins bathe more often (allergy dogs often on veterinarian schedules), while single-coated indoor dogs stretch longer. Signs you are over-bathing: flaking, itching within days, a coat that feels dry rather than clean. Signs you are under-bathing: odor that brushing does not fix and dirt the wipes cannot bridge.',
      },
    ],
    heroImageUrl: GROOMING_HERO,
    heroImageAlt: GROOMING_HERO_ALT,
    author: GROOMER_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'The salon shelf, retail-sized', description: 'The same gentle, coat-appropriate formulations our groomers bathe Memphis pets with — in the sizes home bathtubs want.' },
      { icon: 'tools', title: 'Skin-matched guidance', description: 'Dry, sensitive, or allergy-prone — we match the formula to the skin in front of us and say when the answer is a veterinary medicated shampoo instead.' },
      { icon: 'services', title: 'Cats handled like cats', description: 'Cat-safe products and cat-tempered handling — or the salon visit that spares you both the bathtub negotiation.' },
    ],
  },

  'clippers-vs-grinder': {
    heroTitle: 'Clippers vs Grinders: Coat and Nail Tools',
    heroSubheadline:
      'Two tools, two jobs — coat clippers and nail grinders compared to their real rivals, with noise desensitization and the black-nail safety protocol.',
    metaDescription:
      'Clippers versus grinders guide: coat clippers versus groomer visits, nail grinders versus guillotine clippers, blade and guard choices, noise desensitization, and black-nail safety.',
    introSummary:
      '"Clippers versus grinder" is really two questions wearing one title, because the tools solve different jobs: clippers (the coat kind) shorten and shape fur, while grinders (the rotary kind) finish nails. The honest comparisons are each tool against its real rival — clippers versus the groomer visit, and the grinder versus scissor-style nail clippers — and the shared make-or-break for every motorized tool is the same: noise desensitization done patiently before the first working session. This guide covers both tools, both comparisons, and the black-nail protocol that keeps nail work safe.',
    sections: [
      {
        id: 'two-tools',
        title: '1. Two tools, two jobs',
        content:
          'Coat clippers are the powered shears that cut hair — home grooming\'s main tool for trim-ups, sanitary trims, and full body work between salon visits. Nail grinders are the rotary files that sand nails smooth — the finishing tool that rounds the nail and reaches the quick more gradually than any blade-style clipper. Their real rivals: clippers compete with the groomer\'s professional equipment and skill (and price that skill honestly); grinders compete with guillotine and scissor-style nail clippers that cut fast but pinch, crush, and make the quick a cliff-edge. The serious home groomer ends up owning both tools — and both earn their cost only after the noise work in section four.',
        tips: [
          'Clippers cut coat; grinders sand nails — different jobs, both worth owning.',
          'Grinders round and smooth where clippers pinch and square.',
          'Groomer visits are the rival to price honestly, not to skip.',
        ],
      },
      {
        id: 'clipper-choices',
        title: '2. Coat clippers: blades, guards, and honesty',
        content:
          'Home clippers split into light-duty (cordless pet trimmers for sanitary trims and paw work) and heavy-duty (full-body clippers that hold speed through thick coats). Blades number oppositely to intuition: higher blade numbers cut shorter — a #10 leaves roughly short working length and is the sanitary-trim standard, while guard combs snap on to leave controlled longer lengths (the puppy-cut look is guard work, not freehand skill). For doodles and double coats, cheap clippers that bog down in the coat are how home grooms go wrong — a clipper that pulls instead of cuts both hurts and teaches the dog to fear the tool. Cool-running blades, clipper lubrication, and washing the coat first (clean coat cuts clean; dirty coat dulls) are the maintenance habits that make one clipper purchase last years.',
        tips: [
          'Higher blade numbers cut shorter; guard combs control the length.',
          'Clippers that bog in thick coats pull — the fear-teaching failure.',
          'Clean, dry, brushed-out coat before blades touch it, every time.',
        ],
      },
      {
        id: 'grinder-choices',
        title: '3. Nail grinders and the black-nail protocol',
        content:
          'Grinders win on control: they remove nail in tiny sanding passes, so the quick approaches gradually and visibly — the dark nail\'s center changes texture and color at the safe-stop line, a signal blade clippers cannot give you. The technique for dark nails: grind brief passes at the nail tip, checking the center between passes; stop at the change. Light nails show the pink quick outright with the same brief-pass discipline. Angled grinding following the nail\'s natural shape leaves the rounded finish that floors and skin appreciate. Low-noise grinders with multiple speed settings suit noise-sensitive pets, and sanding bands get replaced as they wear — a spent band grinds hot and slow.',
        tips: [
          'Brief passes, checking the center — the dark-nail protocol in one line.',
          'Stop at the texture or color change; the quick telegraphs itself.',
          'Replace sanding bands as they wear; spent bands run hot.',
        ],
      },
      {
        id: 'desensitization',
        title: '4. Noise desensitization and the styptic standby',
        content:
          'Every motorized grooming tool succeeds or fails on introduction. The protocol: the tool runs near the pet at treat time for days — off, treats; on across the room, treats; on closer, treats — before it ever touches the pet. Then touch-work: brief clipper touches on one paw with treats, grinder seconds on one nail, sessions of minutes, always ended before the pet ends them. Forced sessions teach tool-fear that takes months to unwind; patient ones buy a dog who naps through grooming. Keep styptic powder on the shelf regardless — quicks happen, and a pinch of styptic with brief pressure stops the small bleed that a brief over-grind causes. Shaky nerves pause the session; struggling pets get professional handling rather than restraint.',
        tips: [
          'Treats at every stage: tool-off, tool-near, tool-on, tool-touch.',
          'Minutes-long sessions ended before the pet ends them.',
          'Styptic powder on the shelf before the first nail is touched.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Right tool, right job',
        items: [
          { highlight: 'Clippers for coat', text: 'with blade numbers and guards understood.' },
          { highlight: 'Grinders for nails', text: 'with gradual, quick-visible control.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safe by protocol',
        items: [
          { highlight: 'Dark-nail passes', text: 'that stop at the center\'s change.' },
          { highlight: 'Styptic standing by', text: 'for the over-grind day.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Patient introductions',
        items: [
          { highlight: 'Noise-first treat work', text: 'before any working session.' },
          { highlight: 'Ended early', text: '— sessions pets never learn to dread.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I clip my dog\'s nails or grind them?',
        answer:
          'Grinding suits most pets better: the removal is gradual, the quick telegraphs itself (crucial for dark nails), and the rounded finish lasts. Scissor-style clippers cut faster and suit confident handlers with white-nailed dogs who accept clipping calmly. Plenty of households grind the finish after a clip, or simply grind throughout — whichever your pet tolerates is the right answer.',
      },
      {
        question: 'Can I groom my doodle at home with clippers?',
        answer:
          'Sanitary trims, paws, and face touch-ups: genuinely yes, with mid-tier clippers and guard combs. Full-body doodle grooms: possible but humbling — clean brushed-out coat, blades that hold speed through wool, and honest practice. Many doodle households home-trim between salon visits and book the full groom quarterly; that hybrid is the realistic version of home doodle grooming.',
      },
    ],
    heroImageUrl: GROOMING_HERO,
    heroImageAlt: GROOMING_HERO_ALT,
    author: GROOMER_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Salon-grade tools, home sizes', description: 'The clipper and grinder lines our own groomers trust on Memphis coats — matched to the coat type and hand size that will use them.' },
      { icon: 'tools', title: 'Blades, guards, and styptic stocked', description: 'The consumables that keep home grooming running — guard comb sets, blade lubricant, replacement bands, and styptic powder on the same shelf.' },
      { icon: 'services', title: 'Technique shown at the counter', description: 'We demonstrate the paw handling and the dark-nail passes before you leave — and the salon takes over any session that outranks the home kit.' },
    ],
  },

  'slow-feeder-guide': {
    heroTitle: 'Slow Feeders & Maze Bowls',
    heroSubheadline:
      'Pacing the gulp — maze bowls and snuffle mats for fast eaters, difficulty levels that actually match, and the bloat-risk context that motivates them.',
    metaDescription:
      'Slow feeder guide: maze bowls and puzzle feeders for gulping dogs, difficulty levels, flat-faced breed considerations, and bloat risk for deep-chested breeds.',
    introSummary:
      'Slow feeders turn mealtime back into what it was before bowls made it a competitive sport: a paced, engaging, mentally worked activity. Dogs who inhale food — the classic gulper — swallow air with it, eat past their fullness signals, and in deep-chested breeds add a risk factor to a life-threatening condition. Maze bowls and puzzle feeders pace the meal through geometry; snuffle mats pace it through foraging. Choosing well means matching difficulty to the dog honestly, sizing to the snout shape (flat-faced breeds need shallow designs), and keeping the calorie math unchanged — slow feeders slow the eating, not the calories.',
    sections: [
      {
        id: 'why-slow',
        title: '1. Why pacing matters',
        content:
          'Gulping has three costs. Aerophagia — swallowed air — contributes to gas, discomfort, and belching that owners mistake for diet problems. Overload: dogs who eat in thirty seconds blow past satiety signals that paced eating lets register, which matters in weight management. And bloat — gastric dilatation-volvulus — is the severe one: deep-chested breeds (great Danes, shepherds, setters, and their relatives) face a life-threatening emergency where the stomach fills and can twist, and rapid eating with air swallowing sits on the known risk-factor list. Slow feeders do not eliminate bloat risk — genetics, anatomy, and feeding patterns all contribute — but pacing meals is one of the modifiable factors owners control, alongside vet-guided feeding practice for at-risk breeds.',
        tips: [
          'Gulping swallows air, overruns fullness signals, and stresses deep chests.',
          'Deep-chested breeds carry the bloat conversation — have it with your vet.',
          'Pacing is the modifiable factor; it is not the whole risk picture.',
        ],
      },
      {
        id: 'feeder-types',
        title: '2. Maze bowls, puzzle feeders, snuffle mats',
        content:
          'Maze bowls mold ridges, spirals, and channels into the bowl floor — the standard slow feeder, easy to clean, effective pacing for most dogs. Puzzle feeders add mechanism: flippers, sliders, and chambers that must be solved for kibble to escape — real mental work for clever dogs who defeat mazes in minutes. Snuffle mats bury kibble in fabric fringe for foraging-style meals — the gentlest introduction, excellent for anxious dogs (foraging is calming work), and the easiest to travel with. Difficulty honesty: start easy — a shallow maze or loose snuffle — and graduate up, because a frustrated dog is a flipped bowl. Flat-faced breeds — bulldogs, pugs — need shallow, wide designs their faces can actually reach into.',
        tips: [
          'Mazes for standard pacing; puzzles for maze-defeating geniuses.',
          'Snuffle mats for gentle starts and anxious foragers.',
          'Flat faces need shallow, wide designs — the reach is the constraint.',
        ],
      },
      {
        id: 'practical-notes',
        title: '3. The practical notes',
        content:
          'Calories do not slow: a maze bowl paces the same ration, so weight-management math stays the daily work of measured cups — slow feeders feed the pace, not the portion. Cleaning is the real maintenance: maze crevices and puzzle mechanisms hold residue and need real washing (dishwasher-safe is worth checking; friction ridges hold biofilm like anything else wet and fed from). Wet food works in shallow mazes and lick-style slow feeders rather than deep geometry. Multi-dog households resource-guard their puzzles — separate rooms or supervised rotations. And the honest note on water: paced drinking helps the same gulpers, which is where the water-fountain guide in this library connects.',
        tips: [
          'Same ration, slower pace — the measuring cup still does the dieting.',
          'Dishwasher-safe geometry, or crevices become science projects.',
          'Guarded puzzles get separate rooms or rotations.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Gulp intervention',
        items: [
          { highlight: 'Paced meals', text: 'cut the air, honor the fullness signals.' },
          { highlight: 'Bloat-risk factor', text: 'modified for deep-chested breeds.' },
        ],
      },
      {
        icon: 'check',
        title: 'Right difficulty',
        items: [
          { highlight: 'Easy starts', text: 'graduating as the dog masters each level.' },
          { highlight: 'Flat-face designs', text: 'shallow and wide enough to reach.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Clean and honest',
        items: [
          { highlight: 'Dishwasher-safe', text: 'geometry that gets genuinely washed.' },
          { highlight: 'Portions unchanged', text: '— pacing is the job, not dieting.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do slow feeder bowls really work?',
        answer:
          'For the actual problem — pace — they genuinely do: a thirty-second meal becomes five minutes of worked eating, with the swallowed air and overrun fullness signals paced accordingly. They do not change the ration\'s calories, and they are one modifiable factor rather than a bloat guarantee. Dogs who defeat mazes quickly graduate to puzzle feeders and snuffle work.',
      },
      {
        question: 'Can cats use slow feeders?',
        answer:
          'Yes, and many benefit — fast-eating cats regurgitate meals, and foraging-style snuffle work and shallow mazes pace them the same way. Cat-specific sizing matters (shallow, stable, whisker-friendly geometry), and the puzzle-feeder enrichment doubles as indoor-cat activity. The wet-food side uses lick-style slow feeders.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Every pacing level stocked', description: 'Maze bowls from gentle to genius-proof, snuffle mats, and puzzle feeders — paced feeding for every gulper on your kitchen floor.' },
      { icon: 'tools', title: 'Washable geometry', description: 'Dishwasher-safe slow feeders in shallow flat-face designs and stable bases that do not skid across the floor mid-meal.' },
      { icon: 'services', title: 'Matched at the counter', description: 'Tell us the gulper — breed, depth of chest, current defeat rate — and we set the difficulty level that slows them without frustrating them.' },
    ],
  },

  'water-fountain-guide': {
    heroTitle: 'Pet Water Fountains: Stainless vs Ceramic',
    heroSubheadline:
      'Moving water that cats actually drink — material choices, filter reality, pump maintenance, and the hydration math that motivates the whole category.',
    metaDescription:
      'Pet water fountain guide: stainless steel versus ceramic versus plastic, filter replacement, pump cleaning cadence, capacity by household, and cat hydration.',
    introSummary:
      'Water fountains exist because cats evolved from desert hunters who ran on moisture-rich prey and never learned to love still water — and the cats who drink too little are the cats who form crystals and stress their kidneys. Moving water taps the instinct: fountains measurably raise drinking for many cats, and hydration is the cheapest kidney and urinary protection there is. The buying decisions are material (stainless, ceramic, or plastic — each with real trade-offs), capacity, pump quality, and — the part that decides whether the fountain keeps working — the cleaning and filter cadence. This guide covers each honestly.',
    sections: [
      {
        id: 'why-fountains',
        title: '1. Why moving water',
        content:
          'Cats\' desert ancestry left them with a low thirst drive calibrated to prey moisture — a legacy that indoor kibble-fed life betrays, because dry food carries a fraction of the water prey did. The consequences land in the urinary tract: under-hydrated cats concentrate urine, form crystals, and stress kidneys — the reason veterinarians push wet food and water strategy together. Moving water appeals to the instinct: many cats who ignore bowls drink from fountains readily, and the circulating, filtered water stays fresher-tasting than a bowl that sits. Dogs drink anything from anything, but fountains serve multi-pet households with capacity and freshness too. The honest framing: a fountain is one leg of hydration strategy — wet food, plentiful water stations, and a clean fountain together do the work.',
        tips: [
          'Low thirst drive is the cat\'s design flaw; moving water recruits instinct.',
          'Hydration protects kidneys and urinary tracts — the vet-endorsed whole point.',
          'Wet food plus fountain plus multiple stations is the full strategy.',
        ],
      },
      {
        id: 'materials',
        title: '2. Stainless, ceramic, plastic',
        content:
          'Stainless steel is the durability-and-hygiene standard: it does not scratch, resists biofilm, washes to genuinely clean, and suits allergy-prone and acne-prone pets. Ceramic is heavy, beautiful, and stable — the tip-over-proof choice for households with dog enthusiasm — with the fragility trade-off (chipped ceramic harbors and cuts). Plastic is light and inexpensive, and the material with real cautions: it scratches with age and those scratches harbor bacteria, and plastic fountains are the classic association with feline chin acne in susceptible cats. Material hygiene compounds with pump behavior — see the cleaning section — because a fountain of any material fails dirty. Sizing note for cats: whisker fatigue is real for some — wide, shallow drinking surfaces suit sensitive faces.',
        tips: [
          'Stainless for hygiene and durability; ceramic for weight and stability.',
          'Plastic scratches harbor bacteria — the acne association for prone cats.',
          'Wide shallow bowls for whisker-sensitive cats.',
        ],
      },
      {
        id: 'filters-pumps',
        title: '3. Filters, pumps, and the cleaning cadence',
        content:
          'Carbon filters keep water tasting fresh — and they are consumables, not features: replace them on the maker\'s schedule (typically every few weeks) because a spent filter stops filtering and starts hosting. The pump is the fountain\'s heart and its maintenance victim: pumps quietly accumulate biofilm and debris in their intakes, losing flow and lifespan — the number-one fountain failure is a pump nobody disassembled and brushed. The honest cadence: weekly rinse-and-brush of the pump and bowl surfaces, periodic full disassembly per the manual, and filter changes dated on the calendar. Capacity: match the tank to the household — cat households size for a day or two between refills, multi-pet dog households want larger tanks and sturdier build. And cord safety: fountains live near floors and paws, so cords get secured out of chew reach.',
        tips: [
          'Filters are consumables — calendar-dated and replaced on schedule.',
          'Weekly pump brushing prevents the number-one fountain failure.',
          'Cords secured from chewers, capacity matched to the drinkers.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'heart',
        title: 'Hydration strategy',
        items: [
          { highlight: 'Moving water', text: 'recruits the drinking instinct cats forgot.' },
          { highlight: 'Kidney and urinary', text: 'protection worth the counter space.' },
        ],
      },
      {
        icon: 'check',
        title: 'Material matched',
        items: [
          { highlight: 'Stainless hygiene', text: 'or ceramic stability — both honest.' },
          { highlight: 'Plastic cautions', text: 'known for acne-prone and scratch-prone lives.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Maintained, or pointless',
        items: [
          { highlight: 'Weekly pump brushing', text: 'keeps flow and lifespan alive.' },
          { highlight: 'Dated filter changes', text: 'on the maker\'s schedule, always.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are water fountains worth it for cats?',
        answer:
          'For cats who drink too little — which is most indoor kibble-fed cats — the fountain earns its counter space: moving water recruits an instinct still water ignores, and the hydration it adds protects kidneys and urinary tracts. Pair it with wet food and multiple stations for the full strategy. The failure mode is maintenance: an uncleaned fountain serves dirtier water than the ignored bowl ever did.',
      },
      {
        question: 'Stainless steel or ceramic fountain?',
        answer:
          'Stainless for hygiene-first households — scratch-free surfaces that wash genuinely clean and suit acne-prone chins. Ceramic for stability and beauty — heavy enough to survive dog enthusiasm, with chipping as the trade-off. Plastic for budget and lightness, accepting the scratch-and-bacteria aging curve that makes it the distant third.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Stainless and ceramic stocked', description: 'The hygienic and stable fountain lines our own cats and customers drink from — with the filter refills on the shelf beside them.' },
      { icon: 'tools', title: 'Pumps and parts available', description: 'Replacement filters, pumps, and bowls for the fountains we sell — maintenance is the product working, and we stock its consumables.' },
      { icon: 'services', title: 'Sized to the household', description: 'Single-cat counters to multi-dog kitchens — capacity, build, and cord-safety matched to who is drinking.' },
    ],
  },

  'new-puppy-starter-kit': {
    heroTitle: 'New Puppy Starter Kit: First 30 Days',
    heroSubheadline:
      'What the first month actually requires — feeding continuity, the vet week, sleep and containment, and the chew outlets that save your house.',
    metaDescription:
      'New puppy checklist for the first 30 days: same food as the breeder, first vet visit, crate and pen setup, ID and microchip, chew outlets, and house-training basics.',
    introSummary:
      'The first thirty days with a puppy set patterns that last years — for feeding, sleeping, toileting, and what counts as chewable. The honest kit is smaller than the pet-store endcap suggests and more specific: the same food the breeder was feeding (transitioning later), a vet visit in week one, a crate and pen sized for growth, identification from day one, real chew outlets, enzyme cleaner, and the patience protocol for nights and house-training. This guide walks the list in priority order, with the timing that makes each item work.',
    sections: [
      {
        id: 'first-week',
        title: '1. Week one: continuity and the vet',
        content:
          'Food continuity first: the same brand the breeder or rescue was feeding, in the same schedule — new environments upset puppy stomachs on their own, and a simultaneous food change stacks diarrhea on stress. Transition gradually over seven-to-ten days if you are changing foods. Book the veterinary visit in the first week: exam, vaccination schedule started or continued, deworming and parasite prevention per your vet\'s protocol, and microchip checked or implanted. Bring the records you received — the vaccination and deworming history matters for timing. This visit also establishes your vet relationship before the 2am emergency needs it.',
        tips: [
          'Same food, same schedule as the breeder — transition later, calmly.',
          'Vet in week one: exam, vaccines started, deworming, microchip.',
          'Keep the paperwork; vaccine timing builds on it.',
        ],
      },
      {
        id: 'sleep-containment',
        title: '2. Sleep and containment',
        content:
          'A crate sized for the adult dog with a divider gives the puppy right-sized sleeping space now and later — the beds-and-furniture guides in this library cover the sizing math. The crate is the nighttime answer: beside your bed for the first weeks (isolation is the hard part, not the crate), with the middle-of-night toilet trip at first. An exercise pen or baby-gated kitchen extends the daytime safe zone — a place to be contained, observed, and unable to practice house-soiling or cord-chewing. The setup goal: a space small enough to supervise everything, boring enough to make napping the main activity, and safe enough that a distracted minute never becomes an emergency.',
        tips: [
          'Adult-size crate with divider; nights beside your bed to start.',
          'Pen or gated room for supervised daytime containment.',
          'Middle-of-night toilet trips — they are temporary.',
        ],
      },
      {
        id: 'gear-list',
        title: '3. The gear that earns its cost',
        content:
          'Collar with ID tag and a registered microchip from day one — puppies door-dash, and the tag-plus-chip pairing from the ID guide in this library is the return system. A light six-foot leash (the leashes guide covers why not retractables for training). Chew outlets in rotation: rubber chew-and-stuff toys, a frozen washcloth for teething, and the chew-toy guide\'s hardness and size rules — because the chewing need is enormous at this age and it lands somewhere. Enzyme cleaner for the accidents (never ammonia-based — ammonia attracts repeat marking at the molecular level). Grooming introductions now: paws touched daily, brush sessions of minutes, toothpaste licked from fingers — the future groomer and vet thank you for a puppy who finds handling boring.',
        tips: [
          'Tag plus chip from day one — door-dashing is a puppy skill.',
          'Chew outlets in rotation; teething frozen washcloths.',
          'Enzyme cleaner only — ammonia invites repeat performances.',
        ],
      },
      {
        id: 'training-patience',
        title: '4. House-training and the patience protocol',
        content:
          'House-training runs on schedule and supervision: out after every sleep, meal, and play session; the same chosen toilet spot; quiet praise for results; and supervised-or-contained as the indoor rule — every unsupervised accident teaches the carpet. Punishment teaches hiding, not holding. Puppy classes begin after the vaccine series with your vet\'s go-ahead — the socialization window is urgent business, and quality classes are as much owner-training as puppy-training. The 3-3-3 rhythm from the rescue guide applies to puppies too in miniature: days to decompress, weeks to learn routines, months to feel fully at home. The kit\'s real center is patience — the first month is a very small animal learning an enormous world.',
        tips: [
          'Out after sleep, meals, and play; same spot; quiet praise.',
          'Supervised or contained — unsupervised accidents train the carpet.',
          'Handling and grooming introductions now, in minutes-long doses.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Week-one essentials',
        items: [
          { highlight: 'Food continuity', text: 'plus the veterinary exam and vaccine start.' },
          { highlight: 'ID from day one', text: '— tag on collar, chip registered.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Safe by design',
        items: [
          { highlight: 'Divided crate', text: 'and a supervised-or-contained floor plan.' },
          { highlight: 'Chew outlets', text: 'that outcompete the furniture.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Patterns worth setting',
        items: [
          { highlight: 'Schedule-based', text: 'house-training with praise, not punishment.' },
          { highlight: 'Handling practice', text: 'in minutes, daily, starting now.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What do I need before bringing a puppy home?',
        answer:
          'The honest minimum: the same food the breeder feeds, a divided crate with washable bedding, collar with ID tag and microchip appointment, a light six-foot leash, chew-and-stuff toys, enzyme cleaner, and a vet appointment booked for week one. Everything else — wardrobes, agility tunnels, the deluxe bed — waits for the dog you actually have.',
      },
      {
        question: 'When should I start puppy training classes?',
        answer:
          'After the vaccine series with your veterinarian\'s go-ahead — typically with early vaccinations underway, since the socialization window (roughly the first months) is the urgent part and quality classes run clean, vaccinated puppy cohorts. Ask your vet for the local timing rather than waiting for "all shots done" — the window matters more than the finish line.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'The honest kit, not the endcap', description: 'Everything the first thirty days actually require — divided crates, light leashes, teething-grade chews, and enzyme cleaner — and nothing the puppy outgrows in a month.' },
      { icon: 'tools', title: 'Sized for the adult dog', description: 'Crates with dividers, harnesses with growth room, and beds sized to the dog they become — fewer rebuys through the growing months.' },
      { icon: 'services', title: 'Connected to the care network', description: 'The starter kit pairs with our grooming introductions, the salon\'s puppy first-groom protocols, and the local veterinary relationships that make week one easy.' },
    ],
  },

  'new-kitten-starter-kit': {
    heroTitle: 'New Kitten Starter Kit',
    heroSubheadline:
      'Litter math, scratching strategy, and kitten-proofing — the honest list for the first weeks with the world\'s smallest chaos engine.',
    metaDescription:
      'New kitten checklist: litter box count and kitten-safe litter, scratching posts placed right, toxic-plant proofing, wet food for hydration, and the first vet visit.',
    introSummary:
      'Kittens arrive as pure possibility with sharp bits — and the honest starter kit is built around their actual agenda: litter (the count and the kitten-safe kind), scratching (offered before the sofa teaches itself), vertical territory (climbing and perching are needs, not preferences), play that never uses hands, and a proofing pass that treats every household plant and cord as the hazard it is. Add the vet visit, wet food for the hydration cats forget, and the introductions that make carrier and handling boring. This guide walks the list.',
    sections: [
      {
        id: 'litter-setup',
        title: '1. Litter: the count and the kind',
        content:
          'The counting rule: one litter box per cat, plus one — a single-kitten household starts with two, placed in separate quiet locations, because litter-box refusal is usually a logistics failure (location, cleanliness, or ambush-risk) rather than attitude. Kittens need low-entry boxes their legs can clear, unscented clumping litter once they are past the taste-everything stage (very young kittens sometimes eat litter — many keepers start non-clumping for them), and scooping at least daily, because cleanliness is the compliance mechanism. Covered boxes are optional-cat-dependent — many reject them — and the mat in front catches tracking. The rule of thumb for location: quiet, escape-route-friendly, and nowhere near the food and water.',
        tips: [
          'One box per cat plus one; two for a single kitten.',
          'Low entries, unscented litter, scooped daily at minimum.',
          'Quiet locations with escape routes, far from food and water.',
        ],
      },
      {
        id: 'scratching-climbing',
        title: '2. Scratching and vertical territory',
        content:
          'Scratching is a need — scent-marking, nail maintenance, stretching — and the strategy is to outcompete the sofa before it teaches itself: a tall, sturdy post (sisal or cardboard) placed directly beside the furniture the kitten shows interest in, with catnip or play luring the first uses, then gradual relocation toward the room\'s edge. Height matters — the post must allow a full vertical stretch, and stability matters more, because a wobbling post is a rejected post. Climbing is the same need in another dimension: cat trees, shelves, and the window perch are territory, exercise, and confidence. A kitten with legitimate vertical territory is a kitten spending less energy on your curtains.',
        tips: [
          'Tall, stable posts directly beside the furniture being targeted.',
          'Catnip and play for the first uses; relocate gradually after.',
          'Vertical territory as infrastructure, not decoration.',
        ],
      },
      {
        id: 'proofing-food',
        title: '3. Proofing and feeding',
        content:
          'Kitten-proofing is plant-proofing first: lilies are lethally toxic to cats — even pollen — and they leave the house entirely before the kitten arrives; check every plant against a toxicity list and remove the dangerous ones. Cords get secured or sleeved (chewed cords electrocute), strings and hair ties get managed (linear objects are surgical emergencies when swallowed), and the dryer gets checked before every door-close. Feeding: kitten-formulated food for the growth it is doing, with wet food as a hydration strategy — cats\' low thirst drive makes moisture-in-food the practical water source, per the fountain guide\'s desert-ancestry logic. No cow\'s milk — most cats are lactose intolerant, and the saucer-of-milk image is a dairy-industry fairy tale.',
        tips: [
          'Lilies out of the house entirely — lethal toxicity, pollen included.',
          'Cords sleeved, strings managed, dryers checked before closing.',
          'Kitten formula plus wet food; no cow\'s milk, ever.',
        ],
      },
      {
        id: 'vet-play',
        title: '4. The vet visit and play rules',
        content:
          'The first veterinary visit lands in the first weeks: exam, vaccination series started, deworming per protocol, FeLV/FIV testing, and the spay/neuter conversation scheduled rather than deferred. The carrier that makes all this easy is furniture, not storage — the carriers guide\'s open-door, treats-inside protocol — because the cat who naps in the carrier is the cat who arrives at the vet calm. Play has one rule with lifelong consequences: never hands. Wand toys and distance-play teach hunting, not human-body-as-prey — the hand-wrestled kitten becomes the hand-attacking cat, and the difference is entirely us. Gentle handling daily, toothpaste licked from fingers early, and the first groom becomes a nap.',
        tips: [
          'Vet in the first weeks: vaccines started, testing, spay/neuter scheduled.',
          'Carrier as furniture — the calm-arrival strategy.',
          'Never hands in play; wand toys only, always.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Litter compliance',
        items: [
          { highlight: 'Box count math', text: 'plus-one, separate quiet locations.' },
          { highlight: 'Low entries and daily scooping', text: '— cleanliness is the deal.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Proofed for chaos',
        items: [
          { highlight: 'Plants audited', text: '— lilies out entirely, list-checked.' },
          { highlight: 'Cords and strings', text: 'managed as the hazards they are.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Habits that hold',
        items: [
          { highlight: 'Wand-toy play', text: 'only — hands are never prey.' },
          { highlight: 'Carrier as furniture', text: 'and handling as boredom training.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What does a new kitten need?',
        answer:
          'Two low-entry litter boxes with kitten-safe litter, a tall stable scratching post beside the furniture at risk, vertical territory (tree, shelves, window perch), kitten-formulated food with wet food for hydration, breakaway collar with ID later or chip now, wand toys, and the vet visit in the first weeks. Plus the proofing pass: plants audited, cords sleeved, strings managed.',
      },
      {
        question: 'Should I let my kitten play with my hands?',
        answer:
          'Never — hand-play teaches that human hands are prey, and the adorable eight-week-old bite becomes the less-adorable eight-month-old attack. Play happens through wand toys, tossable prey-substitutes, and distance games; hands deliver food, treats, and gentle handling only. This one rule separates cats who trust hands from cats who ambush them.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'The kitten-proof list, stocked', description: 'Low-entry boxes, tall sisal posts, breakaway collars, and wand toys — the honest kitten kit without the filler.' },
      { icon: 'tools', title: 'Cat-safe by default', description: 'Unscented litters, stable climbing trees, and the fountain lines that keep kittens drinking — hydration infrastructure from week one.' },
      { icon: 'services', title: 'Grooming introductions early', description: 'The salon\'s first-kitten-groom protocols turn handling into boredom — the cheapest lifetime gift a cat can receive.' },
    ],
  },

  'rescue-dog-essentials': {
    heroTitle: 'Rescue Dog Essentials & Decompression',
    heroSubheadline:
      'The 3-3-3 reality of bringing a rescue home — escape-proof gear, decompression protocol, and the patience that turns a stranger into family.',
    metaDescription:
      'Rescue dog essentials: the 3-3-3 decompression guideline, escape-proof collars and harnesses, ID and microchip updates, same-food feeding, and patient introduction protocols.',
    introSummary:
      'A rescue dog\'s first months are a translation project: what you see in week one is stress, not personality, and the widely used shelter guideline — three days to decompress, three weeks to learn routines, three months to feel at home — exists because the timeline is real. The essentials kit follows the timeline: escape-proof walking gear from day one (frightened dogs bolt), ID updated immediately, the same food the shelter fed, a crate as an open den rather than confinement, and an introduction protocol for dogs, cats, kids, and the whole world that runs on the dog\'s pace rather than your calendar. This guide covers the list and the patience it serves.',
    sections: [
      {
        id: 'three-three-three',
        title: '1. The 3-3-3 reality',
        content:
          'The widely circulated shelter guideline — 3 days, 3 weeks, 3 months — maps the arc: the first three days are shutdown and decompression (shut-down behavior, refusal to eat, hiding — stress, not the dog\'s character); the first three weeks are routine-learning (manners emerge, testing begins, real personality surfaces); the first three months are home-feeling (bonding deepens, security shows, the actual dog arrives). The shopping-and-behavior implications are direct: judge nothing in week one, spend the first days quiet and boring, and expect the dog you met at the shelter to differ — in both directions — from the dog you have at month three. Grace periods are not indulgence; they are schedule.',
        tips: [
          'Judge nothing in week one — shutdown behavior is stress, not character.',
          'Quiet and boring wins the first days: no visitor parades.',
          'The month-three dog is the actual dog; the rest is translation.',
        ],
      },
      {
        id: 'escape-proof-gear',
        title: '2. Escape-proof gear and immediate ID',
        content:
          'Frightened dogs bolt — through front doors, over weak fencing, out of loose harnesses — so escape-proofing is day-one equipment: a martingale collar (the collars guide covers the limited-slip logic that closes the back-out window) plus a double-clip escape-resistant harness for walks, and a short drag-line indoors during early weeks for the heart-stopping door-dash window. Update identification the day of adoption: ID tag on immediately, and the microchip registration transferred to your contacts — shelters and rescues chip most dogs, but unregistered chips lead nowhere. Fence-audit the yard before the first off-leash minute: gaps, dig-escape routes, climb routes, and gate latches that anxious paws can nose open.',
        tips: [
          'Martingale plus escape-resistant harness; drag-line indoors early on.',
          'ID tag and chip registration updated the adoption day itself.',
          'Fence audited — gaps, dig-routes, climb-routes, latch tricks.',
        ],
      },
      {
        id: 'first-days',
        title: '3. First days: decompression protocol',
        content:
          'The first days are quiet: a contained, calm space (the crate as open den — door never latched these weeks, bed inside, water beside); short decompression walks on long lines where sniffing is the whole agenda (sniffing is canine meditation — it genuinely lowers arousal); the same food the shelter or rescue fed, in the same general schedule, with any transition gradual; and a visitor ban for the first stretch — every new human is a stressor the decompression does not need. Handling stays minimal and consent-based: let the dog approach, and let retreat be honored. The leash-and-collar and bed are the purchases; the quiet is the protocol.',
        tips: [
          'Crate as open den — never latched, bed and water beside it.',
          'Long-line sniff walks as meditation, not marches.',
          'Same food, same schedule; visitors wait for week two-plus.',
        ],
      },
      {
        id: 'introductions',
        title: '4. Introductions on the dog\'s calendar',
        content:
          'Introductions are staged, patient, and often professionally guided: resident dogs meet on neutral ground with parallel walking before any face-to-face; cats and small pets get full segregation with scent-swapping and visual barriers for as long as the personalities require — some introductions take weeks, and rushing them builds problems that outlast the patience saved. Kids and rescues are a protocol of their own: supervised, calm, escape-route-always, with the dog\'s retreat honored instantly — never test a dog of unknown history with a child\'s enthusiasm. Behavior that worries you — resource guarding, fear responses, reactivity — goes to a certified trainer or behaviorist early, not after it compounds; rescues often arrive with histories the right help decodes. The patience protocol is the kit\'s center: three months of schedule, grace, and professional help where needed turns the stranger into the family dog.',
        tips: [
          'Dogs meet on neutral ground; cats get weeks of staged barriers.',
          'Kids and rescues: supervised, calm, retreat always honored.',
          'Worrying behavior goes to professionals early, not late.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'clock',
        title: 'Timeline respected',
        items: [
          { highlight: '3-3-3 as the map', text: '— decompress, learn, belong.' },
          { highlight: 'Quiet first days', text: 'with sniff walks and zero visitors.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Bolt-proofed',
        items: [
          { highlight: 'Martingale + double-clip', text: 'harness from day one.' },
          { highlight: 'ID and chip', text: 'updated the day of adoption.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Introduced patiently',
        items: [
          { highlight: 'Neutral-ground dog meets', text: 'and staged cat protocols.' },
          { highlight: 'Professional help', text: 'sought early for the hard parts.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What should I buy before bringing a rescue dog home?',
        answer:
          'Escape-proof gear first — martingale collar, escape-resistant harness, short drag-line — plus an ID tag and the chip-transfer paperwork, the same food the rescue fed, a crate with washable bedding, and enzyme cleaner. The behavior kit matters more than the shopping: a quiet first week, a fenced or long-line contained world, and a certified trainer\'s number saved before you need it.',
      },
      {
        question: 'Why is my rescue dog acting differently after a few weeks?',
        answer:
          'Because that is the timeline — the shut-down or shelter-best behavior of week one is stress management, and weeks two-through-four are when routines settle, testing begins, and the real personality surfaces. The 3-3-3 guideline exists precisely for this moment. Behaviors that worry you get professional eyes early; the rest gets three months of schedule and grace.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Rescue-ready gear', description: 'Martingales, escape-resistant harnesses, and drag-lines — the bolt-proofing kit our team fits on adoption day, with rescues welcomed the way they deserve.' },
      { icon: 'tools', title: 'The decompression shelf', description: 'Long lines, washable crates, puzzle feeders, and the same-food continuity guidance that makes week one quiet.' },
      { icon: 'services', title: 'Salon patience included', description: 'First-groom visits on rescue time — short sessions, treats, no forcing — because a dog learning to trust the world deserves grooming that teaches it.' },
    ],
  },
};

/**
 * Nutrition and Health & Wellness pillar guides that previously fell through
 * to the grooming-salon fallback (vaccination schedules and breed-nutrition
 * pages were rendering coat-and-salon copy). Compact, honest, vet-adjacent
 * content — no invented schedules or doses; the veterinary relationship is
 * part of every page.
 */
export const NUTRITION_HEALTH_PROFILES: Record<string, BuyingGuideProfile> = {
  'puppy-vaccination-schedule': {
    heroTitle: 'Puppy Vaccination Schedule: Core & Non-Core',
    heroSubheadline:
      'How the puppy series works — why multiple visits, what core and non-core mean, and building the veterinary relationship that runs on schedule.',
    metaDescription:
      'Puppy vaccination guide: how the series and maternal-antibody timing work, core versus non-core vaccines, booster conversations, and the vet relationship from week one.',
    introSummary:
      'Puppy vaccinations arrive as a series of visits rather than a single shot, and the reason is immunology: maternal antibodies that protect early puppyhood also block vaccines, fading unpredictably over the first weeks — so the series doses at intervals to catch the window when the puppy\'s own immune system can respond. Your veterinarian builds the actual schedule; this guide explains how it works, what the core and lifestyle-dependent vaccines are, and how to be the client whose puppy arrives on time, every time.',
    sections: [
      {
        id: 'how-series-works',
        title: '1. Why a series instead of one shot',
        content:
          'Nursing puppies receive antibodies from their mother that shield them early — and those same antibodies neutralize vaccines given too soon. Because the protection fades at a different age for every puppy, the series repeats doses at intervals through the window, ensuring at least one lands when the puppy can respond. The last puppy dose timing matters: your veterinarian schedules it to close the risk gap, which is why finishing the series — not just starting it — is what protects.',
        tips: [
          'Maternal antibodies block early vaccines — that is why visits repeat.',
          'The series matters as a whole; the final doses close the risk gap.',
          'Your vet dates the series for your puppy — records build on it.',
        ],
      },
      {
        id: 'core-non-core',
        title: '2. Core and lifestyle-dependent vaccines',
        content:
          'Core vaccines protect against severe, widespread diseases: the distemper-hepatitis-parainfluenza-parvovirus combination for puppies and rabies as required by law and public health. Lifestyle-dependent vaccines depend on exposure: leptospirosis (water and wildlife contact — a real consideration around Mid-South streams and puddles), bordetella and canine influenza for daycare, boarding, and grooming settings, Lyme where ticks and travel warrant the conversation. Which of these belong on your puppy\'s schedule is a geography-and-lifestyle conversation with your veterinarian — ours ranks among the salon conversations we have most.',
        tips: [
          'Core: the DHPP combination and rabies — the universal baseline.',
          'Lepto, kennel cough, and flu follow lifestyle: daycare, boarding, grooming.',
          'The which-and-when belongs to your vet, guided by your puppy\'s real life.',
        ],
      },
      {
        id: 'vet-relationship',
        title: '3. The relationship the schedule rides on',
        content:
          'The vaccination series is where the veterinary relationship gets built: several visits in the first months, each doubling as exams, weight checks, deworming and parasite-prevention decisions, and the behavior questions that come with puppyhood. Use them — the puppy who knows the clinic as a treat-and-weighing place becomes the dog who arrives calm for the next decade. Keep your records complete and portable (daycares, groomers, and boarding facilities will ask), and keep the booster conversation annual: immunity durations vary by vaccine, titers exist for some diseases as an alternative some practices offer, and state rabies law sets its own cycle.',
        tips: [
          'Series visits double as exams, weight checks, and parasite decisions.',
          'Keep vaccination records portable — daycares, groomers, and kennels ask.',
          'Boosters and titers are annual conversations, not assumptions.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Protected by series',
        items: [
          { highlight: 'Every visit', text: 'in the series matters to the finish line.' },
          { highlight: 'Core plus lifestyle', text: 'vaccines shaped by your puppy\'s real exposure.' },
        ],
      },
      {
        icon: 'check',
        title: 'On schedule',
        items: [
          { highlight: 'Vet-dated series', text: 'with records kept complete and portable.' },
          { highlight: 'Annual boosters', text: 'as conversations with your practice.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Clinic as a good place',
        items: [
          { highlight: 'Treat-framed visits', text: 'that build a calm adult patient.' },
          { highlight: 'Grooming and daycare', text: 'ready when the series completes.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'When can my puppy meet other dogs and start classes?',
        answer:
          'The socialization window and the vaccination series overlap, which is why the guidance balances both: safe socialization happens with known, healthy, vaccinated dogs and clean environments before full series completion, while dog parks and unknown-dog ground wait until your veterinarian confirms the series has closed the risk gap. Quality puppy classes run vaccinated-puppy cohorts for exactly this reason — ask your vet for the local go-ahead.',
      },
      {
        question: 'Why do groomers and daycares require vaccination proof?',
        answer:
          'Because those settings concentrate dogs from many households — respiratory diseases like bordetella and canine influenza travel exactly where dogs share air and surfaces, and parvovirus survives on ground that unknown dogs have walked. The requirement protects every dog in the room, including yours; our salon\'s rabies verification follows the same public-health logic the veterinary clinics apply.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Vaccination-verified salon', description: 'Every dog in our grooming room is current on rabies per state public-health standards — the same standard your veterinary clinic keeps for its waiting room.' },
      { icon: 'tools', title: 'Records made easy', description: 'We help you keep vaccination records organized for every daycare, kennel, and grooming appointment that will ever ask for them.' },
      { icon: 'services', title: 'Puppy-ready from the start', description: 'Happy-visit introductions and handling practice between series appointments — the puppy who knows the salon grows into the dog who naps through grooms.' },
    ],
  },

  'kitten-vaccination-schedule': {
    heroTitle: 'Kitten Vaccination & Deworming Timeline',
    heroSubheadline:
      'The kitten series, the FIV/FeLV conversation, and the deworming routine that runs alongside — the first-months veterinary map.',
    metaDescription:
      'Kitten vaccination guide: the series timing, panleukopenia and respiratory cores, FeLV risk and testing, deworming alongside, and the spay/neuter timeline.',
    introSummary:
      'Kitten vaccinations follow the same immunological logic as the puppy series — maternal antibodies fade on their own schedule, so doses repeat through the window where the kitten\'s immune system can respond. The feline core vaccines protect against panleukopenia and the respiratory viruses, FeLV protection follows lifestyle and age, and deworming runs alongside the visits because most kittens arrive carrying parasites. Your veterinarian builds the actual timeline; this guide explains the pieces so the conversations land well.',
    sections: [
      {
        id: 'series-cores',
        title: '1. The series and the cores',
        content:
          'The core feline combination protects against panleukopenia — a severe and often fatal intestinal virus — and the feline herpes and calici viruses behind most upper-respiratory disease. Rabies is core by law and public health, indoor cats included. The series starts in kittenhood and repeats on your veterinarian\'s dating through the maternal-antibody window, with a final dose that closes the gap. FeLV — feline leukemia — is the lifestyle vaccine that behaves like a core for kittens: young cats are the most susceptible, and many practices recommend protecting all kittens while their future lifestyle is still unknown.',
        tips: [
          'Core: the panleukopenia-respiratory combination plus rabies — indoor cats too.',
          'FeLV is kitten-important regardless of planned lifestyle.',
          'The series finish matters most — the final doses close the gap.',
        ],
      },
      {
        id: 'testing-parasites',
        title: '2. Testing and the deworming that rides along',
        content:
          'New kittens get tested for feline immunodeficiency virus and feline leukemia — the retroviruses that change lifetime care planning — ideally before they meet household cats. Deworming runs alongside the vaccination visits because most kittens carry roundworms from nursing, and repeat treatments clear the stages as they mature; your veterinarian reads the fecal tests and dates the doses. Parasite prevention continues past kittenhood as a geography-and-household decision (fleas carry tapeworm, hunting adds risks), and the litter-box habit you establish now is also the health-monitoring habit — changes in the box are often the first medical signal cats give.',
        tips: [
          'FIV/FeLV testing before meeting household cats.',
          'Deworming repeats alongside the series — fecal tests date the doses.',
          'Litter-box monitoring is the cat\'s daily health report.',
        ],
      },
      {
        id: 'spay-neuter-and-visits',
        title: '3. Spay/neuter and making the clinic boring',
        content:
          'The spay/neuter conversation lands in the same first months — your veterinarian dates it to the kitten\'s development, and the appointment doubles as the permanent identification opportunity (microchip while anesthetized). The visits themselves are relationship-building: carriers that live open at home (the travel guide\'s furniture rule), treats at the clinic, handling that stays gentle and brief. Kittens who learn the clinic as a boring, bribed place become cats who arrive manageable — and every future emergency thanks the version of you that did that work.',
        tips: [
          'Spay/neuter appointment doubles as the microchip opportunity.',
          'Open-door carriers and treat-framed visits from the first month.',
          'Calm kitten patients become manageable adult cats.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Series completed',
        items: [
          { highlight: 'Cores and FeLV', text: 'on the vet-dated schedule.' },
          { highlight: 'Rabies by law', text: '— indoor cats included.' },
        ],
      },
      {
        icon: 'check',
        title: 'Tested and cleared',
        items: [
          { highlight: 'FIV/FeVL testing', text: 'before household introductions.' },
          { highlight: 'Deworming rounds', text: 'dated by the fecal results.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Clinic made boring',
        items: [
          { highlight: 'Carrier as furniture', text: 'and treats at every visit.' },
          { highlight: 'Spay/neuter visit', text: 'carrying the microchip along.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Do indoor kittens really need vaccinations?',
        answer:
          'Yes — rabies is law in most jurisdictions regardless of lifestyle, and indoor status is more permeable than it sounds: escapes, other animals in the household, foster arrivals, and the germs that ride in on shoes and hands. The respiratory viruses in the core combination travel readily. Your veterinarian shapes the schedule; the indoor-outdoor question shapes the FeLV and booster details.',
      },
      {
        question: 'Why is my kitten being dewormed without a positive test?',
        answer:
          'Because kitten roundworm carriage is the default rather than the exception — nursing transmits them, and fecal tests catch adults better than larvae. Treating empirically through kittenhood is the standard pediatric approach, with the fecal program confirming and adjusting. It is routine care, not a red flag.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Cat-tempered handling', description: 'Salon visits designed around feline reality — quiet appointments, towels over carriers, and groomers who move at cat speed.' },
      { icon: 'tools', title: 'Records kept with you', description: 'Vaccination and medical records organized for the groomings, boardings, and vet visits that will ask for them.' },
      { icon: 'services', title: 'Kitten introductions early', description: 'First-kitten-groom visits that teach handling as boredom — the lifetime gift a calm cat carries.' },
    ],
  },

  'adult-vaccination-schedule': {
    heroTitle: 'Adult Booster & Titer Testing Guide',
    heroSubheadline:
      'What adulthood vaccination looks like — booster intervals, the titer alternative for some diseases, and rabies on its legal cycle.',
    metaDescription:
      'Adult pet vaccination guide: booster intervals for core vaccines, titer testing as the alternative for some diseases, rabies law cycles, and lifestyle vaccine review.',
    introSummary:
      'Puppy and kitten series end; vaccination does not. Adult immunity to the core diseases lasts years in most animals — the modern conversation is about verified protection rather than automatic annual repetition: booster intervals tailored to the vaccine and the patient, titer testing available for several core diseases as proof of continuing immunity, rabies on the cycle state law sets, and the lifestyle vaccines re-reviewed as your pet\'s life changes. Your veterinarian runs this conversation; this guide frames it.',
    sections: [
      {
        id: 'boosters-titers',
        title: '1. Boosters and the titer alternative',
        content:
          'Core-vaccine immunity in adults commonly persists for multiple years, and modern practice reflects that: extended booster intervals for the distemper-parvo and feline core combinations, with many practices alternating components. Titer testing — a blood test measuring antibody levels — offers proof of continuing protection for several core diseases and has become a respectable alternative to automatic repetition for many patients; it is a decision made with your veterinarian, vaccine by vaccine. Rabies re-vaccination stays on the legal cycle your state defines, because public health, not only individual protection, is what the law is protecting.',
        tips: [
          'Adult core boosters run on extended intervals — vet-dated, not automatic.',
          'Titers verify continuing immunity for several core diseases.',
          'Rabies stays on the state\'s legal cycle, titer or no titer.',
        ],
      },
      {
        id: 'lifestyle-review',
        title: '2. The annual review that replaces repetition',
        content:
          'What the annual visit does best is review rather than repeat: which lifestyle vaccines still fit the life your pet actually lives — the new daycare enrollment, the camping trips, the senior health changes — and whether the lepto, bordetella, influenza, and Lyme decisions from three years ago still hold. Bring the questions; the good practices want them. Keep records current and portable (grooming salons among the askers), and treat the annual exam as the real product: vaccines are part of the visit, and the exam, weight trend, and labwork conversations are what catch the things vaccines cannot.',
        tips: [
          'Annual visits are reviews — lifestyles change and vaccines follow.',
          'Keep records portable; salons and kennels ask.',
          'The exam and labwork catch what vaccines cannot.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Protection verified',
        items: [
          { highlight: 'Boosters on intervals', text: 'vet-dated for the patient.' },
          { highlight: 'Titers where', text: 'they suit the diseases they cover.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Law honored',
        items: [
          { highlight: 'Rabies cycles', text: 'kept current per state law.' },
          { highlight: 'Records portable', text: 'for every facility that asks.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Annual exam as the product',
        items: [
          { highlight: 'Weight trends', text: 'and labwork conversations yearly.' },
          { highlight: 'Lifestyle review', text: 'reshaping the vaccine list honestly.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Are annual vaccinations really necessary?',
        answer:
          'Some are, some are not — the honest answer the titer era opened. Core immunity commonly persists years in adults, so many practices extend intervals and use titers to verify; rabies stays on its legal cycle, and lifestyle vaccines follow exposure. The annual visit remains essential either way — the exam and labwork are where adult medicine actually happens.',
      },
      {
        question: 'What is a vaccine titer?',
        answer:
          'A blood test measuring your pet\'s existing antibodies against a specific disease — a reasonable proxy for continuing protection for several core vaccines. A protective titer supports waiting; a low one supports boosting. It is a tool your veterinarian interprets, not a subscription to skip veterinary care.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Rabies-verified rooms', description: 'Grooming that checks what public health requires — every adult dog in our salon current on the legal rabies cycle.' },
      { icon: 'tools', title: 'Record-keeping partnership', description: 'We help keep vaccination and medical records organized so every appointment that asks has the answer ready.' },
      { icon: 'services', title: 'Senior-aware handling', description: 'As your pet\'s needs change with age, grooming adapts — shorter sessions, gentler tables, fear-free protocols throughout.' },
    ],
  },

  'why-groomers-require-rabies-proof': {
    heroTitle: 'Why Groomers Require Rabies Proof',
    heroSubheadline:
      'The public-health reason behind every salon\'s vaccination rule — state standards, salon safety, and what a valid certificate looks like.',
    metaDescription:
      'Why grooming salons require rabies proof: state veterinary public-health standards, shared-space safety, what counts as valid documentation, and how salons verify it.',
    introSummary:
      'Every legitimate grooming salon asks for rabies vaccination proof before the first appointment, and the reason is public health rather than paperwork love: rabies is uniformly fatal once symptoms begin, salons concentrate animals from many households, and the groomers handling mouths, faces, and muzzles are the humans in closest contact. This guide explains the standards behind the requirement, what valid documentation looks like, and how the verification conversation works in our own salon.',
    sections: [
      {
        id: 'public-health',
        title: '1. The public-health backbone',
        content:
          'State veterinary public-health standards set rabies vaccination requirements for dogs and cats over a few months of age, and facilities that handle animals — salons among them — operate inside that framework. The grooming room puts hands and faces next to every patient\'s mouth: brushing faces, trimming around muzzles, drying heads. A bite in that setting is an exposure event, and the vaccination status of every animal in the building determines what happens next for the humans involved. The requirement is how a salon protects its staff, its clients\' pets, and the public health chain all at once.',
        tips: [
          'State standards set the vaccination age and cycle — salons operate inside them.',
          'Grooming puts human hands and faces at every patient\'s mouth.',
          'The rule protects staff, the other pets, and the public chain.',
        ],
      },
      {
        id: 'valid-proof',
        title: '2. What valid proof looks like',
        content:
          'Valid documentation is the vaccination certificate from the administering veterinary clinic — the rabies tag alone is not proof, because tags carry no date-to-cycle data a salon can verify. The certificate shows the animal, the vaccine lot and date, the duration of immunity, and the administering clinic; a photo or copy in your phone serves at most salons, ours included. Expired certificates get renewed before the appointment rather than after, and new puppies and kittens get their first groomings scheduled to their series timeline with the clinic\'s documentation arriving alongside.',
        tips: [
          'The certificate is the proof — the tag alone is not.',
          'A phone photo of the certificate satisfies most salons, ours included.',
          'Expiring soon? Renew before the appointment, not after.',
        ],
      },
      {
        id: 'our-practice',
        title: '3. How verification works here',
        content:
          'Our salon verifies rabies status at booking and at the first visit, keeps the expiration dates in each pet\'s record, and flags renewals as they approach — the same record-keeping discipline the veterinary clinics model. We hold the same line every reputable facility holds: no current certificate, no groom, with help getting the documentation rather than judgment about the gap. The policy is one strand of the safety culture that also runs our sterilization, our low-stress handling, and our happy-visit introductions for nervous pets.',
        tips: [
          'Verified at booking, tracked in each pet\'s record, flagged at renewal.',
          'No current certificate means no groom — with help, not judgment.',
          'The same safety culture runs sterilization and handling protocols.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Public health held',
        items: [
          { highlight: 'Fatal-disease standard', text: 'behind the rule every salon shares.' },
          { highlight: 'Verified rooms', text: '— staff, pets, and community protected.' },
        ],
      },
      {
        icon: 'check',
        title: 'Documentation easy',
        items: [
          { highlight: 'Certificate photos', text: 'accepted, expiration tracked for you.' },
          { highlight: 'Renewal flags', text: 'before appointments, never after.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Safety as culture',
        items: [
          { highlight: 'Sterilization discipline', text: 'and low-stress handling throughout.' },
          { highlight: 'Happy visits', text: 'for the nervous ones, every time.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why does my groomer need my indoor cat\'s rabies proof?',
        answer:
          'Because groomers handle cat mouths and faces closely, because bites from unvaccinated animals trigger a genuinely serious public-health response for the humans involved, and because state standards apply to cats as well as dogs regardless of indoor status. The certificate protects your cat\'s groomer, the salon, and the chain of people around an unlikely-but-fatal disease.',
      },
      {
        question: 'What if my pet\'s rabies vaccine expired?',
        answer:
          'Renew with your veterinarian before the grooming appointment — most salons, ours included, cannot schedule without current documentation, and the renewal visit is usually quick. Book the veterinary renewal first, send us the updated certificate, and we hold your grooming slot for the week it takes.',
      },
    ],
    heroImageUrl: GROOMING_HERO,
    heroImageAlt: GROOMING_HERO_ALT,
    author: GROOMER_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Verification as care', description: 'Rabies status checked at booking, tracked in every pet\'s record, and renewed with help rather than lectures.' },
      { icon: 'tools', title: 'Documentation made simple', description: 'Phone-photo certificates accepted and expiration dates flagged so renewals never surprise you.' },
      { icon: 'services', title: 'The safest hands in Memphis', description: 'The same public-health discipline that runs our sterilization and fear-free protocols runs our vaccination verification.' },
    ],
  },

  'dental-ear-eye-basics': {
    heroTitle: 'Dental, Ear & Eye Prevention Basics',
    heroSubheadline:
      'The three daily-prevention zones — brushing the standard, weekly ear checks, and the eye symptoms that skip every shelf — prevention as habit.',
    metaDescription:
      'Pet preventative care basics: daily tooth brushing as the dental standard, weekly ear checks and cotton-ball cleaning, and the eye changes that mean same-day veterinary care.',
    introSummary:
      'Three body zones generate most preventable pet discomfort between veterinary visits: teeth, ears, and eyes. All three reward the same strategy — a small habit that catches changes early and a clear line where the veterinarian takes over. The dental, ear, and eye guides in this library carry each zone in depth; this overview is the prevention stack in one place, because the three habits take about ten minutes a week and outrank most products on any shelf.',
    sections: [
      {
        id: 'three-zones',
        title: '1. Teeth: brushing as the standard',
        content:
          'Dental disease reaches most pets by midlife, and daily brushing with pet toothpaste is the standard every other product measures against — the mechanical scrub that removes plaque before it mineralizes into tartar. The dental guide covers the technique and the VOHC-accepted assist products; the habit is the headline. Start with seconds-long introductions, build to the thirty-second daily brush, and count chew calories in the daily budget. Persistent bad breath, red gums, or eating changes are exam signals, and the professional cleanings that follow happen under anesthesia where the below-gumline disease actually lives.',
        tips: [
          'Daily brushing with pet paste — seconds introduced, habit built.',
          'VOHC-accepted chews as assists, calories counted.',
          'Breath, gums, and eating changes are exam signals.',
        ],
      },
      {
        id: 'ears-eyes',
        title: '2. Ears and eyes: the weekly minute',
        content:
          'Ears want a weekly one-minute look-and-sniff: clean when dirty with a vet-endorsed solution and cotton balls, dry after swims, and treat odor, head-shaking, and pain as the infection line the cleaner cannot cross. Eyes want the daily glance that knows normal: the symptoms that mean same-day care are squinting, cloudiness, discharge changes, sudden redness, and any difference between the two eyes — eyes change faster than shipping times, and the eye guide covers the red flags in detail. Both habits run on the same engine: knowing your pet\'s normal well enough to notice when it moves.',
        tips: [
          'Weekly ear checks; cotton balls only, never swabs.',
          'Odor and head-shaking are the vet line, not the cleaner\'s.',
          'Squinting, cloudiness, or eye-asymmetry: same-day appointments.',
        ],
      },
      {
        id: 'the-stack',
        title: '3. The prevention stack',
        content:
          'Stacked, the habits are modest: a daily tooth brushing, a weekly ear check and eye glance, and the standing rule that persistent or sudden changes are appointments rather than purchases. The veterinary relationship completes it — annual exams with the dental and labwork conversations, vaccinations on the vet-dated schedule, and the parasite prevention your geography calls for. Prevention is unglamorous by design; it is also the cheapest and kindest version of every one of these stories, and it is entirely built from minutes.',
        tips: [
          'Minutes daily and weekly — the whole prevention stack.',
          'Persistent changes are appointments, not shelf purchases.',
          'Annual exams complete what home habits cannot.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Habits over products',
        items: [
          { highlight: 'Daily brushing', text: 'and the weekly ear-eye minute.' },
          { highlight: 'Knowing normal', text: 'so changes announce themselves.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Lines honored',
        items: [
          { highlight: 'Infection signs', text: 'are prescriptions, not cleaners.' },
          { highlight: 'Eye changes', text: 'move same-day, every time.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Vet partnership',
        items: [
          { highlight: 'Annual exams', text: 'with the dental and labwork conversations.' },
          { highlight: 'Prevention as minutes', text: '— the cheapest kindness there is.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I prevent ear infections in my floppy-eared dog?',
        answer:
          'The triad: dry ears after swims and baths, weekly checks with cleaning only when dirty, and the immediate vet visit when odor, shaking, or pain appear — infections need prescriptions. Floppy ears trap moisture by design, so the drying habit carries most of the prevention load; the ear care guide covers the products and technique.',
      },
      {
        question: 'What daily care actually prevents dental disease?',
        answer:
          'Brushing — the mechanical standard that removes plaque before it hardens. Chews and VOHC-accepted products assist; nothing replaces the brush. The dental guide covers technique, introductions, and the professional-cleaning piece where the below-gumline disease lives.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Prevention-minded salon', description: 'Groomers who check ears and eyes at every appointment and flag what belongs to your veterinarian — prevention with extra eyes on it.' },
      { icon: 'tools', title: 'The daily-habit shelf', description: 'Pet toothpaste, brushes, vet-endorsed ear solutions, and saline — the small kit the prevention stack actually needs.' },
      { icon: 'services', title: 'Handling practice included', description: 'Salon visits that double as mouth and ear handling practice, so your pet arrives at the vet already bored by it.' },
    ],
  },

  'itchy-skin-hot-spots': {
    heroTitle: 'Itchy Skin, Yeast & Hot Spot Remedies',
    heroSubheadline:
      'Why pets itch, what soothes the mild days, and the red-flag presentations that skip every shelf and go straight to the clinic.',
    metaDescription:
      'Pet itching guide: flea and allergy causes, yeast and hot-spot basics, honest soothing products for mild cases, and the symptoms that mean immediate veterinary care.',
    introSummary:
      'Itching is the most common skin complaint in pets and the category where honest framing matters most: scratching is a symptom with a long cause list — fleas, environmental and food allergies, yeast and bacterial infections, dryness — and products soothe symptoms while diagnoses treat causes. The itch-remedies guide in this library covers the product shelf; this health-guide framing covers the map — why it happens, what the mild days can use, and the presentations that are the veterinarian\'s immediately.',
    sections: [
      {
        id: 'cause-map',
        title: '1. The cause map',
        content:
          'Fleas lead the list — a single bite can trigger intense reaction in allergic pets, and the first response to any sudden itching is a flea comb and prevention audit. Environmental allergies produce seasonal scratching, paw-licking, and face-rubbing, often worsening with age. Food reactions itch year-round, classically at paws and ears, and require proper elimination trials rather than guesswork. Infections — yeast and bacteria — thrive in warm folds, moist ears, and wounded skin, and they need prescription treatment. The map matters because the treatments diverge completely and the same scratching can mean any of it.',
        tips: [
          'Flea audit first — the most common cause hides in plain sight.',
          'Seasonal patterns suggest environmental; year-round suggests food.',
          'Moist folds and odorous ears point to infection — vet territory.',
        ],
      },
      {
        id: 'hot-spots-yeast',
        title: '2. Hot spots and yeast, honestly',
        content:
          'Hot spots — the raw, weeping patches pets lick and scratch into existence — can appear within hours in warm weather, driven by moisture, thick coats, and the itch-scratch cycle itself; the urgent ones are the veterinary ones, because infected skin needs real treatment and the cone that ends the cycle. Yeast infections announce themselves by smell and location — ears, paws, folds — and respond to prescription therapy, not to the soothing shelf. Both conditions reward the same early habits: drying after swims, brushing out thick coats before warm weather, and treating the first sign of itch rather than the established wound.',
        tips: [
          'Hot spots mature in hours — same-day vet for raw, weeping patches.',
          'Yeast announces by smell and location — prescription territory.',
          'Drying and coat maintenance prevent most of both.',
        ],
      },
      {
        id: 'red-flags-relief',
        title: '3. The soothing shelf and the red flags',
        content:
          'For mild, transient itching, the shelf genuinely helps: colloidal oatmeal soaks, soothing hot-spot sprays, omega-3 support for the skin barrier, and consistent flea prevention — the itch-remedies guide covers each in depth. The red flags that skip the shelf: open sores, spreading hair loss, skin turning black or thickened, odor, facial swelling (an emergency), head-shaking with ear smell, night-waking itch, and any itching paired with seeming unwell. Those are diagnosis territory. The general rule that closes the topic: products soothe, veterinarians diagnose — and anything persistent, intense, or spreading is an appointment, not a purchase.',
        tips: [
          'Mild and transient: the soothing shelf genuinely helps.',
          'Sores, swelling, odor, and night-waking itch: the clinic.',
          'Soothe the symptom, diagnose the cause — both halves matter.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Causes mapped',
        items: [
          { highlight: 'Flea audit first', text: '— always, before the shelf.' },
          { highlight: 'Patterns read', text: 'seasonal, year-round, or location-driven.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Red flags honored',
        items: [
          { highlight: 'Raw and spreading', text: 'means same-day appointments.' },
          { highlight: 'Facial swelling', text: 'is emergency care, full stop.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Sothing honestly',
        items: [
          { highlight: 'Oatmeal and omega-3s', text: 'for the mild days.' },
          { highlight: 'Diagnosis alongside', text: '— the shelf never replaces it.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What are hot spots and how urgent are they?',
        answer:
          'Acute moist dermatitis — raw, weeping, rapidly growing patches that pets lick and scratch into existence, often within hours in warm, moist weather. They are urgent: infected skin needs veterinary treatment and the itch-scratch cycle usually needs an e-collar to break. The clinic same-day; the shelf is for prevention and the mild itches that never become hot spots.',
      },
      {
        question: 'Why does my dog lick his paws all the time?',
        answer:
          'Paw-licking is the classic allergy signature — environmental allergies showing at the feet, food reactions doing the same, with yeast and discomfort between the toes joining once the licking starts. Occasional licking is grooming; licking to reddened, damp, or discolored paws is a veterinary conversation about the cause, not a shelf purchase.',
      },
    ],
    heroImageUrl: VET_CAT_HERO,
    heroImageAlt: VET_CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Skin-aware grooming', description: 'Groomers who know the difference between a tangle and a hot spot, dry ears and coats thoroughly, and flag what belongs to your vet.' },
      { icon: 'tools', title: 'The soothing shelf, honestly', description: 'Oatmeal products, omega-3 support, and vet-endorsed preventatives — with the honest line where the clinic takes over.' },
      { icon: 'services', title: 'Coat maintenance as prevention', description: 'Regular grooming that dries what moisture starts — thick coats, floppy ears, and allergy skins maintained before the itch begins.' },
    ],
  },

  'vet-vs-groomer-who-handles-what': {
    heroTitle: 'Vet vs Groomer: Who Handles What',
    heroSubheadline:
      'Two professions, one pet — the honest division of labor between veterinary medicine and professional grooming, and where they hand off.',
    metaDescription:
      'Vet versus groomer scope guide: what grooming handles (coat, nails, early detection), what belongs to veterinary medicine (diagnosis, treatment, prescriptions), and the handoffs.',
    introSummary:
      'Veterinarians and groomers serve the same animals from different sides: medicine diagnoses and treats; grooming maintains coats, nails, and skin surfaces — and often spots what medicine needs to see. The division matters to owners because the failure modes run both directions: medical problems treated as grooming problems get delayed, and grooming needs routed to clinics get declined. This guide draws the honest line and covers the handoffs — the best version of pet care is the two professions working the same animal together.',
    sections: [
      {
        id: 'the-line',
        title: '1. The honest division',
        content:
          'Grooming owns maintenance: brushing, bathing, haircuts, nail trimming, ear cleaning of healthy ears, and the coat and skin care the category guides in this library cover. Veterinary medicine owns diagnosis and treatment: infections, parasites, allergies, pain, lumps, and everything a prescription touches. The overlap zone is where the two professions meet — skin conditions show in coats before anywhere else, ear infections hide under hair, masses hide under mats, and lameness changes how a dog stands on the table. A good groomer\'s scope includes noticing and referring; it never includes diagnosing or treating.',
        tips: [
          'Grooming maintains surfaces; medicine diagnoses and treats.',
          'Noticing and referring is the groomer\'s medical role — and it matters.',
          'Mats, ears, lumps, and limps: surfaced by groomers, owned by vets.',
        ],
      },
      {
        id: 'handoffs',
        title: '2. The handoffs that work',
        content:
          'The groomer-to-vet handoff: the lump found under a mat, the ear odor that arrived with the doodle, the skin that changed since last visit, the dog whose grooming posture went stiff — written down, handed to the owner, and booked. The vet-to-groomer handoff: the medicated shampoo protocol that needs coat-length cooperation, the post-surgery shave the clinic requests, the arthritis patient whose grooming cadence and table handling need adjusting. Shaving a matted coat reveals skin the clinic needs to see; prescribing treatment changes how the salon approaches the coat. The two records talking to each other is the version of pet care worth building.',
        tips: [
          'Groomer findings written and handed to the owner, then booked.',
          'Vet protocols shared with the salon change the grooming approach.',
          'Post-surgery and senior patients: the two records talking.',
        ],
      },
      {
        id: 'when-which',
        title: '3. When to call which',
        content:
          'Call the groomer for: matted coats, overgrown nails, dirty or odor-full coat, breed-pattern cuts, anal gland expression where state scope and salon policy allow, and the maintenance rhythm that keeps coats healthy. Call the veterinarian for: any symptom — itching with hair loss, ear odor, limping, appetite or behavior change — plus everything diagnostic, prescription, and emergency. The gray-zone rule: if the word "infection," "pain," or "lump" is anywhere in your description, it starts with the vet and returns to the groomer on instructions; if the words are "matted," "long," or "dirty," it is grooming\'s to own.',
        tips: [
          'Groomer: mats, nails, patterns, maintenance rhythm.',
          'Vet: symptoms, diagnosis, prescriptions, emergencies.',
          'Infection, pain, or lump in the sentence means the vet first.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Scope respected',
        items: [
          { highlight: 'Maintenance at the salon', text: '— coats, nails, healthy ears.' },
          { highlight: 'Medicine at the clinic', text: '— diagnosis, treatment, prescriptions.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Handoffs working',
        items: [
          { highlight: 'Findings referred', text: 'from under the mats to the exam room.' },
          { highlight: 'Protocols shared', text: 'from the clinic to the grooming table.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Pet in the middle, served',
        items: [
          { highlight: 'Two professions', text: 'working the same animal together.' },
          { highlight: 'Owner as the relay', text: '— the records that talk to each other.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can a groomer express my dog\'s anal glands?',
        answer:
          'In many places, external expression is within grooming scope and salons offer it; internal expression and anything infected, impacted, or painful is veterinary. The honest split: routine and external at the salon, any sign of discomfort, swelling, or scooter-worsening at the clinic. Our salon follows state scope and refers everything medical.',
      },
      {
        question: 'My groomer found a lump. What now?',
        answer:
          'Veterinary appointment — lumps are diagnosis territory, and the groomer\'s finding is the referral, not the verdict. Many are benign; some are not; the exam and the needle are what tell them apart. Then share the outcome with your groomer, because the coat and future handling both adjust.',
      },
    ],
    heroImageUrl: GROOMING_HERO,
    heroImageAlt: GROOMING_HERO_ALT,
    author: GROOMER_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'A salon that knows its scope', description: 'Coat, nails, and skin maintenance done expertly — and every lump, odor, and change written down and referred to the clinic that owns it.' },
      { icon: 'tools', title: 'Records that travel', description: 'Grooming notes your veterinarian will actually want at the exam — findings dated, described, and handed to you.' },
      { icon: 'services', title: 'Veterinary partnership locally', description: 'Working relationships with Memphis-area clinics — the handoffs that make two professions serve one pet well.' },
    ],
  },

  'french-bulldog-nutrition': {
    heroTitle: 'French Bulldog Nutrition & Anti-Gas Feeding',
    heroSubheadline:
      'Feeding the flat-faced middleweight — weight discipline, slow-fed meals against the gulp, and the sensitive-stomach conversation.',
    metaDescription:
      'French Bulldog nutrition guide: weight management for a breed that gains easily, slow feeder bowls against gulping and air, sensitive stomach management, and vet partnership.',
    introSummary:
      'French Bulldogs are a middleweight breed with heavyweight feeding challenges: they gain weight easily on modest calories, they gulp food and air with enthusiasm that their digestion pays for, their skin and stomach sensitivities are breed-famous, and their airway anatomy makes every extra pound meaningful. Feeding a frenchie well is less about exotic foods than about discipline — measured portions, paced meals, limited-ingredient choices where sensitivities appear, and an honest veterinary partnership for the breed\'s skin and digestion conversations. This guide frames the approach.',
    sections: [
      {
        id: 'weight-airways',
        title: '1. Weight discipline and the airway reality',
        content:
          'Brachycephalic — flat-faced — anatomy means a frenchie\'s airway works harder for every breath, and body weight is the variable that turns comfortable breathing into effortful breathing. The feeding answer is unglamorous: measured portions from a marked cup or scale, honest treat counting inside the roughly-ten-percent guideline, and body-condition checks rather than bowl-empty checks. A frenchie in ideal condition shows a waist and palpable ribs under a thin fat layer — your veterinarian\'s body-condition scoring at each visit is the calibration that keeps the trend honest.',
        tips: [
          'Measured cups or a kitchen scale — eyeball portions drift upward.',
          'Treats counted inside the daily budget, always.',
          'Waist and palpable ribs: the home body-condition check.',
        ],
      },
      {
        id: 'pacing-gas',
        title: '2. Pacing meals against the gulp',
        content:
          'The classic frenchie meal is inhaled, and swallowed air — aerophagia — is behind much of the breed\'s gas reputation. Slow feeder bowls with maze geometry pace the eating (the slow-feeder guide in this library covers choosing one), smaller and more frequent meals reduce both the gulp and the load, and a flat-faced feeding setup matters too: shallow, wide bowls that let the face eat without pressing. Food choices for sensitive stomachs run the honest route — limited-ingredient and single-protein options introduced one at a time, with persistent gas, soft stools, or vomiting as the veterinarian conversations they are, since the breed carries real GI sensitivities worth ruling out rather than masking.',
        tips: [
          'Slow feeder plus smaller, more frequent meals.',
          'Shallow wide bowls suit flat faces.',
          'Persistent GI signs are vet visits, not food-switch roulette.',
        ],
      },
      {
        id: 'skin-food',
        title: '3. Food allergy and the skin conversation',
        content:
          'Food reactions in frenchies typically show as skin and ear trouble — itchy feet, recurrent ear issues, facial irritation — and the diagnostic route is a proper elimination trial run with your veterinarian, not label-guessing. Grain-free is a formulation choice rather than a fix (the breed\'s issues are more often protein-driven), and any diet change runs the gradual seven-to-ten-day transition the digestive guide covers. Keep the veterinary dermatology relationship warm in this breed: the skin and ear pattern that recurs every few months is a diagnosis waiting to be made, and feeding is one of the levers the diagnosis finally aims.',
        tips: [
          'Skin and ear patterns get elimination trials, not guesses.',
          'Protein sources matter more than the grain conversation.',
          'Recurrent every-few-months issues are diagnoses pending.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Weight kept honest',
        items: [
          { highlight: 'Measured portions', text: 'and counted treats, daily.' },
          { highlight: 'Body-condition checks', text: 'calibrated at every vet visit.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Meals paced',
        items: [
          { highlight: 'Maze feeders', text: 'against the air-swallowing gulp.' },
          { highlight: 'Small and frequent', text: 'over one heroic bowl.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Vet partnership warm',
        items: [
          { highlight: 'GI signs investigated', text: 'rather than masked.' },
          { highlight: 'Skin patterns', text: 'diagnosed with elimination trials.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why is my French Bulldog so gassy?',
        answer:
          'Aerophagia — swallowed air from enthusiastic gulping — drives much of it, which is why slow feeders and smaller meals genuinely help; diet composition contributes the rest, and persistent gas alongside soft stools or vomiting deserves veterinary attention in a breed with real GI sensitivities. Pacing first, food-trial second, diagnosis where signs persist.',
      },
      {
        question: 'How much should I feed my French Bulldog?',
        answer:
          'Start from the feeding guide on your specific food, weigh portions rather than scooping, and calibrate to the body condition your veterinarian scores — frenchies carry weight easily on modest calories, so the trend matters more than the label. Treats count inside the roughly-ten-percent guideline, and the slow-feeder pacing is the companion habit.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Breed-aware shelf', description: 'Slow feeders, shallow flat-face bowls, and limited-ingredient options — the frenchie feeding kit Memphis keeps asking for.' },
      { icon: 'tools', title: 'Measured-portion tools', description: 'Marked scoops, kitchen scales, and treat-counting guidance that keep a gain-prone breed honest.' },
      { icon: 'services', title: 'Grooming for flat faces', description: 'Facial-fold care and fear-free handling for the breed that needs both — salon visits that respect frenchie anatomy.' },
    ],
  },

  'golden-retriever-nutrition': {
    heroTitle: 'Golden Retriever Nutrition: Cardiac & Joint Care',
    heroSubheadline:
      'Feeding the breed that runs on its heart and hips — weight discipline for joints, the DCM diet conversation, and life-stage feeding.',
    metaDescription:
      'Golden Retriever nutrition guide: weight management for joint protection, diet-associated heart disease awareness and veterinary conversations, and puppy-to-senior feeding.',
    introSummary:
      'Golden Retrievers are an active, heart-forward breed with two nutrition-relevant themes: joints that feel every extra pound across a large frame, and a breed-level conversation about diet-associated cardiomyopathy that made food selection a veterinary topic rather than a shelf decision. Feeding a golden well is measured portions for the joints, an informed diet conversation with your veterinarian for the heart, and life-stage adjustments that keep a golden\'s fueling matched to its actual activity — which famously declines from athletic puppy to professional couch senior.',
    sections: [
      {
        id: 'joints-weight',
        title: '1. Joints and the weight discipline',
        content:
          'A large active frame means golden joints carry real loads — and body weight is the multiplier owners control. The hip-and-joint guide in this library covers the support shelf; the feeding side is discipline: measured portions, treat budgeting, and body-condition honesty against the breed\'s famous food enthusiasm. Goldens gain quietly — the slow creep from athletic to overweight happens a pound a season — and the veterinary body-condition score at each visit is the trend line that catches it early, when it is a feeding correction rather than a weight program.',
        tips: [
          'Measured portions against famous golden food enthusiasm.',
          'Pound-a-season creep caught by body-condition scoring.',
          'Joint support and weight discipline work as one plan.',
        ],
      },
      {
        id: 'heart-conversation',
        title: '2. The heart conversation',
        content:
          'Diet-associated dilated cardiomyopathy — the DCM investigation connecting certain diet patterns to heart disease in dogs, golden retrievers prominently among the reported breeds — changed how food should be chosen: as a veterinary conversation rather than a shelf impulse. The practical guidance from the cardiology community: feed diets from established manufacturers with veterinary-nutrition teams and published research behind their formulations, bring your current food to appointments, and know the DCM warning signs your vet watches for — exercise intolerance, coughing, breathing changes, fainting. The topic evolves; your veterinarian holds the current read, and the breed\'s regular exams are where it belongs.',
        tips: [
          'Food chosen as a vet conversation, post-DCM-investigation.',
          'Established manufacturers with real nutrition teams behind formulas.',
          'Coughing, exercise intolerance, fainting: the signs that are appointments.',
        ],
      },
      {
        id: 'life-stage',
        title: '3. Life-stage fueling',
        content:
          'Golden puppies need large-breed growth control — the puppy diet conversation that moderates calcium and growth pace for skeletal development, because rapid growth is the enemy of large-breed joints. Adults run on activity-matched portions that flex with the seasons of a golden\'s life: the training year, the trail years, the slower ones. Seniors shift toward joint-support nutrients (the omega-3 conversation the joint guide covers), and the labwork-and-diet conversations that annual visits host catch what age changes quietly. Feeding the breed across a decade-plus means adjusting rather than setting-and-forgetting.',
        tips: [
          'Large-breed puppy formulas for controlled skeletal growth.',
          'Adult portions flex with real activity, season to season.',
          'Senior diets and omega-3s with the vet\'s labwork alongside.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Heart-informed food',
        items: [
          { highlight: 'Veterinary conversation', text: 'driving the diet choice, post-DCM.' },
          { highlight: 'Established formulations', text: 'with nutrition teams behind them.' },
        ],
      },
      {
        icon: 'check',
        title: 'Joints spared',
        items: [
          { highlight: 'Measured portions', text: 'multiplying less load through hips.' },
          { highlight: 'Trend caught early', text: 'at every body-condition score.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Life-stage matched',
        items: [
          { highlight: 'Growth control', text: 'in the puppy years.' },
          { highlight: 'Senior support', text: 'with omega-3s and labwork.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I worry about DCM in my Golden Retriever?',
        answer:
          'Know the conversation rather than the panic: diet-associated dilated cardiomyopathy has been reported prominently in goldens, the investigation continues, and the cardiology community\'s practical guidance is choosing established-manufacturer diets and keeping the topic in your veterinary visits. Warning signs — exercise intolerance, coughing, breathing changes, fainting — are appointments immediately. The regular exam is where a golden\'s heart gets tracked.',
      },
      {
        question: 'What should a Golden Retriever puppy eat?',
        answer:
          'A large-breed growth formula — the puppy diets that control calcium and growth pace, because fast skeletal growth works against large-breed joints for life. Feed the puppy-specific feeding guide, transition to adult food on your veterinarian\'s timeline rather than the bag\'s marketing, and keep treats inside the budget from the start of a famously food-motivated life.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Large-breed shelf', description: 'Growth-controlled puppy formulas, joint-support lines, and measured-portion tools for the biggest dogs Memphis families raise.' },
      { icon: 'tools', title: 'Slow-feeder and bowl kit', description: 'Maze bowls and raised options for deep chests, plus the scales and scoops that keep enthusiasm honest.' },
      { icon: 'services', title: 'Breed-coat grooming', description: 'The double-coat deshedding and bath cadence goldens need — brushed, dried, and thinned by groomers who know the coat.' },
    ],
  },

  'german-shepherd-nutrition': {
    heroTitle: 'German Shepherd Nutrition & Gut Health',
    heroSubheadline:
      'Fueling the deep-chested athlete — sensitive-GI management, the bloat-aware feeding pattern, and joint support for a working frame.',
    metaDescription:
      'German Shepherd nutrition guide: sensitive stomach management, bloat-aware meal timing for deep chests, large-breed joint support, and digestive probiotics used honestly.',
    introSummary:
      'German Shepherds are deep-chested athletic dogs with famously opinionated digestive systems — a combination that makes feeding pattern matter as much as food choice. The breed leans sensitive-GI, carries deep-chested bloat risk that meal timing and pacing can respect, and runs a large working frame whose joints deserve lifelong support. Feeding a shepherd well is gradual transitions, paced meals, limited-ingredient choices where sensitivities surface, and a veterinary partnership for the GI conversations this breed generates.',
    sections: [
      {
        id: 'sensitive-gi',
        title: '1. The sensitive-GI reality',
        content:
          'Shepherd digestion runs sensitive — soft stools and food reactions are breed-legend, and the management is method rather than mystery: one food change at a time, seven-to-ten-day transitions, and single-protein or limited-ingredient diets when the pattern points at ingredients. Probiotics formulated for dogs earn their place through the transitions and stress windows the digestive guide covers. The line that matters: persistent diarrhea, recurrent vomiting, or weight loss with appetite are veterinary conversations — the breed carries real GI conditions worth diagnosing rather than rotating foods forever.',
        tips: [
          'One change at a time, transitioned gradually.',
          'Limited-ingredient when the pattern points at food.',
          'Persistent GI signs get diagnosed, not food-rotated.',
        ],
      },
      {
        id: 'bloat-pattern',
        title: '2. Deep-chested feeding pattern',
        content:
          'GDV — bloat with stomach torsion — is the deep-chested emergency, and feeding pattern is one of the modifiable factors: multiple smaller meals rather than one huge one, paced eating via slow feeders against the gulp, calm time around meals rather than hard exercise immediately before or after, and water available rather than gulped by the bowlful after eating. The genetic and anatomic risks stay regardless — know the emergency signs (unproductive retching, distending abdomen, restlessness) and treat them as minutes-matter veterinary emergencies. Have the bloat conversation with your veterinarian for any deep-chested breed; it ends in a plan everyone in the household knows.',
        tips: [
          'Multiple smaller meals; no hard exercise around mealtime.',
          'Slow feeders against the gulp, steady water rather than floods.',
          'Retching plus distending belly: the emergency pattern to know cold.',
        ],
      },
      {
        id: 'joints-frame',
        title: '3. The working frame and its joints',
        content:
          'A large athletic frame asks for the large-breed care pattern: growth-controlled puppy formulas for the skeletal years, adult portions matched to actual workload — the difference between a sport shepherd and a security-patrol-of-the-couch shepherd is real calories — and joint support entering the conversation at the first stiffness, per the hip-and-joint guide\'s diagnosis-first framing. Weight discipline carries the joints here as it does for every large breed, and the annual exam\'s labwork and orthopedic conversation is where the senior plan gets built before the senior years ask for it.',
        tips: [
          'Growth control in puppyhood; workload-matched adult portions.',
          'Joint support at first stiffness, diagnosis alongside.',
          'Weight as the joints\' daily multiplier, all life long.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Bloat-aware pattern',
        items: [
          { highlight: 'Smaller paced meals', text: 'with calm around mealtime.' },
          { highlight: 'Emergency signs', text: 'known cold by the whole household.' },
        ],
      },
      {
        icon: 'check',
        title: 'GI managed honestly',
        items: [
          { highlight: 'Gradual transitions', text: 'and single-suspect changes.' },
          { highlight: 'Diagnosis line', text: 'for persistent signs.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Frame supported',
        items: [
          { highlight: 'Growth control', text: 'then workload-matched fuel.' },
          { highlight: 'Joint plan early', text: 'with the vet\'s orthopedic eye.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why does my German Shepherd have soft stools so often?',
        answer:
          'Sensitive digestion is genuinely breed-common — but "common" is not "fine to ignore forever": methodical food management helps many, and persistent softness, recurrent vomiting, or weight changes deserve veterinary diagnosis, because the breed also carries real GI conditions that look identical from the outside. Manage the pattern, diagnose what persists.',
      },
      {
        question: 'How can I reduce bloat risk when feeding?',
        answer:
          'Respect the modifiable factors: multiple smaller meals instead of one giant feeding, slow-paced eating, calm before and after meals rather than hard exercise around them, and steady water access. Then know the emergency signs — unproductive retching with a distending, tight abdomen — as a minutes-matter crisis, and have the full bloat conversation with your veterinarian, including the preventive options some deep-chested dogs discuss.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Deep-chest feeding kit', description: 'Slow feeders, measured scoops, and multiple-meal bowl setups for the breed where meal pattern is health care.' },
      { icon: 'tools', title: 'Limited-ingredient options', description: 'Single-protein and gentle formulations for the GI pattern shepherds carry — changed one at a time, honestly.' },
      { icon: 'services', title: 'Double-coat deshedding', description: 'The undercoat grooming shepherds shed by the season — brushed, dried, and managed by groomers built for volume.' },
    ],
  },

  'poodle-nutrition': {
    heroTitle: 'Poodle Nutrition & Tear Stain Support',
    heroSubheadline:
      'Feeding the long-lived clever breed — weight for the knees, coat nutrition, and the tear-stain conversation that diet touches.',
    metaDescription:
      'Poodle nutrition guide: weight management for toy knees and standard joints, omega coat support, tear-stain diet conversations, and feeding long-lived clever breeds.',
    introSummary:
      'Poodles span toy to standard, all of them long-lived and clever, and the nutrition conversations scale with the size: weight discipline protecting toy knees and standard joints, omega-3 support for the famous coat, the diet-adjacent tear-stain topic for light-coated faces, and mental energy that food puzzles help spend. Feeding a poodle well is measured portions for the frame, quality nutrition for the coat, and the veterinary conversations for the breed\'s long list of well-monitored years.',
    sections: [
      {
        id: 'size-span',
        title: '1. One breed, three feeding conversations',
        content:
          'Toys and minis live the small-dog feeding math: tiny calorie budgets where treat creep matters enormously and weight lands on kneeling joints — measured portions from a marked scoop, treats counted, body condition checked. Standards run the large-breed pattern: growth-controlled puppy formulas for the skeletal years and workload-matched adult portions. Across all sizes, the breed\'s longevity makes feeding a decades-long practice — the habits that hold weight steady at three are the habits still working at thirteen.',
        tips: [
          'Toys: tiny budgets where treat discipline is the whole game.',
          'Standards: growth control then workload-matched portions.',
          'Long-lived breeds feed by decades-long habit, not short diets.',
        ],
      },
      {
        id: 'coat-tears',
        title: '2. Coat nutrition and the tear-stain topic',
        content:
          'The poodle coat reads nutrition and general health honestly — dullness, dryness, and shedding changes often track diet quality and underlying conditions, and omega-3 fatty acids from fish oil are the standard nutrient support for skin and coat (the supplements guide covers dosing honestly). Tear staining — the reddish-brown tracks under the eyes of light-coated poodles — has multiple drivers: anatomy, dental-root issues, and diet among the suspected contributors; the eye-care guide covers the topical routine, and the honest nutritional note is that heavy tearing deserves one veterinary look before it gets managed as cosmetics.',
        tips: [
          'The coat reads diet and health — dullness is a signal.',
          'Omega-3s as the standard skin-and-coat support.',
          'Heavy tearing gets one vet look before cosmetic management.',
        ],
      },
      {
        id: 'clever-mouths',
        title: '3. Clever mouths and measured years',
        content:
          'Poodles are among the smartest dogs alive, and mealtime is a training opportunity: puzzle feeders and snuffle mats turn breakfast into work that spends mental energy (the slow-feeder guide covers the options). The breed\'s dental tendency adds the daily brushing habit from the dental guide — tiny crowded mouths build tartar fast. And the long-lived years end the way they began, with food: senior adjustments on the veterinarian\'s labwork-guided timeline, weight watched more closely as activity slows, and the same measured scoop that served at three still measuring at fourteen.',
        tips: [
          'Puzzle feeders spend clever energy at breakfast.',
          'Daily brushing for the crowded little mouths.',
          'Senior adjustments on labwork guidance, scoop unchanged.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Sized honestly',
        items: [
          { highlight: 'Toy budgets', text: 'where treats are the risk.' },
          { highlight: 'Standard frames', text: 'with growth control and joints.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Coat supported',
        items: [
          { highlight: 'Omega-3s', text: 'as the skin-and-coat standard.' },
          { highlight: 'Tear staining', text: 'checked once before managed.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Decades fed',
        items: [
          { highlight: 'Measuring habit', text: 'from three to thirteen-plus.' },
          { highlight: 'Labwork-guided', text: 'senior adjustments in the late years.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can food fix my poodle\'s tear stains?',
        answer:
          'Partially, sometimes, honestly complicated — staining has multiple drivers (facial anatomy, dental roots, tearing volume), diet among the suspected contributors, and no food is a guaranteed fix. The practical route: one veterinary look to rule the medical drivers out, then the topical wiping routine the eye-care guide covers, with diet quality as supporting cast rather than cure.',
      },
      {
        question: 'How much should I feed my poodle?',
        answer:
          'By size and body condition: toys run tiny measured budgets with treat discipline as the real lever; standards follow large-breed feeding math — always against the specific food\'s guide and your veterinarian\'s body-condition scoring. The poodle\'s long life makes the trend line the thing worth watching, and the marked scoop the tool that keeps it honest.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Every poodle size fed', description: 'From toy-portion scales to standard-breed formulas — the feeding kit for whichever poodle shares your house.' },
      { icon: 'tools', title: 'Puzzle-and-pace feeding', description: 'Snuffle mats and maze bowls that turn clever mouths into tired, satisfied ones.' },
      { icon: 'services', title: 'The coat professionals', description: 'Poodle coats are our salon\'s home turf — the cuts, the drying, and the coat nutrition conversations included.' },
    ],
  },

  'maine-coon-nutrition': {
    heroTitle: 'Maine Coon Nutrition: Big Cats, Big Needs',
    heroSubheadline:
      'Feeding the gentle giant — kitten-phase length, large-frame portions, hydration for a big cat, and the HCM-screening-era vet partnership.',
    metaDescription:
      'Maine Coon nutrition guide: extended growth feeding for a slow-maturing giant breed, large-frame portion control, wet-food hydration strategy, and cardiac screening conversations.',
    introSummary:
      'Maine Coons are the giants of the cat world — males pushing small-dog sizes on a feline metabolism — and their feeding carries two breed truths: they grow slowly, staying kittens nutritionally for far longer than average cats, and their hearts carry a known breed screening conversation that makes the veterinary relationship part of feeding. This guide covers the extended growth phase, honest portions for a large frame, the wet-food hydration strategy every cat deserves and big cats especially, and the kitten-to-senior feeding arc of a breed that lives long and large.',
    sections: [
      {
        id: 'slow-growth',
        title: '1. The long kittenhood',
        content:
          'Maine Coons mature over three to five years rather than the standard one — a growth curve that wants kitten-formulated food long past the calendar date most cats switch, and a reason "when do I change to adult food" is a breed-specific veterinary conversation rather than a bag-guideline read. The slow growth itself is healthy development: giant frames built steadily, which the growth-phase feeding supports with the protein and calorie profile kitten formulas carry. Weight the trend, feed the curve, and let the breed\'s own calendar set the transition.',
        tips: [
          'Growth runs three to five years — kitten food follows the curve.',
          'The adult-food switch is a vet conversation in this breed.',
          'Slow steady growth is the healthy giant-frame pattern.',
        ],
      },
      {
        id: 'big-cat-portions',
        title: '2. Portions for a large frame',
        content:
          'A big cat still runs a cat metabolism — maine coon portions scale with lean body weight, and the breed\'s food enthusiasm makes measured meals and body-condition honesty matter early. Neutered indoor maine coons gain easily once growth ends, and the weight conversation in this breed is joints-and-longevity math rather than vanity. The hydration half of feeding matters doubly: cats\' low thirst drive meets a large body, and wet food as a meaningful share of the diet is the practical water strategy the water-fountain guide complements — big cats, big urinary tracts, same low-thirst design flaw.',
        tips: [
          'Portions scale with lean weight, not enthusiasm.',
          'Post-growth indoor giants gain easily — condition checks early.',
          'Wet food as the hydration strategy for a big body.',
        ],
      },
      {
        id: 'hearts-and-years',
        title: '3. Hearts, screening, and the long years',
        content:
          'The breed carries a known hypertrophic cardiomyopathy risk with genetic screening available — the cardiac conversation that belongs to maine coon ownership and shapes the veterinary relationship your feeding rides on. Annual exams carry extra weight in this breed: the cardiac listen, the weight trend, and the senior labwork that guides late-life feeding adjustments. A breed that lives long and large deserves the exam cadence that catches the quiet things early — and the feeding that keeps the frame lean for the heart that carries it.',
        tips: [
          'HCM screening conversations belong to this breed\'s vet visits.',
          'Annual exams carry cardiac weight in maine coons.',
          'Lean frames serve the hearts that carry them.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Growth respected',
        items: [
          { highlight: 'Long kittenhood', text: 'fed as the curve demands.' },
          { highlight: 'Slow giant growth', text: 'is the healthy pattern.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Hydration and hearts',
        items: [
          { highlight: 'Wet-food water', text: 'strategy for a big cat body.' },
          { highlight: 'Screening-era', text: 'veterinary partnership held.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Long years fed',
        items: [
          { highlight: 'Condition-checked', text: 'portions across decades.' },
          { highlight: 'Labwork-guided', text: 'senior adjustments in the late arc.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'When should my Maine Coon switch to adult food?',
        answer:
          'Later than the average cat — the breed grows for three to five years, and kitten-formulated nutrition supports that long curve. The transition timing is a veterinary conversation dated to your cat\'s development, not the bag\'s generic kitten cutoff. Watch the body condition throughout; the slow-maturing giant still feeds by the scale.',
      },
      {
        question: 'Do Maine Coons need special food?',
        answer:
          'Breed-specific foods exist; the honest needs are plainer: kitten-phase nutrition held for the long growth, measured portions for the large adult frame, wet food for the hydration a big body wants, and the veterinary screening conversations the breed\'s cardiac risk makes routine. Quality nutrition plus the exam cadence carries most maine coons beautifully.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Big-cat shelf', description: 'Kitten formulas for the long growth, measured-portion tools for large frames, and the wet-food options hydration demands.' },
      { icon: 'tools', title: 'Fountains for big drinkers', description: 'Stainless and ceramic fountains sized for households where the cats outweigh some dogs.' },
      { icon: 'services', title: 'Long-coat salon care', description: 'Maine coon coats are a grooming commitment — the brushing, the trims, and the mat prevention our cat-tempered team provides.' },
    ],
  },

  'dachshund-nutrition': {
    heroTitle: 'Dachshund Nutrition: Spine & Weight Control',
    heroSubheadline:
      'Feeding the long-backed breed — weight as the spine\'s destiny, measured portions for enthusiastic eaters, and the stairs-and-ramps home plan.',
    metaDescription:
      'Dachshund nutrition guide: weight management as the primary spinal protection, measured portions for food-motivated doxies, life-stage feeding, and joint support.',
    introSummary:
      'The dachshund\'s long back and short legs make body weight the single most controllable variable in the breed\'s spinal health — every extra pound loads the intervertebral discs that the breed\'s conformation already stresses. Feeding a dachshund is therefore weight discipline as medicine: measured portions against famously enthusiastic eating, treat budgets held like prescriptions, body-condition checks on a schedule, and the feeding plan that keeps the frame lean for the spine it carries. This guide frames the approach and the home-support plan that feeds into it.',
    sections: [
      {
        id: 'spine-weight',
        title: '1. Weight is spinal medicine',
        content:
          'Intervertebral disc disease is the breed\'s signature risk, and the discs carry body weight on every stair, jump, and couch launch — which makes the lean dachshund the protected dachshund. The veterinary literature on the breed is blunt about condition: dogs kept lean face meaningfully lower disc-disease risk than overweight ones, and the home practice is body-condition honesty — ribs palpable under a thin layer, a visible waist from above, scored against your vet\'s calibration at each visit. Weight discipline starts in puppyhood and holds for life, because the spine math never takes a season off.',
        tips: [
          'Lean condition is the disc protection owners control.',
          'Ribs palpable, waist visible — scored against the vet\'s calibration.',
          'The discipline starts at puppyhood and never rests.',
        ],
      },
      {
        id: 'portion-reality',
        title: '2. Portions against enthusiasm',
        content:
          'Dachshunds are famously food-motivated, and the portions are tiny — small bodies run small calorie budgets where a single extra handful of kibble or an uncounted treat stream is a meaningful percentage drift. Measured meals from a marked scoop or scale, treats inside the roughly-ten-percent guideline and counted like medication, and slow feeders for the gulpers (the slow-feeder guide covers them) are the honest toolkit. Begging is a trained skill in this breed; the loving answer is measured meals, scheduled enrichment, and a body that stays lean enough to keep running.',
        tips: [
          'Small budgets make drift percentages fast — measure everything.',
          'Treats counted like medication against the spine\'s math.',
          'Begging is trained; enrichment is the redirect.',
        ],
      },
      {
        id: 'home-support',
        title: '3. The home-support plan that feeds the plan',
        content:
          'Feeding works with the home plan: ramps and steps for the furniture the breed insists on reaching (the stairs-and-steps guide in this library covers choosing them), no jumping from heights, harnesses rather than collars on walks to spare the throat-trachea the pulling loads, and muscle maintenance through regular gentle exercise — the core and back muscles that support the spine are fed by motion as much as food. Senior dachshunds add the joint-support conversation (the hip-and-joint guide\'s diagnosis-first framing) and the vet-guided weight rechecks that keep the late years lean. The breed lives long when it lives light — the feeding plan is the spine\'s whole pharmacy.',
        tips: [
          'Ramps for the furniture, harnesses for the walks.',
          'Muscle fed by motion supports the spine too.',
          'Long lives lived light — weight as the breed\'s whole pharmacy.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'shield',
        title: 'Spine protected',
        items: [
          { highlight: 'Lean condition', text: 'as the disc-math answer.' },
          { highlight: 'Condition scored', text: 'at every veterinary visit.' },
        ],
      },
      {
        icon: 'check',
        title: 'Portions held',
        items: [
          { highlight: 'Marked scoops', text: 'and counted treat budgets.' },
          { highlight: 'Slow feeders', text: 'for the enthusiastic gulpers.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Home plan aligned',
        items: [
          { highlight: 'Ramps and harnesses', text: 'as the spine\'s daily furniture.' },
          { highlight: 'Motion maintained', text: 'for the muscles that hold the back.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why is weight so important for dachshunds?',
        answer:
          'Conformation: a long spine on short legs means the intervertebral discs carry body weight through every load the frame meets — stairs, jumps, landings — and the breed already carries elevated disc-disease risk. Keeping a dachshund lean is the single most controllable protection owners have, which is why the feeding discipline in this breed is medicine rather than vanity.',
      },
      {
        question: 'How much should I feed my dachshund?',
        answer:
          'Small measured portions against the specific food\'s guide and your veterinarian\'s body-condition scoring — the budgets are tiny and the breed\'s enthusiasm is enormous, so a marked scoop or kitchen scale does the real work. Treats count inside the roughly-ten-percent guideline, and the condition check (ribs, waist) is the weekly honesty that keeps the trend where the spine wants it.',
      },
    ],
    heroImageUrl: DOG_HERO,
    heroImageAlt: DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Spine-aware shop', description: 'Ramps and steps sized for the furniture doxies insist on reaching — the home plan that the feeding plan protects.' },
      { icon: 'tools', title: 'Measured-portion kit', description: 'Scales, marked scoops, and slow feeders for the most food-motivated small breed alive.' },
      { icon: 'services', title: 'Low-stress salon handling', description: 'Grooming tables reached by ramp, not jump — doxies handled like the long-backed royalty they are.' },
    ],
  },

  'labrador-nutrition': {
    heroTitle: 'Labrador Nutrition: Appetite Meets Discipline',
    heroSubheadline:
      'Feeding the breed with the famous appetite — measured portions as the plan, the POMC gene honesty, and weight-cycled joint protection.',
    metaDescription:
      'Labrador nutrition guide: managing the breed\'s famously insatiable appetite, measured portions and treat discipline, joint protection through weight control, and life-stage feeding.',
    introSummary:
      'Labradors are the world\'s most beloved appetite with a dog attached — a breed so food-focused that genetic research found a common appetite-gene variant in them, explaining what every lab owner already knew: the breed is hungry, always, structurally. That appetite meets a large athletic frame whose joints feel every pound, making labrador feeding a discipline practice rather than a portion suggestion: measured meals, counted treats, body-condition honesty, and the enrichment that redirects food obsession into work. This guide frames the approach.',
    sections: [
      {
        id: 'appetite-honesty',
        title: '1. The appetite is genetic — plan for it',
        content:
          'A majority of show- and pet-line labradors carry a POMC-gene variant associated with greater food motivation and obesity risk — the science confirming the lived experience of every labrador household. The practical translation: portion discipline has to be structural, not willful — measured meals from a marked scoop or scale, kibble weighed rather than eyeballed, treats counted inside the roughly-ten-percent guideline, and food secured in locked storage because this breed inventories counters and trash with professional skill. The "he acts starving" reality is the gene talking; feeding to condition rather than to apparent hunger is the answer.',
        tips: [
          'The appetite is structural — build the system, not the willpower.',
          'Weighed meals, counted treats, locked food storage.',
          'Feed to body condition, never to apparent hunger.',
        ],
      },
      {
        id: 'joints-weight',
        title: '2. Joints and the weight cycle',
        content:
          'Labrador joints — hips and elbows in particular — carry the breed\'s dysplasia tendencies, and weight multiplies every load through them. The common labrador arc is weight cycling with seasons and age: fit in the field years, creeping in the middle, stiff in the seniors — and the discipline that breaks the arc is the body-condition score at every vet visit plus portion corrections that land early. Joint support enters the conversation at the first stiffness per the hip-and-joint guide\'s diagnosis-first framing; weight control remains the stronger lever throughout, the intervention that outperforms every bottle.',
        tips: [
          'Condition scored at every visit; corrections land early.',
          'The weight-cycle arc is the breed\'s enemy — discipline breaks it.',
          'Weight control outperforms the supplement shelf for joints.',
        ],
      },
      {
        id: 'enrichment-feeding',
        title: '3. Enrichment feeding for busy minds',
        content:
          'A food-obsessed, clever breed is the perfect enrichment-feeding population: puzzle feeders, snuffle mats, and maze bowls turn the daily ration into an hour of working satisfaction (the slow-feeder guide covers the options), and scattered-kibble "find it" games spend brain energy the bowl cannot. Labradors in heavy training burn real calories — match portions to actual workload, season to season, and feed working dogs like the athletes they are. The breed lives long and large when it lives lean and busy: measured fuel, working meals, and a body that stays field-fit long after the field years.',
        tips: [
          'Ration as enrichment — puzzles, snuffles, and find-it games.',
          'Working dogs fed as athletes, matched to real workload.',
          'Long and large lives lived lean and busy.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Appetite engineered for',
        items: [
          { highlight: 'Structural discipline', text: '— weighed meals, locked storage.' },
          { highlight: 'The gene forgiven', text: 'while the condition is held.' },
        ],
      },
      {
        icon: 'shield',
        title: 'Joints spared',
        items: [
          { highlight: 'Weight as', text: 'the outperforming joint lever.' },
          { highlight: 'Cycle broken', text: 'by early, honest corrections.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Minds fed too',
        items: [
          { highlight: 'Working meals', text: 'that spend breed-typical focus.' },
          { highlight: 'Athlete portions', text: 'matched to real seasons.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why is my Labrador always hungry?',
        answer:
          'Genuinely, structurally — a common gene variant in the breed is associated with stronger food motivation and obesity risk, confirming generations of labrador household lore. The answer is a system built for it: weighed portions, counted treats, secured food storage, and enrichment feeding that spends the obsession as work. Feeding to condition rather than to the appetite the breed displays is the discipline.',
      },
      {
        question: 'How do I keep my Labrador at a healthy weight?',
        answer:
          'The structural kit: measured meals weighed rather than scooped, treats inside the roughly-ten-percent guideline and counted, body-condition checks weekly (ribs, waist) with the formal score at every vet visit, and portion corrections that land when the trend moves. It is the same boring discipline that works everywhere in this library — the labrador just makes it non-optional.',
      },
    ],
    heroImageUrl: ACTIVE_DOG_HERO,
    heroImageAlt: ACTIVE_DOG_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'The appetite toolkit', description: 'Scales, marked scoops, locked storage bins, and slow feeders — engineered for the hungriest breed science has measured.' },
      { icon: 'tools', title: 'Enrichment feeding shelf', description: 'Puzzle feeders, snuffle mats, and maze bowls that turn the daily ration into working satisfaction.' },
      { icon: 'services', title: 'Shedding-season grooming', description: 'The double-coat blowouts labs deliver — deshedding baths and brushing that keep the house survivable.' },
    ],
  },

  'shih-tzu-nutrition': {
    heroTitle: 'Shih Tzu Nutrition: Small Dog, Sensitive Skin',
    heroSubheadline:
      'Feeding the flat-faced companion — small-portion discipline, the skin-and-tear-stain food conversation, and easy meals for busy little faces.',
    metaDescription:
      'Shih Tzu nutrition guide: small-portion weight discipline, food sensitivities and the skin connection, wet-food hydration, and easy-to-eat meals for flat faces.',
    introSummary:
      'Shih Tzus are small companion dogs with three feeding realities: tiny calorie budgets where every treat counts, breed-typical skin and food sensitivities that show in the coat and face, and flat-faced eating mechanics that make food form — bowl shape, kibble size, wet-food texture — a genuine comfort consideration. Feeding a shih tzu well is measured small portions, sensitivity-aware food choices made with veterinary guidance, and hydration from wet food alongside the water bowl. This guide frames the breed\'s feeding practice.',
    sections: [
      {
        id: 'small-budgets',
        title: '1. Small budgets, big discipline',
        content:
          'A shih tzu\'s daily calorie budget is small enough that a single uncounted treat stream is a meaningful drift — the small-dog feeding math where grams matter. Measured meals from a marked scoop, treats counted inside the roughly-ten-percent guideline, and body-condition honesty (ribs palpable, waist visible) protect a frame that gains quietly and carries weight on short legs. Weight discipline in the breed is comfort and longevity math: lean small dogs move well into their long senior years.',
        tips: [
          'Grams matter — measured scoops, not eyeballed bowls.',
          'Treat streams counted against tiny budgets.',
          'Lean frames move through the long senior years.',
        ],
      },
      {
        id: 'sensitivities',
        title: '2. Skin, coat, and the food connection',
        content:
          'Shih Tzus carry breed-typical skin and food sensitivities — itching, face irritation, ear trouble, and the tear staining that light-coated faces collect — and food is one of the levers the conversation includes. The honest route runs through your veterinarian: suspected food reactions get proper elimination trials rather than label-guessing, the topical tear-stain routine runs alongside (the eye-care guide covers it), and omega-3 support for skin and coat is the standard nutritional adjunct. The breed\'s skin conversations are chronic-management territory — the vet partnership carries them best.',
        tips: [
          'Food reactions get trials, not label-roulette.',
          'Tear staining: one vet look, then the topical routine.',
          'Omega-3s as the coat-and-skin standard adjunct.',
        ],
      },
      {
        id: 'flat-face-feeding',
        title: '3. Flat-face feeding mechanics',
        content:
          'Brachycephalic eating runs smoother with the right forms: shallow wide bowls that let the face eat without pressing, kibble sizes the breed actually chews, and wet food or softened meals where dental disease makes dry food hard work — the breed\'s crowded little mouths build tartar fast (the dental guide covers the brushing habit). Wet food also serves the hydration side: cats and small dogs alike benefit from moisture in food, and shih tzus are enthusiastic wet-food eaters. Meals paced and bowls shallow — the flat-face feeding ergonomics that make every meal easier.',
        tips: [
          'Shallow wide bowls for flat faces.',
          'Wet food where dental work makes dry food hard.',
          'Moisture-in-food as the hydration assist.',
        ],
      },
    ],
    takeawayCards: [
      {
        icon: 'check',
        title: 'Tiny budgets held',
        items: [
          { highlight: 'Measured grams', text: 'rather than eyeballed portions.' },
          { highlight: 'Condition checked', text: 'weekly, formally at visits.' },
        ],
      },
      {
        icon: 'heart',
        title: 'Skin fed mindfully',
        items: [
          { highlight: 'Trials over guesses', text: 'for suspected food reactions.' },
          { highlight: 'Omega-3 support', text: 'for the coat and skin.' },
        ],
      },
      {
        icon: 'clock',
        title: 'Easy meals',
        items: [
          { highlight: 'Shallow bowls', text: 'and chewable forms.' },
          { highlight: 'Wet-food hydration', text: 'alongside the water bowl.' },
        ],
      },
    ],
    faqs: [
      {
        question: 'What food is best for a Shih Tzu?',
        answer:
          'The honest answer is breed-appropriate rather than brand-magical: small measured portions of quality food, sensitivity-aware choices made with your veterinarian when skin or stomach patterns appear, shallow bowls and chewable forms for the flat face, and wet food for the hydration and dental-comfort sides. The breed\'s chronic skin conversations are veterinary territory with feeding as one lever.',
      },
      {
        question: 'Can diet help my Shih Tzu\'s tear staining?',
        answer:
          'Sometimes partially — staining has multiple drivers (anatomy, dental roots, tearing volume) with diet among the suspected contributors, and no food is a guaranteed fix. The practical route: one veterinary look for the medical drivers, then the topical wiping routine the eye-care guide covers, with diet quality and omega-3s as supporting players rather than the cure.',
      },
    ],
    heroImageUrl: CAT_HERO,
    heroImageAlt: CAT_HERO_ALT,
    author: EDITORIAL_AUTHOR,
    whyFeatures: [
      { icon: 'trust', title: 'Small-dog shelf', description: 'Shallow flat-face bowls, small-portion scales, and limited-ingredient options for the sensitivity pattern shih tzus carry.' },
      { icon: 'tools', title: 'Coat-support nutrition', description: 'Omega-3 lines and wet-food options that serve skin, coat, and hydration together.' },
      { icon: 'services', title: 'The breed\'s salon home', description: 'Topknots, face trims, and the gentle handling the breed deserves — shih tzus groomed like the companions they are.' },
    ],
  },
};
