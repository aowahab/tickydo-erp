# TickyOne examination load rehearsal

The local PostgreSQL 17 rehearsal exercised 1,200 fictional candidates across four tenants and 12 companies. Sixteen independent PostgreSQL connections started exams, saved answers, checked stale writes, resumed, submitted, and retried submissions. Each paper contained seven multiple-choice questions and one written question. All candidates finished this scripted sequence in 12.74 seconds. Receipt checks continued for three minutes.

| API operation | Calls | Median | p95 |
| --- | ---: | ---: | ---: |
| Start | 1,200 | 28.41 ms | 57.53 ms |
| Save answers | 1,200 | 25.98 ms | 46.91 ms |
| Reject a stale save | 1,200 | 21.02 ms | 39.96 ms |
| Read status or receipt | 23,248 | 28.08 ms | 66.59 ms |
| Submit or replay a submission | 2,400 | 24.66 ms | 48.88 ms |

All 29,249 calls passed their checks, including one rejected unknown invitation. The script compared all stored written answers and receipts with their assigned tenant, company, and candidate. The candidate API withheld answer keys, rubrics, and unreleased results.

Install the project dependencies and set `TICKYONE_TEST_POSTGRES_DSN` to a disposable loopback PostgreSQL instance. Run `node --no-warnings docs/p3/measure-exams.cjs 180`. The script creates and drops a dedicated synthetic schema. Timing includes application handling and local PostgreSQL. Hosted HTTP latency, wider networks, production instance sizing and exam support are separate acceptance checks.
