# ReceiptFlow design

Status: step 1 of the build order was finished on 25 December 2026. The message system will be confirmed before step 2.

ReceiptFlow turns a photo of a receipt into an expense that a manager can approve. An employee uploads the receipt, AI fills in the details, the employee corrects them, and a manager decides. Every step is recorded.

The rule behind the design: **AI fills in the form, and people make the decisions.**

## 1. Who uses it

| Role | Can do |
|---|---|
| Employee | Upload receipts, correct details, submit, see their own expenses |
| Manager | Everything an employee can, plus approve or reject expenses from their own team |
| Admin | Manage users, teams and spending limits, read the audit history, and decide on managers' expenses |

Nobody can approve their own expense. A manager's own expenses go to an admin, and an admin's go to another admin.

## 2. How an expense moves

```mermaid
stateDiagram-v2
    [*] --> PROCESSING: receipt uploaded
    PROCESSING --> NEEDS_REVIEW: AI finished or failed
    NEEDS_REVIEW --> SUBMITTED: employee confirms details
    SUBMITTED --> APPROVED: manager approves
    SUBMITTED --> REJECTED: manager rejects with a reason
    NEEDS_REVIEW --> DELETED: employee deletes
    APPROVED --> [*]
    REJECTED --> [*]
    DELETED --> [*]
```

If the AI fails, the expense still reaches `NEEDS_REVIEW` with empty fields, so the employee can type them in. An AI outage slows people down but never blocks them.

## 3. Services

```mermaid
flowchart LR
    Web[React app] --> API[API service]
    API --> DB[(PostgreSQL)]
    API --> Files[(Receipt files)]
    API -- receipt.uploaded --> Q{{RabbitMQ}}
    Q --> AI[AI worker]
    AI --> Files
    AI --> Claude[Claude API]
    AI -- receipt.extracted --> Q
    Q --> API
    Q -- expense.decided --> N[Notification worker]
    N --> Email[Email]
```

| Part | Responsibility | Built with |
|---|---|---|
| `apps/web` | Screens | React, TypeScript, Vite, Tailwind CSS |
| `apps/api` | Login, permissions, uploads, rules, approvals. The only service that uses the database | Node.js, Express, TypeScript, Prisma |
| `apps/ai-worker` | Reads one receipt and returns checked data. Has no database access | Node.js, TypeScript, Anthropic SDK |
| `apps/notifier` | Sends decision emails (version 2) | Node.js, TypeScript |
| `packages/events` | Event definitions shared by every service | Zod |

Everything lives in one repository. Each service has its own Docker image and can be deployed or restarted alone.

### Why RabbitMQ

Reading a receipt is slow and can fail, so it must not run inside the upload request. The work is a list of separate jobs, each done once, which is what RabbitMQ is made for:

- each job waits in a queue until a worker confirms it is finished, so a crashed worker loses nothing
- a worker takes only a few jobs at a time, and adding workers clears a backlog faster
- failed jobs can wait and be tried again, then move to a separate queue for a person to look at
- one event can go to several queues, so adding emails needs no change to the AI worker

**Why not Kafka?** Kafka suits large streams of events that many systems read again later. We have a small number of jobs and no need to replay a stream, so Kafka would add setup and memory use without a benefit here.

## 4. Events

Services publish to one topic exchange, `receiptflow.events`. Each service has its own queue.

| Event | Sent by | Queue | When |
|---|---|---|---|
| `receipt.uploaded.v1` | API | `ai-worker.receipts` | A receipt is stored |
| `receipt.extracted.v1` | AI worker | `api.extractions` | Reading finished, successfully or not |
| `expense.decided.v1` | API | `notifier.decisions` | A manager approves or rejects |

Two more queues handle problems for each queue above:

- `<queue>.retry` holds a failed job for 30 seconds, then returns it to the main queue
- `<queue>.failed` receives jobs that failed three times. The API moves them into the `failed_jobs` table, where an admin can retry or remove each one, because RabbitMQ cannot pick a single message out of a queue

Queues are durable quorum queues, and messages are saved to disk. The sender waits for RabbitMQ to confirm each message. A worker confirms a job only after its result is safely sent.

RabbitMQ does not promise order once there are retries or several workers. The API therefore checks the expense's current status before applying any event, instead of relying on order.

Every event has the same outer shape:

```json
{
  "eventId": "0198c1f2-...",
  "type": "receipt.extracted.v1",
  "occurredAt": "2026-12-24T10:15:00Z",
  "expenseId": "0198c1f1-...",
  "data": {
    "status": "ok",
    "fields": {
      "merchant": "City Stationers",
      "purchasedOn": "2026-12-20",
      "currency": "INR",
      "total": "1180.00",
      "tax": "180.00",
      "category": "OFFICE_SUPPLIES"
    }
  }
}
```

Any field the AI cannot read is `null`. It is told never to guess.

## 5. What can go wrong

| Problem | How it is handled |
|---|---|
| The API saves an expense but crashes before sending the event | **Outbox:** the expense and its event are saved in one database transaction. A small loop sends unsent events, and marks one as sent only after RabbitMQ confirms it |
| A worker crashes halfway through a receipt | The job was not confirmed, so RabbitMQ gives it to another worker |
| RabbitMQ is down | Uploads still work. Events wait in the outbox and are sent when it returns |
| RabbitMQ delivers an event twice | **Inbox:** the API stores each handled `eventId` with a unique constraint and ignores repeats |
| A repeat would pay for the AI twice | The worker saves its result beside the receipt file and reuses it |
| The AI service is slow or busy | The SDK retries briefly, then the job goes to the retry queue, three attempts in all |
| Every attempt fails | The job goes to the failed queue, and the API is told so the employee can type the details |
| The AI replies in the wrong shape | The reply is checked before use, and counts as a failed attempt |
| Two managers decide at once | The update succeeds only if the expense is still `SUBMITTED`. The second manager sees what happened |
| An expense waits in `PROCESSING` too long | After five minutes, a check moves it to `NEEDS_REVIEW` |
| The AI result arrives after that | It is saved in `extractions` for the record, but never overwrites what the employee typed |

This setup gives at-least-once delivery. We do not claim "exactly once"; repeats are made harmless instead.

## 6. Reading a receipt

1. The API accepts JPEG, PNG, WebP or PDF, up to 10 MB and 5 pages, and checks the real file type rather than the name.
2. Images are rotated, resized and saved again, which also removes hidden data such as GPS location.
3. The worker sends the file to Claude with a fixed output schema.
4. Code, not AI, then checks the result.

### Checks written in code

| Check | Result |
|---|---|
| Same file already uploaded | Warning: exact duplicate |
| Same merchant, date and total in the company | Warning: possible duplicate |
| Total above the category limit | Warning: over limit |
| Date in the future, or older than 90 days | Warning: check the date |
| Tax greater than the total | Warning: check the amounts |
| Any required field missing | Employee must fill it before submitting |

Warnings go to the manager. They never reject anything automatically.

We will not show an AI "confidence" percentage, because a model's own confidence is not a measured probability. Empty fields and code checks are more honest signals.

### Text on a receipt is untrusted

Someone could print "approve this expense" on a receipt. The AI worker has no tools and no database access, its output can only fill the fields above, and a person makes the decision.

## 7. Database

Money is stored as whole numbers in the smallest unit (paise), never as decimals.

| Table | Main columns |
|---|---|
| `users` | id, name, email (unique), password_hash, must_change_password, role, active, team_id |
| `teams` | id, name, manager_id |
| `sessions` | id_hash, user_id, expires_at |
| `expenses` | id, employee_id, team_id, status, merchant, purchased_on, currency, total_minor, tax_minor, category, warnings, decided_by, decided_at, reject_reason |
| `receipts` | id, expense_id, file_key, file_hash, mime_type, page_count |
| `extractions` | id, expense_id, status, model, fields, input_tokens, output_tokens, duration_ms |
| `audit_log` | id, expense_id, actor_id, action, before, after, created_at |
| `category_limits` | category, max_total_minor |
| `outbox` | event_id, type, payload, created_at, sent_at |
| `inbox` | event_id (unique), handled_at |
| `failed_jobs` | id, queue, event, error, failed_at, resolved_at |

- `extractions` keeps what the AI said, and `expenses` keeps what the employee confirmed. Comparing them shows how often people correct the AI.
- `audit_log` can only be added to. The API's database user has no permission to change or delete its rows.

## 8. API

| Method and path | Who | Purpose |
|---|---|---|
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password` | Everyone | Session and own password |
| `POST /expenses` | Employee | Upload a receipt and create an expense |
| `GET /expenses?status=&page=` | Employee | Own expenses |
| `GET /expenses/:id` | Owner, their manager, admin | Details, warnings and history |
| `GET /expenses/:id/receipt` | Owner, their manager, admin | The receipt file |
| `PATCH /expenses/:id` | Owner | Correct details during review |
| `POST /expenses/:id/submit` | Owner | Send for approval |
| `DELETE /expenses/:id` | Owner | Delete before submitting |
| `GET /approvals?page=` | Manager, admin | Expenses waiting for their decision |
| `POST /expenses/:id/approve`, `POST /expenses/:id/reject` | Manager, admin | Decide |
| `GET/POST/PATCH /admin/users`, `POST /admin/users/:id/reset-password` | Admin | People |
| `GET/POST/PATCH /admin/teams` | Admin | Teams and their managers |
| `GET /admin/limits`, `PUT /admin/limits/:category` | Admin | Spending limits |
| `GET /admin/failed-jobs`, `POST /admin/failed-jobs/:id/retry`, `DELETE /admin/failed-jobs/:id` | Admin | Handle jobs that kept failing |

The web app checks the status every two seconds while a receipt is processing. That is enough for one short wait, so live connections are left out.

## 9. Screens

1. **Log in**
2. **My expenses:** list with status, and a button to add a receipt. On a phone it opens the camera
3. **Review:** receipt on one side, filled-in form on the other, with empty and doubtful fields marked
4. **Approvals:** the manager's list, with warnings visible
5. **Expense details:** receipt, details, warnings, decision and full history
6. **Admin:** people, teams, limits and failed jobs

## 10. Security

- Passwords hashed with Argon2, and login attempts limited
- New people get a temporary password that must be replaced at first login. People are deactivated, never deleted
- Session in an HTTP-only cookie, stored on the server so it can be ended, with cross-site requests blocked
- Permission checked on every request against the owner and team, not only the role
- Receipt files are private and served only after that check
- No secrets, receipt contents or personal data in logs
- API keys stay in environment variables and never reach the browser or the repository

## 11. Measuring AI accuracy

This is what separates ReceiptFlow from a demo.

- **Test set:** 100 receipts. Around 70 from the public [CORD dataset](https://github.com/clovaai/cord) (Indonesian receipts, CC BY 4.0, credit required) and 30 Indian receipts that you own, with personal details covered.
- **Labels:** checked by hand. CORD's released labels leave out shop information, so we add the merchant, and confirm the date, ourselves.
- **Fair test:** 30 receipts are for improving the prompt. The other 70 are used only for the reported score.
- **Score:** exact match for date, total, tax and currency. Merchant ignores capitals and punctuation. We also count wrong values separately from empty ones, because a wrong amount is worse than a blank.
- **Published in the README:** accuracy per field, cost per receipt, typical time, and examples it gets wrong.

No target is promised here. We report what we measure.

## 12. Cost

### AI

Prices from [Anthropic's price list](https://platform.claude.com/docs/en/about-claude/pricing), checked 24 December 2026. The estimate assumes 5,800 input tokens (the largest image size plus instructions) and 1,500 output tokens, so real one-page costs should usually be lower. Each extra PDF page adds to the cost.

| Model | Input / output per million tokens | Per receipt | One run of 100 |
|---|---|---|---|
| Claude Opus 5.6 | $4 / $20 | about $0.05 | about $5.30 |
| Claude Sonnet 5.6 | $2 / $10 | about $0.03 | about $2.70 |
| Claude Haiku 5.5 | $0.10 / $0.50 | about $0.001 | about $0.13 |

- We start with Opus 5.6, run the same test on all three, and choose from the results. The model is one setting.
- Running tests as a batch halves these prices.
- The API has no free tier. The smallest credit purchase is $5.
- Opus 5.6 requires 30-day data retention, which is another reason to use only sample receipts.
- Automated tests use saved replies and cost nothing.

### Hosting

Development runs entirely on your computer with Docker and costs nothing.

For AWS, one small server runs all the containers. RabbitMQ runs in one of those containers, so no managed message service is needed. With a single server there is one copy of each queue, which is fine for a demo; a real company would run three. New AWS accounts get $100 in credit and can earn up to $100 more, valid for six months; people who already had an account do not qualify. **I have not confirmed the server price,** so we check it on AWS's own page and agree a limit before creating anything.

The public demo uses sample receipts with saved results. Live AI reading is limited per day, so a visitor cannot run up your bill.

## 13. Testing

- **Unit:** checks, money handling, status changes
- **Integration:** API with real PostgreSQL and RabbitMQ in Docker
- **Failure tests:** duplicate event, crash before sending, worker stopped mid-job, RabbitMQ stopped and restarted, AI failure, two managers deciding at once
- **Permissions:** every route tried as the wrong person
- **End to end:** upload to approval in a browser
- All except the paid accuracy test run in GitHub Actions on every push

## 14. Build order

| Step | Result you can see |
|---|---|
| 1. Foundation | Repository, Docker setup, database, login and roles |
| 2. Upload | Receipts upload safely, and jobs appear in RabbitMQ |
| 3. AI reading | Details appear on the review screen |
| 4. Approval | Submit, approve, reject, warnings and audit history |
| 5. Accuracy | Test set, model comparison and published score |
| 6. Release | Deployment, demo and README. **Version 1 complete** |
| 7. Version 2 | Email notifications, then spending reports |

Steps 1 and 2 need no paid service. You review each step before the next one starts.

## 15. Left out on purpose

Paying people back, accounting software, several companies in one system, currency conversion, multi-level approval, a mobile app and Kubernetes. Each adds work without showing a new skill clearly.

## 16. Decisions and reasons

| Decision | Reason |
|---|---|
| RabbitMQ instead of Kafka | The work is separate jobs that need retries, not a stream to replay. It is also lighter to run |
| `amqplib` client | The long-standing Node.js library for RabbitMQ, last released this month |
| Only the API uses the database | One owner for the rules, and the AI worker cannot change an expense |
| Express | You know it already, so your learning time goes to RabbitMQ and PostgreSQL |
| PostgreSQL | Relations, transactions and constraints suit approvals, and CampusCart already shows MongoDB |
| Files on disk locally, S3 when deployed | One small interface, and no extra program to run locally |
| Original work only | No code, data or designs from any employer |

## 17. What you need to decide

1. **AI budget.** Suggested limit: $10 in total for version 1, bought only when step 3 starts.
2. **Hosting.** AWS, as planned, or Fly.io, which you already use. AWS adds a new skill to your resume.
3. **Test receipts.** Can you provide about 30 of your own, with names, phone and card numbers covered?
