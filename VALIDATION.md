# Validation results

Last run 2026-11-30 with `npm test`. Run `npm run validate` for one line per case.

## Done criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| 5 real-card cases match issuer terms | **Pass**, 6 of 6 | `tests/realCards.test.ts` |
| 20 stress prompts are rejected or answered with a question | **Pass**, 20 of 20, with a Gemini stand-in that hallucinates on purpose and again with real Gemini | `tests/stressPrompts.test.ts`, `tests/live.test.ts` |
| Login enforced, users can't see each other's data | **Pass** | `tests/auth.test.ts` |

## Cards checked

Expected values in the tests were typed by hand from these pages, read 2026-11-30.

| Card | Page | Result |
| --- | --- | --- |
| American Express Gold | [issuer](https://www.americanexpress.com/us/credit-cards/card/gold-card/) | Pass, see notes |
| Chase Sapphire Preferred | [issuer](https://creditcards.chase.com/rewards-credit-cards/sapphire/preferred) | Pass |
| Chase Freedom Unlimited | [issuer](https://creditcards.chase.com/cash-back-credit-cards/freedom/unlimited) | Pass |
| Citi Double Cash | [issuer](https://www.citi.com/credit-cards/citi-double-cash-credit-card) | Pass |
| Capital One Savor | [issuer](https://www.capitalone.com/credit-cards/savor/) | Pass |
| Wells Fargo Active Cash | [issuer](https://creditcards.wellsfargo.com/active-cash-credit-card/) | Pass |

Notes
- The pages were read by an automated tool. Someone on the team should open each one and confirm before the presentation.
- The Gold page was cut off. Its $325 fee and the superstore exclusion came from a search of americanexpress.com; the exclusion terms are dated 2025.
- Costco taking only Visa is general knowledge, not from a card issuer page.
- Assumption: a statement credit does not reduce the points earned. Uber Cash does, because it lowers the charge.

Errors this found in the previous version
- Shake Shack was given the Gold $10 dining credit. It is not a partner, so $24 there returns $0.96, not $10.96.
- Sapphire Preferred was missing 3x on gas.
- Gold's annual fee was listed as $250.
- Any dining purchase used the dining credit, and enrollment was never checked.

## Live services

| Service | Result |
| --- | --- |
| Gemini | **Pass**, 4 of 4, three runs in a row |
| Plaid sandbox: link, read balances and purchases, expired login | **Pass** |

Gemini's main model was often overloaded (503) while testing. The app then tries two other models, and after 10 seconds asks the user instead. An early version of the instructions once let Gemini label a made-up store as shopping; the instructions were tightened. The app always asks the user to confirm Gemini's suggestion.

Outages, rate limits and out-of-date balances are tested against a stand-in for Plaid (`tests/plaid.test.ts`).

## Plaid test cards

Plaid's sandbox returns two credit cards. Name, last 4, balance, limit and statement day come from Plaid, read 2026-11-30. **Their rewards are made up for the demo** because they are not real cards, and the app says so in each answer. They are not part of the real-card results above.

| Card | Last 4 | Balance | Limit | Statement day | Made-up rewards | Result |
| --- | --- | --- | --- | --- | --- | --- |
| Plaid Diamond (12.5% APR) | 3333 | $410 | $2,000 | 28 | 2% dining, 1% other | Pass |
| Plaid Platinum Small Business | 9999 | $5,020 | $10,000 | not given | 2% gas, 1% other | Pass |

Linking a bank also imports the last 90 days of purchases on its credit cards into Spending. Card payments, transfers and checking activity are left out. Rewards on these are estimates: if Plaid isn't sure of the category, the card's base rate is used. A purchase already saved with "I used this card" (same card and amount, within a few days) is not counted twice. Tested in `tests/plaid.test.ts` and against the live sandbox.

## Not tested yet

| What | What it needs |
| --- | --- |
| Real bank accounts | Consenting testers and Plaid production access |
| Real purchases | Testers, recorded below |

## Real purchases

Compare the app's answer with what the card statement shows.

| Date | Tester | What they typed | Card it picked | Rewards it said | Rewards on statement | Pass? |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |
