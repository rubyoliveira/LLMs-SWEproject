import type { Category, Network } from './types.ts';

export interface Merchant {
  id: string;
  name: string;
  aliases: string[];
  category: Category;
  /** Networks the merchant accepts, if restricted. */
  accepts?: Network[];
  /** Other things this word can mean. We ask unless the prompt settles it. */
  alternatives?: { label: string; category: Category; hint: RegExp }[];
  /** Words that confirm the merchant meaning when there are alternatives. */
  hint?: RegExp;
  note?: string;
}

const m = (name: string, category: Category, aliases: string[] = [], extra: Partial<Merchant> = {}): Merchant => ({
  id: name.toLowerCase().replace(/['.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  name,
  category,
  aliases: [name.toLowerCase(), ...aliases],
  ...extra,
});

const superNote = 'Usually codes as a superstore, so grocery bonuses do not apply.';

export const MERCHANTS: Merchant[] = [
  ...['Shake Shack', 'Burger King', 'Taco Bell', 'Chipotle', 'Sweetgreen', 'Starbucks', 'Pizza Hut', 'Olive Garden',
    'Nobu', 'Cheesecake Factory', 'Popeyes', 'Panda Express', 'Buffalo Wild Wings', 'Five Guys', 'Grubhub',
    'Seamless', 'DoorDash', 'Panera', 'KFC'].map((n) => m(n, 'dining')),
  m('Wonder', 'dining', ['wonder food hall'], {
    hint: /food hall|order|dinner|lunch|\beat/i,
    alternatives: [{ label: 'Something else', category: 'other', hint: /i wonder|wondering/i }],
  }),
  m("McDonald's", 'dining', ['mcdonalds', 'mcdonald']),
  m("Wendy's", 'dining', ['wendys']),
  m("Dunkin'", 'dining', ['dunkin', 'dunkin donuts']),
  m("Domino's", 'dining', ['dominos']),
  m('Chick-fil-A', 'dining', ['chick fil a', 'chickfila']),
  m('In-N-Out', 'dining', ['in n out']),
  m('Uber Eats', 'dining', ['ubereats']),
  m('Subway', 'dining', [], {
    hint: /sandwich|lunch|dinner|footlong|\bsub\b|\beat/i,
    alternatives: [{ label: 'The subway (train)', category: 'transit', hint: /train|fare|\bride\b|metrocard|metro|commute|ticket|\bpass\b/i }],
  }),
  m('Whole Foods', 'grocery', ['whole foods market', 'wholefoods']),
  m("Trader Joe's", 'grocery', ['trader joes', 'trader joe']),
  m('H-Mart', 'grocery', ['hmart', 'h mart']),
  m('Stop & Shop', 'grocery', ['stop and shop']),
  ...['Kroger', 'Safeway', 'Aldi', 'Wegmans', 'Publix', 'Sprouts', 'Food Lion'].map((n) => m(n, 'grocery')),
  m('Instacart', 'online_grocery'),
  m('FreshDirect', 'online_grocery', ['fresh direct']),
  m('Walmart', 'superstore', [], { note: superNote }),
  m('Target', 'superstore', [], { note: superNote }),
  m('Costco', 'wholesale', [], { accepts: ['visa'], note: 'Costco takes only Visa credit cards in its U.S. warehouses.' }),
  m("Sam's Club", 'wholesale', ['sams club']),
  m("BJ's Wholesale", 'wholesale', ['bjs wholesale', "bj's", 'bjs']),
  m('Shell', 'gas', ['shell station']),
  m('Chevron', 'gas'),
  m('Exxon', 'gas', ['exxonmobil']),
  m('BP', 'gas'),
  m('Sunoco', 'gas'),
  m('CVS', 'drugstore'),
  m('Walgreens', 'drugstore'),
  m('Rite Aid', 'drugstore'),
  m('Delta', 'flights', ['delta airlines', 'delta air lines']),
  m('United', 'flights', ['united airlines']),
  m('American Airlines', 'flights'),
  m('Southwest', 'flights', ['southwest airlines']),
  m('JetBlue', 'flights'),
  m('Alaska Airlines', 'flights'),
  m('Uber', 'rideshare'),
  m('Lyft', 'rideshare'),
  m('Marriott', 'hotels'),
  m('Hilton', 'hotels'),
  m('Hyatt', 'hotels'),
  m('Airbnb', 'travel'),
  m('Vrbo', 'travel'),
  m('Expedia', 'travel'),
  m('Hertz', 'travel'),
  m('Amtrak', 'transit'),
  m('Netflix', 'streaming'),
  m('Spotify', 'streaming'),
  m('Hulu', 'streaming'),
  m('Disney+', 'streaming', ['disney plus']),
  m('YouTube Premium', 'streaming'),
  m('AMC Theatres', 'entertainment', ['amc theaters', 'amc theater', 'amc']),
  m('Regal Cinemas', 'entertainment', ['regal cinema']),
  ...['Amazon', 'Best Buy', 'Sephora', 'Ulta', 'Nike', 'Adidas', 'Zara', 'Nordstrom', 'Old Navy', 'Lululemon', 'IKEA', 'Etsy'].map((n) => m(n, 'retail')),
  m('Home Depot', 'retail', ['the home depot']),
  m("Lowe's", 'retail', ['lowes']),
  m("Macy's", 'retail', ['macys']),
  m("Kohl's", 'retail', ['kohls']),
  m('TJ Maxx', 'retail', ['tjmaxx']),
  m('Apple Store', 'retail', ['apple']),
  m('Verizon', 'utilities'),
  m('Comcast', 'utilities', ['xfinity']),
  m('Con Edison', 'utilities', ['coned', 'con ed']),
  m('T-Mobile', 'utilities', ['tmobile']),
  m('Shack', 'other'), // always a question, see interpret.ts
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const INDEX = MERCHANTS.flatMap((merchant) =>
  merchant.aliases.map((alias) => ({
    merchant,
    alias,
    re: new RegExp(`(?<![a-z0-9])${esc(alias)}(?:'s|s)?(?![a-z0-9])`, 'i'),
  })),
).sort((a, b) => b.alias.length - a.alias.length);

/** All merchants named in the text, longest name first, plus the text with those names removed. */
export function findMerchants(text: string): { found: Merchant[]; rest: string } {
  let rest = text;
  const found: Merchant[] = [];
  for (const { merchant, re } of INDEX) {
    while (re.test(rest)) {
      rest = rest.replace(re, ' ');
      if (!found.includes(merchant)) found.push(merchant);
    }
  }
  return { found, rest };
}

export const merchantById = (id: unknown): Merchant | null => MERCHANTS.find((x) => x.id === id) ?? null;
