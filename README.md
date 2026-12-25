# ReceiptFlow

Turns a photo of a receipt into an expense that a manager can approve. AI fills in the form, and people make the decisions.

**[Try the live demo](https://receiptflow.fly.dev)** as an employee or a manager. No account is needed, and the data is made up. The server sleeps when nobody is using it, so the first page can take a few seconds.

**Status:** in development. Accounts, roles, teams, spending limits, receipt uploads, AI reading and approvals work. The full plan is in [docs/design.md](docs/design.md).

## How accurate is it?

On 48 public receipts that were never used for tuning, **47 totals (98%) were exactly right**. Tax was right on all 50. The test is small and all receipts are Indonesian, so [read what it does and does not show](accuracy/README.md).

## What works now

- Log in, log out and change password
- Three roles: employee, manager and admin
- Admins add people with a temporary password that must be replaced at first login
- Teams with a manager, and a spending limit for each category
- Employees upload a photo or PDF of a receipt, follow its status and delete it before submitting
- An AI worker reads each receipt and fills in the shop, date, amounts and category
- Employees check and correct the details, and can type them when the AI is not available
- Employees submit an expense, and their manager approves it or rejects it with a reason
- Managers see warnings, such as a repeated receipt or a total above the limit
- Admins see everything the company submitted, and managers their own team's, with filters and totals by category, team or month
- Every expense shows its full history, including what the employee corrected
- Admins see receipts that could not be read, and can try them again

## Tech stack

| Part      | Technology                                                         |
| --------- | ------------------------------------------------------------------ |
| Web       | React, TypeScript, Vite, Tailwind CSS, TanStack Query              |
| API       | Node.js, Express, TypeScript, Zod, Prisma                          |
| Database  | PostgreSQL                                                         |
| Messaging | Apache Kafka                                                       |
| AI        | Gemini, Claude, OpenAI or a compatible service, through the AI SDK |
| Tests     | Vitest and Supertest against real PostgreSQL and Kafka             |

## Run it locally

You need Docker and Node.js 22.12 or later. Avoid Node.js 24.15.0 on Windows, which can [crash without a message](https://github.com/nodejs/node/issues/63620). It is fixed in 24.16.0.

```bash
npm install
npm run setup        # creates .env with random passwords
npm run db:up        # starts PostgreSQL and Kafka
npm run db:migrate
npm run db:seed      # adds sample people
npm run dev
```

Open http://localhost:5180 and log in as `admin@example.com`, `manager@example.com` or `employee@example.com`. The password for all three is `SEED_PASSWORD` in your `.env` file.

`npm run db:down` stops the database and Kafka, and keeps their data.

### Turn on AI reading

Without a key everything still works, and receipts are typed by hand. To turn it on, set these in `.env` and restart:

```bash
AI_PROVIDER=google                # or anthropic, openai, compatible
AI_MODEL=gemini-3.5-flash-lite    # any model of that service that can read pictures
AI_API_KEY=                       # your key
AI_BASE_URL=                      # only for compatible services
```

`compatible` works with services that copy OpenAI's format, such as Groq, OpenRouter or a model on your own computer. Changing the service never needs a code change.

Google's free tier may use what you send to improve its products, and people may read it. Only give it sample receipts.

## Check it

```bash
npm test             # uses a separate test database
npm run lint
npm run typecheck
```

## Design notes

- **Sessions live on the server.** The browser holds a random ID in an HTTP-only cookie, and the database stores only its hash. Deactivating someone or resetting their password ends their sessions at once.
- **The user is read on every request,** so a role change applies immediately.
- **The API's database user has limited rights.** It cannot change tables or delete people. Migrations run as a separate owner.
- **Changes to people and managers run one at a time.** Without that, two admins removing each other at the same moment could leave nobody in charge. A test covers it.
- **Money is stored in paise as whole numbers,** never as decimals.

### Uploads and events

- **An upload and its event are saved in one database transaction** (the outbox pattern). A small loop then sends waiting events to Kafka. If Kafka is down, uploads still work and nothing is lost.
- **Events can arrive twice** if the API stops right after sending one, so readers must ignore an `eventId` they have already handled.
- **Uploaded files are opened in a separate process** without access to the database or secrets. A file that crashes or hangs the picture or PDF library cannot stop the API.
- **Pictures are saved again as JPEG,** which removes hidden details such as GPS location. The file type is decided by its content, not its name.
- **The history can only be added to.** The API's database user has no permission to change or delete it.

### AI reading

- **The AI only fills in a form.** It has no tools and no database access, so text on a receipt such as "approve this" can do nothing.
- **Every answer is checked by code.** A date, amount or currency that is not exactly right becomes empty instead of wrong.
- **An event is never paid for twice.** The answer is saved before it is sent, and reused if Kafka delivers the event again.
- **Short problems are tried three times.** A refused key fails at once, because waiting would not help. Either way the employee can type the details.
- **A late answer never replaces** what the employee has already saved.
- **Each AI service is tested** against a stand-in, so the tests cost nothing and need no key.

### Approvals

- **Nobody decides on their own expense.** Managers decide for their team's employees. Admins decide for managers, for other admins and for teams without a manager.
- **Two decisions at once cannot both count.** The expense is locked while someone decides, and the second person is told what already happened. A test runs this repeatedly.
- **The database checks the main rules too.** PostgreSQL refuses a decision on your own expense, a rejection without a reason, or a submitted expense with missing details, even if the code has a mistake.
- **Warnings never decide anything.** They point out repeated receipts, totals above the limit and unusual dates, and a person chooses.
- **Totals never mix currencies.** Rupees and dollars are added up separately, because converting them would need an exchange rate.
- **A repeated receipt can belong to another team.** The manager still gets the warning, but the link only appears for people who may open that expense.

### Demo

- **Every visitor gets a private copy** of a small sample company, so nobody sees or spoils anyone else's. Real accounts never see demo data.
- **Demo receipts have prepared results,** so visitors never call the AI service. They still go through Kafka and the AI worker like any other receipt.
- **Visitors cannot upload files,** change a password or become an admin. The database refuses a demo admin too.
- **Copies are deleted after a day.** The API's database user still cannot delete history. One database function can, and only for old demos.
- **It can be turned off** with `DEMO=off`.

### Is Kafka too much for this?

For this amount of work, yes. A job queue would be lighter. Kafka is here because several services will read the same events independently, and because events can be replayed after fixing a bug.

### Deployment

Every push to `main` runs the checks above on GitHub. Only if they all pass is it deployed to [Fly.io](https://fly.io).

- **One small server runs everything:** PostgreSQL, Kafka, the API and the AI worker. A real company would run them separately, as `compose.yaml` does. Here it keeps the cost near zero.
- **It sleeps when nobody is using it** and wakes on the next visit.
- **It limits itself.** Fly has no spending cap, so the server counts the hours it is awake and stops at `MAX_HOURS_PER_MONTH` until the next month.
- **Each program has its own system user.** The AI worker cannot read the database or its password.
- **If one program crashes, everything restarts** in a known state. Tests included a sudden power cut, and no receipt was lost.

To run the same server on your computer:

```bash
docker build -f deploy/Dockerfile -t receiptflow .
docker run --memory 1g -p 4100:4100 -v receiptflow-data:/data -e WEB_ORIGIN=http://localhost:4100 \
  -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD="choose a long one" receiptflow
```

## Known limits

- Receipt files are kept on the server's disk, so there can be only one server. More would need shared storage such as S3.
- With only one admin, that admin's own expenses wait until there is a second one.
- Login attempts are counted in memory, so running several API servers would need a shared counter.
- There is no "forgot password" email yet. An admin resets passwords.
