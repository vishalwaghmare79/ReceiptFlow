# ReceiptFlow

Turns a photo of a receipt into an expense that a manager can approve. AI fills in the form, and people make the decisions.

**Status:** in development. Accounts, roles, teams and spending limits work. Receipt upload is next, followed by AI reading, approvals and a published accuracy score. The full plan is in [docs/design.md](docs/design.md).

## What works now

- Log in, log out and change password
- Three roles: employee, manager and admin
- Admins add people with a temporary password that must be replaced at first login
- Teams with a manager, and a spending limit for each category

## Tech stack

| Part     | Technology                                              |
| -------- | ------------------------------------------------------- |
| Web      | React, TypeScript, Vite, Tailwind CSS, TanStack Query   |
| API      | Node.js, Express, TypeScript, Zod, Prisma               |
| Database | PostgreSQL                                              |
| Tests    | Vitest and Supertest against a real PostgreSQL database |

## Run it locally

You need Node.js 22.12 or later and Docker.

```bash
npm install
npm run setup        # creates .env with random passwords
npm run db:up        # starts PostgreSQL on port 5433
npm run db:migrate
npm run db:seed      # adds sample people
npm run dev
```

Open http://localhost:5173 and log in as `admin@example.com`, `manager@example.com` or `employee@example.com`. The password for all three is `SEED_PASSWORD` in your `.env` file.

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

## Known limits

- Login attempts are counted in memory, so running several API servers would need a shared counter.
- There is no "forgot password" email yet. An admin resets passwords.
