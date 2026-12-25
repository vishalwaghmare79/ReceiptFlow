# ReceiptFlow design

Status: steps 1 to 5 of the build order were finished on 25 December 2026, and the app is live. Kafka was confirmed as the message system the same day.

ReceiptFlow turns a photo of a receipt into an expense that a manager can approve. An employee uploads the receipt, AI fills in the details, the employee corrects them, and a manager decides. Every step is recorded.

The rule behind the design: **AI fills in the form, and people make the decisions.**

## 1. Who uses it

| Role | Can do |
|---|---|
| Employee | Upload receipts, correct details, submit, see their own expenses |
| Manager | Everything an employee can, plus approve or reject expenses from their own team |
| Admin | Manage users, teams and spending limits, read the audit history, and decide on managers' expenses |

Nobody can approve their own expense. A manager's own expenses go to an admin, and an admin's go to another admin. Admins also decide when the employee's team has no manager.

## 2. How an expense moves

```mermaid
stateDiagram-v2
    [*] --> PROCESSING: receipt uploaded
    PROCESSING --> NEEDS_REVIEW: AI finished or failed
    NEEDS_REVIEW --> SUBMITTED: employee confirms details
    SUBMITTED --> APPROVED: manager approves
    SUBMITTED --> REJECTED: manager rejects with a reason
    PROCESSING --> DELETED: employee deletes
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
    API -- receipt.uploaded --> K{{Kafka}}
    K --> AI[AI worker]
    AI --> Files
    AI --> Service[Any AI service]
    AI -- receipt.extracted --> K
    K --> API
    K -- expense.decided --> N[Notification worker]
    N --> Email[Email]
```

| Part | Responsibility | Built with |
|---|---|---|
| `apps/web` | Screens | React, TypeScript, Vite, Tailwind CSS |
| `apps/api` | Login, permissions, uploads, rules, approvals. The only service that uses the database | Node.js, Express, TypeScript, Prisma |
| `apps/ai-worker` | Reads one receipt and returns checked data. Has no database access | Node.js, TypeScript, AI SDK |
| `apps/notifier` | Sends decision emails (version 2) | Node.js, TypeScript |
| `packages/events` | Event definitions shared by every service | Zod |
| `packages/platform` | Kafka and file storage code shared by every service | TypeScript |

Everything lives in one repository. Each service has its own Docker image and can be deployed or restarted alone.

### Why Kafka, honestly

Reading a receipt is slow and can fail, so it must not run inside the upload request. A simple job queue such as RabbitMQ would handle that much, and would be lighter to run. Kafka earns its place through three things we use and show:

- several services read the same events independently, so adding emails or reports needs no change to the API
- events are kept for seven days, so they can be replayed after fixing a bug
- a stopped worker continues from where it left off

At this size Kafka is more than the load needs. The README says so, because an interviewer will ask.

## 4. Events

Every event uses `expenseId` as its Kafka key, so events for one expense stay in order. Each topic has three partitions, which lets up to three workers share the load.

| Topic | Sent by | Read by | When |
|---|---|---|---|
| `receipt.uploaded.v1` | API | AI worker | A receipt is stored |
| `receipt.extracted.v1` | AI worker | API | Reading finished, successfully or not |
| `expense.decided.v1` (version 2) | API | Notifier | A manager approves or rejects |
| `receipt.uploaded.dlq.v1` | AI worker | API | Every attempt at a receipt failed |

The API copies events from the last topic (the dead-letter topic) into the `failed_jobs` table, where an admin can retry or remove each one.

The sender waits until Kafka has stored each event. A worker marks an event as done only after its result is safely sent.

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
| The API saves an expense but crashes before sending the event | **Outbox:** the expense and its event are saved in one database transaction. A small loop sends unsent events, and marks one as sent only after Kafka confirms it |
| A worker crashes halfway through a receipt | The event was not marked as done, so Kafka gives it to the next worker |
| A file crashes or hangs the picture or PDF library | It runs in a separate process. That upload is refused, and the API carries on |
| Kafka is down | Uploads still work. Events wait in the outbox and are sent when it returns |
| Kafka delivers an event twice | **Inbox:** the API stores each handled `eventId` with a unique constraint and ignores repeats |
| A repeat would pay for the AI twice | The worker saves its result beside the receipt file and reuses it |
| The AI service is slow or busy | The worker waits and tries again, three attempts in all |
| The key is wrong, missing or out of credit | Trying again would not help, so it fails at once and the employee types the details |
| Every attempt fails | The event goes to the dead-letter topic, and the API is told so the employee can type the details |
| The AI replies in the wrong shape | The reply is checked before use, and counts as a failed attempt |
| Two managers decide at once | The update succeeds only if the expense is still `SUBMITTED`. The second manager sees what happened |
| An expense waits in `PROCESSING` too long | After five minutes, a check moves it to `NEEDS_REVIEW` |
| The AI result arrives after that | It fills the form only if the employee has not saved anything yet. It is always kept in `extractions` |

This setup gives at-least-once delivery. We do not claim "exactly once"; repeats are made harmless instead.

## 6. Reading a receipt

1. The API accepts JPEG, PNG, WebP or PDF, up to 10 MB and 5 pages, and checks the real file type rather than the name.
2. The file is opened in a separate helper process with no access to the database or secrets, so a harmful file cannot stop the API. Images are rotated, resized and saved again, which also removes hidden data such as GPS location.
3. The worker sends the file to the chosen AI service with a fixed output schema.
4. Code, not AI, then checks the result.

### Choosing the AI service

The AI service is a setting, not part of the design. Changing it means editing these values, with no code changes:

| Setting | Example |
|---|---|
| `AI_PROVIDER` | `google`, `anthropic`, `openai` or `compatible` |
| `AI_MODEL` | `gemini-3.5-flash-lite` |
| `AI_API_KEY` | The key for that service |
| `AI_BASE_URL` | Only for `compatible`: any service that copies OpenAI's format, such as Groq, OpenRouter or a model on your own computer |

The chosen model must be able to read pictures. Some services do not accept PDFs, and those receipts are then typed by hand. Every result records which model produced it.

### Checks written in code

| Check | Result |
|---|---|
| Same file already uploaded | Warning: exact duplicate |
| Same merchant, date and total in the company | Warning: possible duplicate |
| Total above the category limit | Warning: over limit. Limits are in rupees, so other currencies get a warning that the limit was not checked |
| Date in the future, or older than 90 days | Warning: check the date |
| Tax greater than the total | Warning: check the amounts |
| Any required field missing | Employee must fill it before submitting |

Warnings go to the manager. They never reject anything automatically. They are worked out once, when the expense is submitted, so later changes to a limit do not rewrite them.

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
| `expenses` | id, employee_id, team_id, status, merchant, purchased_on, currency, total_minor, tax_minor, category, edited_at, submitted_at, warnings, decided_by, decided_at, reject_reason |
| `receipts` | id, expense_id, file_key, file_hash, mime_type, page_count |
| `extractions` | id, expense_id, status, event_id (unique), model, fields, input_tokens, output_tokens, duration_ms, error |
| `audit_log` | id, expense_id, actor_id, action, before, after, created_at |
| `category_limits` | category, max_total_minor |
| `outbox` | id, event_id (unique), topic, key, payload, created_at, sent_at |
| `inbox` | event_id (unique), handled_at |
| `demos` | id, created_at. `users` and `teams` have a demo_id when they belong to a visitor's copy |
| `failed_jobs` | id, topic, event, error, failed_at, resolved_at |

- `extractions` keeps what the AI said, and `expenses` keeps what the employee confirmed. Comparing them shows how often people correct the AI.
- `audit_log` can only be added to. The API's database user has no permission to change or delete its rows.

## 8. API

| Method and path | Who | Purpose |
|---|---|---|
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password` | Everyone | Session and own password |
| `POST /expenses` | Employee | Upload a receipt and create an expense |
| `GET /expenses?status=&page=` | Employee | Own expenses |
| `GET /expenses/:id` | Owner. After submitting, also their manager and admins | Details, warnings and history |
| `GET /expenses/:id/receipt` | Same people | The receipt file |
| `PATCH /expenses/:id` | Owner | Correct details during review |
| `POST /expenses/:id/submit` | Owner | Send for approval |
| `DELETE /expenses/:id` | Owner | Delete before submitting. The file is removed, and the history stays |
| `GET /approvals?page=` | Manager, admin | Expenses waiting for their decision |
| `POST /demo`, `POST /demo/switch`, `GET /demo/receipts`, `POST /demo/receipts/:shop` | Visitors | Start a private demo, change sides, add a sample receipt |
| `GET /company-expenses?status=&category=&teamId=&month=&page=`, `GET /company-expenses/totals?groupBy=` | Manager, admin | Submitted expenses of their teams, or of everyone, and their totals |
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
5. **Company or team expenses:** everything submitted, with filters and totals
6. **Expense details:** receipt, details, warnings, decision and full history
7. **Admin:** people, teams, limits and failed jobs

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

- **Test set:** 70 receipts from the public [CORD dataset](https://github.com/clovaai/cord) (Indonesian receipts, CC BY 4.0, credit required). Its authors blurred the shop names and dates, so only totals and tax can be scored. About 30 Indian receipts, with personal details covered, are still needed to score shop names and dates.
- **Labels:** CORD's own, compared with the pictures by hand.
- **Fair test:** 20 receipts were for practice. The other 50 were read once, for the published score.
- **Score:** an amount must match exactly. Wrong values are counted separately from empty ones, because a wrong amount is worse than a blank.

The result of 25 December 2026 and its limits are in [accuracy/README.md](../accuracy/README.md).

## 12. Cost

### AI

We start on **Google's free tier** with Gemini 3.5 Flash-Lite, which costs nothing. Its [terms](https://aistudio.google.com/docs/terms) say that Google uses what is sent to improve its products and that people may read it, so it may only receive sample receipts. Google does not publish the daily limits for this model; AI Studio shows them for your account.

For real company receipts, a paid service is needed. Some paid prices, checked on 25 December 2026, assuming 5,800 input and 1,500 output tokens for a one-page receipt. The accuracy test later used far fewer, about 1,150 and 60, so real costs are lower:

| Model | Input / output per million tokens | Per receipt | One run of 100 |
|---|---|---|---|
| Gemini 3.5 Flash-Lite | $0.30 / $2.50 | about $0.005 | about $0.55 |
| Claude Haiku 5.5 | $0.10 / $0.50 | about $0.001 | about $0.13 |
| Claude Sonnet 5.6 | $2 / $10 | about $0.03 | about $2.70 |
| Claude Opus 5.6 | $4 / $20 | about $0.05 | about $5.30 |

- The accuracy test in section 11 can compare any of them, because the model is a setting.
- Automated tests use a stand-in for the AI service and cost nothing.

### Hosting

Development runs entirely on your computer with Docker and costs nothing.

The project is hosted on **Fly.io's Free plan**, which includes $5 of usage a month. One small server (1 GB of memory, in Singapore) runs PostgreSQL, Kafka, the API and the AI worker. It sleeps when nobody is using it.

Fly has no spending cap: past $5 it charges for the whole month. So the server counts the hours it is awake and stops itself at 50 a month, which is about $0.90 of usage by our estimate. The database is backed up by Fly's daily copies of the disk.

A real company would run these parts separately, with three copies of each event in Kafka. That would cost far more than a portfolio project needs.

The public demo uses sample receipts with prepared results, so a visitor never uses the AI service. Each visitor gets a private copy of a sample company, which is deleted after a day.

## 13. Testing

- **Unit:** checks, money handling, status changes
- **Integration:** API with real PostgreSQL and Kafka in Docker
- **Failure tests:** duplicate event, crash before sending, worker stopped mid-job, Kafka stopped and restarted, AI failure, two managers deciding at once
- **Permissions:** every route tried as the wrong person
- **End to end:** upload to approval in a browser
- All except the paid accuracy test run in GitHub Actions on every push

## 14. Build order

| Step | Result you can see |
|---|---|
| 1. Foundation | Repository, Docker setup, database, login and roles |
| 2. Upload | Receipts upload safely, and events reach Kafka |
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
| Kafka instead of RabbitMQ | It is a skill you want to show, and we use what it is good at: replay and several independent readers. The cost is more memory and setup |
| AI SDK instead of one company's library | One piece of code works with Gemini, Claude, OpenAI and compatible services, so a key can be swapped at any time |
| Confluent's Kafka client | KafkaJS has had no release since February 2023. Confluent's was updated this month and has a similar API |
| Only the API uses the database | One owner for the rules, and the AI worker cannot change an expense |
| Express | You know it already, so your learning time goes to Kafka and PostgreSQL |
| PostgreSQL | Relations, transactions and constraints suit approvals, and CampusCart already shows MongoDB |
| Files on disk locally, S3 when deployed | One small interface, and no extra program to run locally |
| Original work only | No code, data or designs from any employer |

## 17. What you need to decide

1. **AI budget.** None for now, because we use Google's free tier with sample receipts. A paid service needs a limit agreed first.
2. **Hosting.** Fly.io's Free plan, chosen on 25 December 2026 to keep the cost at zero. AWS can come later.
3. **Test receipts.** Can you provide about 30 of your own, with names, phone and card numbers covered?
