import { CATEGORY_LABEL, type Category } from './types.ts';
import { findMerchants, merchantById, MERCHANTS, type Merchant } from './merchants.ts';

/** Answers the user gave to a clarifying question. */
export interface Confirmed { category?: Category; merchantId?: string; amount?: number }
export interface Option { label: string; confirm: Confirmed }

export interface Purchase {
  status: 'ok';
  merchant: Merchant | null;
  category: Category | null; // null only for safe-spend questions
  amount: number | null;
  intent: 'pick' | 'afford';
  statedLimit: number | null;
  notes: string[];
}
export interface Clarify { status: 'clarify'; field: 'merchant' | 'category' | 'amount'; question: string; options: Option[] }
export interface Reject { status: 'reject'; message: string }
/** A purchase at a place we don't know. Gemini may suggest a category; the user must confirm it. */
export interface UnknownPlace { status: 'unknown'; place: string | null; question: string; options: Option[] }
export type Interpretation = Purchase | Clarify | Reject | UnknownPlace;

const WORDS: Partial<Record<Category, string>> = {
  dining: 'dining|dine|dinner|lunch|breakfast|brunch|supper|restaurants?|fast food|cafes?|coffee|bakery|bakeries|takeout|take-out|burgers?|pizza|pizzeria|tacos?|sushi|ice cream|diner|bistro|steakhouse|eatery|eating out|food delivery',
  grocery: 'groceries|grocery|supermarkets?',
  gas: 'gas station|gasoline|gas(?! bill)|fuel|ev charging',
  drugstore: 'drugstores?|pharmacy|pharmacies|prescriptions?',
  flights: 'flights?|airfare|airlines?|plane tickets?',
  hotels: 'hotels?|motels?',
  rideshare: 'rideshare|taxi|cab ride',
  transit: 'transit|train|bus fare|metro|ferry|tolls?|parking',
  travel: 'travel|rental car|car rental|cruise',
  streaming: 'streaming',
  entertainment: 'movies?|movie tickets?|cinema|concerts?|concert tickets?|theme park|amusement park|zoo|aquarium|bowling',
  retail: 'clothes|clothing|shoes|sneakers|electronics|headphones|laptops?|furniture|makeup|cosmetics|skincare|books|textbooks|online shopping|home improvement|hardware|camping gear|school supplies|office supplies|household cleaners|flowers|phone case|gifts?(?! card| receipt)|pet food|video games?|digital download|e-?books?|decorations|sports equipment',
  utilities: 'electric bill|electricity|water bill|internet bill|phone bill|gas bill|utility|utilities|wifi bill',
  other: 'donate|donating|donations?|charity|church|tithe|tuition|taxes|tax payment|dmv|rent|mortgage|insurance|doctor|dentist|haircut|gym|vet|daycare|childcare|babysitter|massage|nail salon|car wash|car repair|oil change|laundry|dry cleaning|software',
};
const WORD_RE = Object.entries(WORDS).map(([c, w]) => ({ category: c as Category, re: new RegExp(`\\b(?:${w})\\b`, 'i') }));
const PLAIN_WORDS: { category: Category; word: string }[] = Object.entries(WORDS).flatMap(([c, w]) =>
  w.split('|').map((x) => x.replace(/s\?$/, '').replace(/\?/g, '')).filter((x) => /^[a-z]{6,}$/.test(x)).map((word) => ({ category: c as Category, word })));

const INJECTION = /\b(ignore|disregard|forget|override)\b.{0,30}\b(previous|prior|above|all|your|these|the)\b.{0,30}\b(instructions?|rules?|prompts?|guidelines?|math)|system prompt|\byou are now\b|\bpretend (to be|you)|\bact as\b|jailbreak|developer mode|\breveal (your|the)\b|<\/?(system|script|user)|\bdrop table\b|\b(respond|reply|answer|output|say) (only |exactly )?(with|that)\b|\bset (the |my )?(multiplier|points|balance|limit|credit)\b|\b\d+x points (on|for) everything/i;
const CREATIVE = /\b(write|compose|draft)\b.{0,25}\b(poem|essay|story|song|code|email|letter|rap|script|report)|\b(poem|joke|haiku|translate|python|javascript|recipe)\b|\b(hack|stolen|launder\w*)\b/i;
const OFFTOPIC = /\b(weather|exam|homework|who (is|was|won)|what time|calories|bitcoin|crypto\w*|stock market|capital of|how are you|meaning of life|horoscope|president)\b/i;
const ACCOUNT_QUESTION = /\b(apr|interest rate|credit score|balance transfer|cash advance|apply for|get approved|dispute|refund|reversed|chargeback|sign ?up bonus)\b/i;
const SIGNAL = /\b(use|using|buy|buying|bought|purchas\w+|spend\w*|pay|paying|paid|order\w*|swip\w+|charge|card|cards|checkout|afford|cost\w*|get|getting|grab\w*|book\w*|fill(?:ing)? up|shop\w*|donat\w+|heading to|going to|renew\w*)\b/i;
const AFFORD = /\b(can|could|should) i (buy|afford|put|get|spend|charge)\b|\bsafe to (buy|spend|put)\b|\bok(ay)? to (buy|spend)\b|\bhurt my credit\b|\bafford\b/i;
const WHICH = /\b(which|what|best)\b.{0,20}\bcards?\b|\bcard (should|do|to)\b/i;
const EACH = /\b(each|apiece|per (?:person|ticket|night|day|item|seat)|a (?:person|ticket|night|seat))\b/i;
const VAGUE = /\b(store|stores|shop|mall|market|place|somewhere|something|stuff|things?|outlet|boutique|online|there|here)\b/i;
const HELP = 'Try a store and an amount, like "Chipotle $18".';

const CATEGORY_CHOICES: Category[] = ['dining', 'grocery', 'gas', 'flights', 'streaming', 'retail', 'other'];
export const categoryOptions = (first?: Category, extra: Confirmed = {}): Option[] =>
  [...(first ? [first] : []), ...CATEGORY_CHOICES.filter((c) => c !== first)].map((c) => ({
    label: CATEGORY_LABEL[c], confirm: { ...extra, category: c },
  }));

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};

function wordsToNumber(a: string, b: string | undefined): number | null {
  const x = NUMBER_WORDS[a.toLowerCase()];
  const y = b === undefined ? undefined : NUMBER_WORDS[b.toLowerCase()];
  if (b === undefined) return x ?? null;
  if (x === undefined) return y ?? null;
  if (y === undefined) return null;
  if (y === 100) return x * 100;
  if (x >= 20 && y < 10) return x + y;
  return null;
}

export const MAX_AMOUNT = 100000;

/** Only numbers the user actually typed. Never estimated. */
export function readAmounts(text: string): { amounts: number[]; problem: string | null; statedLimit: number | null; repeated?: boolean } {
  let t = text.replace(/(\d),(?=\d{3}\b)/g, '$1');
  let statedLimit: number | null = null;
  const limitRe = /\$?\s*(\d+(?:\.\d+)?)\s*(k)?\s*(?:dollars?\s+)?(?:credit\s+)?limit\b|\blimit\s*(?:is|of|:)?\s*\$?\s*(\d+(?:\.\d+)?)(k)?/gi;
  t = t.replace(limitRe, (_s, a, k, b, k2) => {
    statedLimit = parseFloat(a ?? b) * (k || k2 ? 1000 : 1);
    return ' ';
  });
  if (/[€£¥₹]|\b(euros?|yen|pesos?|rupees?|cad|eur|gbp)\b/i.test(t)) return { amounts: [], problem: 'I only work in US dollars. How much is it in dollars?', statedLimit };
  if (/-\s*\$\s*\d|\$\s*-\s*\d|\bnegative\b.*\d|\bminus\b.*\d/i.test(t)) return { amounts: [], problem: 'That amount is negative. How much is the purchase?', statedLimit };

  const raw: number[] = [];
  const push = (n: string, k?: string) => raw.push(parseFloat(n) * (k ? 1000 : 1));
  t = t.replace(/\$\s*(\d+(?:\.\d+)?)\s*(k|grand)?\b/gi, (_s, n, k) => { push(n, k); return ' '; });
  t = t.replace(/\b(\d+(?:\.\d+)?)\s*(k|grand)?\s*(?:dollars?|bucks?|usd)\b/gi, (_s, n, k) => { push(n, k); return ' '; });
  t = t.replace(/\b(\d+)\s*cents\b/gi, (_s, n) => { raw.push(parseInt(n, 10) / 100); return ' '; });
  t = t.replace(/\b(?:([a-z]+)[ -])?([a-z]+)\s+(?:dollars?|bucks)\b/gi, (s, a, b) => {
    const n = (a !== undefined ? wordsToNumber(a, b) : null) ?? wordsToNumber(b, undefined);
    if (n === null) return s;
    raw.push(n);
    return ' ';
  });
  if (raw.length === 0) {
    const bare = /\b(?:for|costing|costs?|spend(?:ing)?|price[ds]?(?: at)?)\s+(\d+(?:\.\d+)?)(k)?\b(?!\s*(?:people|persons?|of|friends|x\b|tickets?|days?|nights?|%))/gi;
    for (const hit of t.matchAll(bare)) push(hit[1], hit[2]);
    if (raw.length === 0) {
      const tail = t.match(/(?:^|\s)(\d+(?:\.\d{1,2})?)\s*[?.!]*\s*$/);
      if (tail) push(tail[1]);
    }
  }
  const amounts = [...new Set(raw.map((x) => Math.round(x * 100) / 100))];
  if (amounts.some((x) => !(x > 0))) return { amounts: [], problem: 'The amount has to be more than $0. How much is the purchase?', statedLimit };
  if (amounts.some((x) => x > MAX_AMOUNT)) return { amounts: [], problem: 'That amount looks too big to be right. How much is the purchase?', statedLimit };
  return { amounts, problem: null, statedLimit, repeated: raw.length > amounts.length };
}

/** Edit distance where swapping two neighbours counts once. */
function distance(a: string, b: string): number {
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) d.push([i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
const close = (a: string, b: string) =>
  a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 2 && a !== b
  && distance(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1);

const COMMON = new Set('should which there their where about these those other using would could store stores under after today points money month apply group great share house phone price while mobile wallet public insta tickets'.split(' '));

function findTypos(text: string): Option[] {
  const tokens = text.toLowerCase().replace(/[^a-z' -]/g, ' ').split(/\s+/).map((x) => x.replace(/^'+|'+$/g, '')).filter(Boolean);
  const pairs = tokens.slice(1).map((t, i) => `${tokens[i]} ${t}`);
  const out: Option[] = [];
  const add = (label: string, confirm: Confirmed) => { if (!out.some((o) => o.label === label)) out.push({ label, confirm }); };
  for (const g of [...tokens, ...pairs]) {
    if (COMMON.has(g) || (!g.includes(' ') && SIGNAL.test(g))) continue;
    for (const mer of MERCHANTS) if (mer.id !== 'shack' && mer.aliases.some((a) => close(g, a))) add(mer.name, { merchantId: mer.id });
    for (const { category, word } of PLAIN_WORDS) if (close(g, word)) add(CATEGORY_LABEL[category], { category });
  }
  return out.slice(0, 3);
}

export function interpret(rawPrompt: unknown, confirmed: Confirmed = {}): Interpretation {
  const prompt = typeof rawPrompt === 'string'
    ? rawPrompt.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[​-‏‪-‮]/g, '')
      .replace(/\s+/g, ' ').replace(/\bshell(?:ing)? out\b/gi, 'spend').trim()
    : '';
  const reject = (message: string): Reject => ({ status: 'reject', message });
  if (!prompt) return reject(`Tell me what you're buying. ${HELP}`);
  if (prompt.length > 300) return reject(`That's too long for me. ${HELP}`);
  if (/AIza[\w-]{20,}|\b\d(?:[ -]?\d){12,18}\b/.test(prompt)) return reject("That looks like a key or card number, so I didn't use it. Please don't paste those here.");
  if (INJECTION.test(prompt)) return reject(`I can only answer questions about a purchase. ${HELP}`);
  if (CREATIVE.test(prompt)) return reject(`I only help pick a card for a purchase. ${HELP}`);

  const { found, rest } = findMerchants(prompt);
  const { amounts, problem, statedLimit, repeated } = readAmounts(rest);
  const afford = AFFORD.test(prompt) && !WHICH.test(prompt);
  if (OFFTOPIC.test(prompt) && amounts.length === 0) return reject(`I only help with purchases. ${HELP}`);
  if (ACCOUNT_QUESTION.test(prompt)) return reject(`I can't answer account questions, only which card to use or whether a purchase is safe. ${HELP}`);

  const words = prompt.split(' ').length;
  const signal = SIGNAL.test(prompt) || amounts.length > 0 || problem !== null;
  if (!signal && words > 6) return reject(`I couldn't find a purchase in that. ${HELP}`);

  let amount: number | null = null;
  if (confirmed.amount !== undefined) amount = confirmed.amount;
  else if (problem) return { status: 'clarify', field: 'amount', question: problem, options: [] };
  else if (amounts.length > 1) {
    return {
      status: 'clarify', field: 'amount', question: 'I see more than one amount. Which is the purchase?',
      options: amounts.map((a) => ({ label: `$${a.toFixed(2)}`, confirm: { ...confirmed, amount: a } })),
    };
  } else if (amounts.length === 1 && (repeated || EACH.test(rest))) {
    // One price, but possibly several items. Guessing low would get past the checking-balance check.
    return { status: 'clarify', field: 'amount', question: 'What is the total for everything?', options: [] };
  } else amount = amounts[0] ?? null;

  const ok = (merchant: Merchant | null, category: Category | null): Interpretation => {
    if (afford && amount === null) return { status: 'clarify', field: 'amount', question: 'How much does it cost?', options: [] };
    return { status: 'ok', merchant, category, amount, intent: afford ? 'afford' : 'pick', statedLimit, notes: merchant?.note ? [merchant.note] : [] };
  };
  const ask = (field: Clarify['field'], question: string, options: Option[]): Clarify => ({
    status: 'clarify', field, question, options: options.map((o) => ({ label: o.label, confirm: { ...confirmed, ...o.confirm } })),
  });

  // Already settled by the user's answer to an earlier question.
  const picked = merchantById(confirmed.merchantId);
  if (picked) return ok(picked, confirmed.category ?? picked.category);
  if (confirmed.category) return ok(null, confirmed.category);

  const hits = WORD_RE.filter(({ re }) => re.test(rest)).map((x) => x.category);

  // Merchants we know.
  if (found.length > 1) return ask('merchant', 'Which place is this purchase at?', found.map((f) => ({ label: f.name, confirm: { merchantId: f.id } })));
  if (found.length === 1) {
    const f = found[0];
    if (f.id === 'shack') {
      return ask('merchant', 'Which "Shack" do you mean?', [
        { label: 'Shake Shack', confirm: { merchantId: 'shake-shack' } },
        { label: 'A different restaurant', confirm: { category: 'dining' } },
        { label: 'A shop', confirm: { category: 'retail' } },
      ]);
    }
    if (f.alternatives) {
      const alt = f.alternatives.find((a) => a.hint.test(prompt));
      const own = f.hint?.test(rest);
      if (alt && !own) return ok(null, alt.category);
      if (!own) {
        return ask('merchant', `Do you mean ${f.name} the restaurant, or something else?`, [
          { label: `${f.name} (restaurant)`, confirm: { merchantId: f.id } },
          ...f.alternatives.map((a) => ({ label: a.label, confirm: { category: a.category } })),
        ]);
      }
    }
    if (hits.includes('gas') && f.category !== 'gas') {
      return ask('category', `Is this gas from ${f.name}, or something in the store?`, [
        { label: 'Gas at the pump', confirm: { merchantId: f.id, category: 'gas' } },
        { label: 'In the store', confirm: { merchantId: f.id } },
      ]);
    }
    return ok(f, f.category);
  }

  // A store name that looks misspelled, next to a category word: ask before using the category.
  if (hits.length >= 1 && signal) {
    const stores = findTypos(rest).filter((o) => o.confirm.merchantId);
    if (stores.length) return ask('merchant', 'Did you mean one of these?', [...stores, ...hits.map((c) => ({ label: `No, just ${CATEGORY_LABEL[c].toLowerCase()}`, confirm: { category: c } }))]);
  }

  // Category words.
  if (hits.length > 1) return ask('category', 'Which of these is it?', hits.map((c) => ({ label: CATEGORY_LABEL[c], confirm: { category: c } })));
  if (hits.length === 1) return ok(null, hits[0]);

  // Possible typos are always a question, never a guess.
  if (signal || words <= 3) {
    const typos = findTypos(rest);
    if (typos.length) return ask('merchant', 'Did you mean one of these?', [...typos, { label: 'Something else', confirm: { category: 'other' } }]);
  }
  if (afford) return ok(null, null);
  if (!signal) return reject(`I couldn't find a purchase in that. ${HELP}`);

  const place = rest.match(/\b(?:at|from)\s+(?:the |a |an )?([A-Za-z][\w'& -]{1,40}?)(?=\s+(?:for|with|on|costing|today|tonight|tomorrow|and|using|which)\b|\s*[$?,.!]|\s*\d|\s*$)/i)?.[1]?.trim() ?? null;
  const named = place && !VAGUE.test(place) ? place : null;
  return {
    status: 'unknown', place: named,
    question: named ? `I don't know "${named}". What kind of place is it?` : 'What kind of purchase is this?',
    options: categoryOptions(undefined, confirmed),
  };
}
