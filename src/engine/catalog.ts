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
  if (/sapphire preferred/.test(n)) return 'chase-sapphire-preferred';
  if (/freedom unlimited/.test(n)) return 'chase-freedom-unlimited';
  if (/double cash/.test(n)) return 'citi-double-cash';
  if (/\bsavor\b/.test(n)) return 'capital-one-savor';
  if (/active cash/.test(n)) return 'wells-fargo-active-cash';
  // The checking and savings accounts have similar names, so match these in full.
  if (/plaid diamond .*credit card/.test(n)) return 'plaid-diamond';
  if (/plaid platinum small business credit card/.test(n)) return 'plaid-platinum-business';
  return null;
}
