import type { Category, Network } from './types.ts';

/**
 * Card terms, copied from each issuer's own page. `checkedOn` is when they were last read.
 * If terms change, edit this file and tests/realCards.test.ts together.
 * Portal-only rates (Chase Travel, AmexTravel, ...) are deliberately left out of `rates`:
 * we cannot know where someone books, so the engine uses the lower everyday rate.
 */
export interface Rate { rate: number; annualCap?: number }
export interface Credit {
  id: string;
  title: string;
  amount: number; // per calendar month
  merchants: string[]; // merchant ids from merchants.ts
  /** 'statement' credits post after a full-price charge; 'prepaid' reduces the charge itself. */
  kind: 'statement' | 'prepaid';
}
export interface CardProduct {
  id: string;
  name: string;
  issuer: string;
  /** null when nobody says which network it runs on. */
  network: Network | null;
  unit: 'points' | 'cash back';
  annualFee: number | null;
  base: number;
  rates: Partial<Record<Category, Rate>>;
  merchantRates?: { merchant: string; rate: number; until: string }[];
  credits: Credit[];
  color: string;
  sourceUrl: string | null;
  checkedOn: string | null;
  notes: string[];
  /** Set only on Plaid's fictional sandbox cards: the rates are made up, the rest is what Plaid returns. */
  sandbox?: { last4: string; balance: number; creditLimit: number; statementDay: number | null };
}

export const CARD_PRODUCTS: CardProduct[] = [
  {
    id: 'amex-gold', name: 'American Express Gold', issuer: 'American Express', network: 'amex',
    unit: 'points', annualFee: 325, base: 1, color: '#b8962e',
    rates: {
      dining: { rate: 4, annualCap: 50000 },
      grocery: { rate: 4, annualCap: 25000 },
      flights: { rate: 3 },
    },
    credits: [
      {
        id: 'gold-dining', title: '$10 monthly dining credit', amount: 10, kind: 'statement',
        merchants: ['grubhub', 'seamless', 'buffalo-wild-wings', 'five-guys', 'cheesecake-factory', 'wonder'],
      },
      { id: 'gold-dunkin', title: "$7 monthly Dunkin' credit", amount: 7, kind: 'statement', merchants: ['dunkin'] },
      { id: 'gold-uber', title: '$10 monthly Uber Cash', amount: 10, kind: 'prepaid', merchants: ['uber', 'uber-eats'] },
    ],
    sourceUrl: 'https://www.americanexpress.com/us/credit-cards/card/gold-card/', checkedOn: '2026-11-30',
    notes: [
      '3x flights needs booking with the airline or AmexTravel.',
      'Superstores and warehouse clubs are not U.S. supermarkets (issuer benefit terms dated 2025).',
      'Resy credit not modelled: we cannot tell which restaurants qualify.',
    ],
  },
  {
    id: 'chase-sapphire-preferred', name: 'Chase Sapphire Preferred', issuer: 'Chase', network: 'visa',
    unit: 'points', annualFee: 95, base: 1, color: '#1d4ed8',
    rates: {
      dining: { rate: 3 }, gas: { rate: 3 }, streaming: { rate: 3 }, online_grocery: { rate: 3 },
      flights: { rate: 2 }, hotels: { rate: 2 }, rideshare: { rate: 2 }, transit: { rate: 2 }, travel: { rate: 2 },
    },
    merchantRates: [{ merchant: 'lyft', rate: 5, until: '2027-09-30' }],
    credits: [],
    sourceUrl: 'https://creditcards.chase.com/rewards-credit-cards/sapphire/preferred', checkedOn: '2026-11-30',
    notes: [
      'Online grocery excludes Target, Walmart and wholesale clubs.',
      '5x needs booking through Chase Travel, so the engine uses 2x for travel.',
    ],
  },
  {
    id: 'chase-freedom-unlimited', name: 'Chase Freedom Unlimited', issuer: 'Chase', network: 'visa',
    unit: 'cash back', annualFee: 0, base: 1.5, color: '#0369a1',
    rates: { dining: { rate: 3 }, drugstore: { rate: 3 } },
    credits: [],
    sourceUrl: 'https://creditcards.chase.com/cash-back-credit-cards/freedom/unlimited', checkedOn: '2026-11-30',
    notes: ['5% needs booking through Chase Travel. Lyft bonus not modelled.'],
  },
  {
    id: 'citi-double-cash', name: 'Citi Double Cash', issuer: 'Citi', network: 'mastercard',
    unit: 'cash back', annualFee: 0, base: 2, color: '#0e7490',
    rates: {}, credits: [],
    sourceUrl: 'https://www.citi.com/credit-cards/citi-double-cash-credit-card', checkedOn: '2026-11-30',
    notes: ['1% when you buy plus 1% as you pay.'],
  },
  {
    id: 'capital-one-savor', name: 'Capital One Savor', issuer: 'Capital One', network: 'mastercard',
    unit: 'cash back', annualFee: 0, base: 1, color: '#c2410c',
    rates: { dining: { rate: 3 }, grocery: { rate: 3 }, entertainment: { rate: 3 }, streaming: { rate: 3 } },
    credits: [],
    sourceUrl: 'https://www.capitalone.com/credit-cards/savor/', checkedOn: '2026-11-30',
    notes: ['Grocery excludes superstores like Walmart and Target.'],
  },
  {
    id: 'wells-fargo-active-cash', name: 'Wells Fargo Active Cash', issuer: 'Wells Fargo', network: 'visa',
    unit: 'cash back', annualFee: 0, base: 2, color: '#b91c1c',
    rates: {}, credits: [],
    sourceUrl: 'https://creditcards.wellsfargo.com/active-cash-credit-card/', checkedOn: '2026-11-30',
    notes: [],
  },
  {
    id: 'amex-platinum', name: 'American Express Platinum', issuer: 'American Express', network: 'amex',
    unit: 'points', annualFee: 895, base: 1, color: '#9ca3af',
    rates: { flights: { rate: 5, annualCap: 500000 } },
    credits: [{ id: 'platinum-uber', title: '$15 monthly Uber Cash', amount: 15, kind: 'prepaid', merchants: ['uber', 'uber-eats'] }],
    sourceUrl: 'https://www.americanexpress.com/us/credit-cards/card/platinum/', checkedOn: '2026-12-02',
    notes: [
      '5x flights needs booking directly with the airline or through American Express Travel.',
      '5x prepaid hotels needs American Express Travel, so hotels use 1x.',
      "The extra $20 of Uber Cash in December isn't counted. Other credits (Resy, digital entertainment, lululemon, Walmart+, hotel, airline, CLEAR+, Oura) aren't modelled.",
    ],
  },
  {
    id: 'amex-blue-cash-everyday', name: 'American Express Blue Cash Everyday', issuer: 'American Express', network: 'amex',
    unit: 'cash back', annualFee: 0, base: 1, color: '#2563eb',
    rates: { grocery: { rate: 3, annualCap: 6000 }, gas: { rate: 3, annualCap: 6000 } },
    credits: [{ id: 'bce-disney', title: '$7 monthly Disney streaming credit', amount: 7, kind: 'statement', merchants: ['disney'] }],
    sourceUrl: 'https://www.americanexpress.com/us/credit-cards/card/blue-cash-everyday/', checkedOn: '2026-12-02',
    notes: [
      'U.S. supermarkets and U.S. gas stations, each on up to $6,000 a year, then 1%.',
      "3% on U.S. online retail isn't used: we can't tell an online purchase from one in a store.",
    ],
  },
  {
    id: 'amex-blue-cash-preferred', name: 'American Express Blue Cash Preferred', issuer: 'American Express', network: 'amex',
    unit: 'cash back', annualFee: 95, base: 1, color: '#1e40af',
    rates: { grocery: { rate: 6, annualCap: 6000 }, streaming: { rate: 6 }, transit: { rate: 3 }, rideshare: { rate: 3 }, gas: { rate: 3 } },
    credits: [{ id: 'bcp-disney', title: '$10 monthly Disney streaming credit', amount: 10, kind: 'statement', merchants: ['disney'] }],
    sourceUrl: 'https://www.americanexpress.com/us/credit-cards/card/blue-cash-preferred/', checkedOn: '2026-12-02',
    notes: [
      '$0 annual fee the first year, then $95.',
      '6% at U.S. supermarkets on up to $6,000 a year, then 1%.',
      '6% is on "select" U.S. streaming subscriptions; we treat all streaming as select.',
      'Transit includes taxis/rideshare, parking, tolls, trains and buses.',
    ],
  },
  {
    id: 'chase-freedom-flex', name: 'Chase Freedom Flex', issuer: 'Chase', network: null,
    unit: 'cash back', annualFee: 0, base: 1, color: '#0284c7',
    rates: { dining: { rate: 3 }, drugstore: { rate: 3 } },
    merchantRates: [{ merchant: 'lyft', rate: 2, until: '2027-09-30' }],
    credits: [],
    sourceUrl: 'https://creditcards.chase.com/cash-back-credit-cards/freedom/flex', checkedOn: '2026-12-02',
    notes: [
      "5% rotating categories need activation each quarter, so they aren't counted. October to December 2026: grocery stores (not Walmart or Target), dining and American Red Cross, on up to $1,500.",
      '5% on travel needs booking through Chase Travel.',
      "The page doesn't say which network the card uses.",
    ],
  },
  {
    id: 'chase-sapphire-reserve', name: 'Chase Sapphire Reserve', issuer: 'Chase', network: 'visa',
    unit: 'points', annualFee: 795, base: 1, color: '#111827',
    rates: { dining: { rate: 3 }, flights: { rate: 4 }, hotels: { rate: 4 } },
    merchantRates: [{ merchant: 'lyft', rate: 5, until: '2027-09-30' }],
    credits: [],
    sourceUrl: 'https://creditcards.chase.com/rewards-credit-cards/sapphire/reserve', checkedOn: '2026-12-02',
    notes: [
      '4x flights and hotels only when booked directly with the airline or hotel.',
      '8x needs booking through Chase Travel.',
      "Purchases covered by the $300 travel credit don't earn points; the credit isn't modelled. Peloton 10x isn't modelled.",
    ],
  },
  {
    id: 'robinhood-gold', name: 'Robinhood Gold Card', issuer: 'Robinhood', network: 'visa',
    unit: 'points', annualFee: 0, base: 3, color: '#a16207',
    rates: {}, credits: [],
    sourceUrl: 'https://robinhood.com/us/en/support/articles/robinhood-gold-card-rewards/', checkedOn: '2026-12-02',
    notes: [
      'Needs a Robinhood Gold subscription, $50 a year.',
      '3x points on purchases. Points are worth 1 cent each as brokerage cash back.',
      '5x needs booking through the Robinhood travel portal.',
    ],
  },
  {
    id: 'capital-one-venture-x', name: 'Capital One Venture X', issuer: 'Capital One', network: 'visa',
    unit: 'points', annualFee: 395, base: 2, color: '#1f2937',
    rates: {}, credits: [],
    sourceUrl: 'https://www.capitalone.com/credit-cards/venture-x/', checkedOn: '2026-12-02',
    notes: ['Miles, counted at 1 cent each.', '10x hotels and rental cars and 5x flights need booking through Capital One Travel.'],
  },
  {
    id: 'capital-one-venture', name: 'Capital One Venture', issuer: 'Capital One', network: null,
    unit: 'points', annualFee: 95, base: 2, color: '#374151',
    rates: {}, credits: [],
    sourceUrl: 'https://www.capitalone.com/credit-cards/venture/', checkedOn: '2026-12-02',
    notes: ['Miles, counted at 1 cent each.', '5x needs booking through Capital One Travel.', "The page doesn't say which network the card uses."],
  },
  {
    id: 'capital-one-quicksilver', name: 'Capital One Quicksilver', issuer: 'Capital One', network: null,
    unit: 'cash back', annualFee: 0, base: 1.5, color: '#64748b',
    rates: {}, credits: [],
    sourceUrl: 'https://www.capitalone.com/credit-cards/quicksilver/', checkedOn: '2026-12-02',
    notes: ['5% needs booking through Capital One Travel or Entertainment.', "The page doesn't say which network the card uses."],
  },
  {
    id: 'wells-fargo-autograph', name: 'Wells Fargo Autograph', issuer: 'Wells Fargo', network: 'visa',
    unit: 'points', annualFee: 0, base: 1, color: '#991b1b',
    rates: {
      dining: { rate: 3 }, flights: { rate: 3 }, hotels: { rate: 3 }, travel: { rate: 3 }, gas: { rate: 3 },
      transit: { rate: 3 }, rideshare: { rate: 3 }, streaming: { rate: 3 },
    },
    credits: [],
    sourceUrl: 'https://creditcards.wellsfargo.com/autograph-visa-credit-card/', checkedOn: '2026-12-02',
    notes: [
      'Transit includes taxis, trains, ferries, tolls and parking. We count rideshare as taxis.',
      "3x on phone plans isn't used: our bills category also has electric and water.",
      'Streaming is from a list of popular services; we treat all streaming as on it.',
    ],
  },
  {
    id: 'citi-strata-premier', name: 'Citi Strata Premier', issuer: 'Citi', network: 'mastercard',
    unit: 'points', annualFee: 95, base: 1, color: '#155e75',
    rates: { flights: { rate: 3 }, hotels: { rate: 3 }, dining: { rate: 3 }, grocery: { rate: 3 }, gas: { rate: 3 } },
    credits: [],
    sourceUrl: 'https://www.citi.com/credit-cards/citi-strata-premier-credit-card', checkedOn: '2026-12-02',
    notes: ['10x needs booking through cititravel.com.', "The page's definitions of supermarkets and air travel weren't readable."],
  },
  {
    id: 'discover-it', name: 'Discover it Cash Back', issuer: 'Discover', network: 'discover',
    unit: 'cash back', annualFee: 0, base: 1, color: '#ea580c',
    rates: {}, credits: [],
    sourceUrl: 'https://www.discover.com/credit-cards/cash-back/it-card.html', checkedOn: '2026-12-02',
    notes: ["5% rotating categories need activation each quarter and aren't listed on the page, so they aren't counted.", "First-year Cashback Match isn't counted."],
  },
];

/**
 * The two credit cards Plaid's sandbox returns for user_good. They are not real cards, so no
 * issuer publishes rewards for them: `base` and `rates` are MADE UP for the demo, and every
 * answer that uses them says so. The `sandbox` values were read from Plaid's API 2026-11-30.
 */
export const PLAID_TEST_CARDS: CardProduct[] = [
  {
    id: 'plaid-diamond', name: 'Plaid Diamond (test card)', issuer: 'Plaid sandbox', network: null,
    unit: 'cash back', annualFee: null, base: 1, rates: { dining: { rate: 2 } }, credits: [], color: '#475569',
    sourceUrl: null, checkedOn: null, notes: ['Plaid lists a 12.5% purchase APR.'],
    sandbox: { last4: '3333', balance: 410, creditLimit: 2000, statementDay: 28 },
  },
  {
    id: 'plaid-platinum-business', name: 'Plaid Platinum Small Business (test card)', issuer: 'Plaid sandbox', network: null,
    unit: 'cash back', annualFee: null, base: 1, rates: { gas: { rate: 2 } }, credits: [], color: '#334155',
    sourceUrl: null, checkedOn: null, notes: [],
    sandbox: { last4: '9999', balance: 5020, creditLimit: 10000, statementDay: null },
  },
];

export const productById = (id: string | null | undefined): CardProduct | null =>
  [...CARD_PRODUCTS, ...PLAID_TEST_CARDS].find((p) => p.id === id) ?? null;

/** Match a bank's account name to a verified product. Returns null rather than guessing. */
export function matchProduct(accountName: string, institution: string): string | null {
  const n = accountName.toLowerCase();
  const amex = /american express|amex/;
  const isAmex = amex.test(n) || amex.test(institution.toLowerCase());
  if (isAmex && /\bgold\b/.test(n) && !/rose|delta|business|marriott|hilton/.test(n)) return 'amex-gold';
  if (isAmex && /\bplatinum\b/.test(n) && !/delta|business|marriott|hilton|schwab|morgan/.test(n)) return 'amex-platinum';
  if (/blue cash everyday/.test(n)) return 'amex-blue-cash-everyday';
  if (/blue cash preferred/.test(n)) return 'amex-blue-cash-preferred';
  if (/sapphire preferred/.test(n)) return 'chase-sapphire-preferred';
  if (/sapphire reserve/.test(n) && !/business/.test(n)) return 'chase-sapphire-reserve';
  if (/freedom flex/.test(n)) return 'chase-freedom-flex';
  if (/robinhood/.test(n) && /\bgold\b/.test(n)) return 'robinhood-gold';
  if (/\bventure ?x\b/.test(n) && !/business/.test(n)) return 'capital-one-venture-x';
  if (/\bventure\b/.test(n) && !/venture ?one|business/.test(n)) return 'capital-one-venture';
  if (/\bquicksilver\b/.test(n) && !/quicksilver ?one|business/.test(n)) return 'capital-one-quicksilver';
  if (/\bautograph\b/.test(n) && !/journey/.test(n)) return 'wells-fargo-autograph';
  if (/strata premier/.test(n)) return 'citi-strata-premier';
  if (/discover it\b/.test(n) && !/chrome|miles|student|secured/.test(n)) return 'discover-it';
  if (/freedom unlimited/.test(n)) return 'chase-freedom-unlimited';
  if (/double cash/.test(n)) return 'citi-double-cash';
  if (/\bsavor\b/.test(n)) return 'capital-one-savor';
  if (/active cash/.test(n)) return 'wells-fargo-active-cash';
  // The checking and savings accounts have similar names, so match these in full.
  if (/plaid diamond .*credit card/.test(n)) return 'plaid-diamond';
  if (/plaid platinum small business credit card/.test(n)) return 'plaid-platinum-business';
  return null;
}
