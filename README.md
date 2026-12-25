# ReceiptFlow

Turns a photo of a receipt into an expense that a manager can approve. AI fills in the form, and people make the decisions.

**Status:** in development. Accounts, roles, teams, spending limits and receipt uploads work. AI reading is next, followed by approvals and a published accuracy score. The full plan is in [docs/design.md](docs/design.md).

## What works now

- Log in, log out and change password
- Three roles: employee, manager and admin
- Admins add people with a temporary password that must be replaced at first login
- Teams with a manager, and a spending limit for each category
- Employees upload a photo or PDF of a receipt, follow its status and delete it before submitting
- Every upload sends an event to Kafka, ready for the AI worker

## Tech stack

| Part      | Technology                                             |
| --------- | ------------------------------------------------------ |
| Web       | React, TypeScript, Vite, Tailwind CSS, TanStack Query  |
| API       | Node.js, Express, TypeScript, Zod, Prisma              |
| Database  | PostgreSQL                                             |
| Messaging | Apache Kafka                                           |
| Tests     | Vitest and Supertest against real PostgreSQL and Kafka |

## Run it locally

You need Node.js 22.12 or later and Docker.

```bash
npm install
npm run setup        # creates .env with random passwords
npm run db:up        # starts PostgreSQL and Kafka
npm run db:migrate
npm run db:seed      # adds sample people
npm run dev
```

Open http://localhost:5180 and log in as `admin@example.com`, `manager@example.com` or `employee@example.com`. The password for all three is `SEED_PASSWORD` in your `.env` file.

`npm run db:down` stops the database and keeps its data.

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

### Is Kafka too much for this?

For this amount of work, yes. A job queue would be lighter. Kafka is here because several services will read the same events independently, and because events can be replayed after fixing a bug.

## Known limits

- Receipt files are kept on the server's disk. Deploying will need shared storage such as S3.

- Login attempts are counted in memory, so running several API servers would need a shared counter.
- There is no "forgot password" email yet. An admin resets passwords.
