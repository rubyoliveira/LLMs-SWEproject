# RocketRewards

Tells you which of your credit cards to use for a purchase, and whether you can afford it.

*Ruby Oliveira, Beningno Rodriguez, Joshua Thirumalai (LLMs in Software Engineering)*

## Run it

You need **Node 22.13 or newer** (24 recommended). Check with `node -v`; get it from [nodejs.org](https://nodejs.org).

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. Create an account, or click **Try it with sample cards**. Stop the server with Ctrl+C.

The app works with no keys. To turn on Gemini or bank linking, run `cp .env.example .env`, fill in the keys, and restart.

To link Plaid's test bank, go to Wallet, click **Connect bank (test)**, and log in with `user_good` / `pass_good`. It adds the Plaid Diamond and Plaid Platinum Small Business test cards. Their rewards are made up.

## Test it

```bash
npm test           # every test; live Gemini and Plaid tests are skipped without keys
npm run validate   # only the done-criteria suites, one line per case
npm run lint       # type check
```

Results and what is still untested: [VALIDATION.md](VALIDATION.md).

## How it works

1. `src/engine/interpret.ts` reads the question. It rejects anything that isn't a purchase and asks when something is unclear. It only uses amounts the user typed.
2. If the store is unknown, Gemini (`server/gemini.ts`) may suggest a category. The user has to confirm it. Gemini never sees cards or balances and never produces a number.
3. `src/engine/recommend.ts` compares the cards and runs the safe-spend check. Card terms are in `src/engine/catalog.ts`, each with its issuer link and the date it was read.
4. `server/app.ts` takes the user from the login session and loads only that user's cards.

| Folder | What's in it |
| --- | --- |
| `src/engine` | Card terms, question reading, rewards and safe-spend math |
| `src/components` | Screens |
| `server` | Login, storage, Gemini, Plaid |
| `tests` | Tests |
| `data` | User database, created on first run and ignored by git |

Passwords are hashed with scrypt. Plaid access tokens are encrypted with `data/secret.key` and never sent to the browser. In development the server only accepts connections from your own computer.
