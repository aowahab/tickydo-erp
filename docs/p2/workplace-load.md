# Workplace load rehearsal

The local PostgreSQL 17 rehearsal used four synthetic tenants with three companies each and 14,400 active workers overall. The fixture included four Dhaka reporting days, 43,200 lunch responses, 57,600 roster entries, and 4,800 desk bookings. Four independent connections made concurrent requests. Each round checked exact totals and tenant isolation.

| Operation | Calls | Median | p95 | Largest JSON response |
| --- | ---: | ---: | ---: | ---: |
| Lunch history, 4,800 entries for one company | 3,228 | 104.8 ms | 151.6 ms | 643,661 bytes |
| Desk booking report | 3,228 | 21.2 ms | 50.7 ms | 372 bytes |
| Empty transport schedule lookup | 3,228 | 14.3 ms | 26.8 ms | 109 bytes |
| Workplace overview for one company | 3,228 | 20.8 ms | 34.6 ms | 356 bytes |

The 240-second run completed 12,912 checked operations. A second 180-second run that included the lunch correction history query completed 6,928 checked operations. Its p95 measurements were 260.0 ms for Lunch history, 56.3 ms for the desk report, 33.4 ms for the empty transport schedule, and 41.4 ms for the workplace overview. Mobile browser regression checks overlapped the second run.

The script measures in-process API handling and JSON serialization. Deployment transport, browser rendering, representative contention, and larger report volumes remain separate acceptance checks.

To reproduce, set `TICKYONE_TEST_POSTGRES_DSN` to a disposable loopback PostgreSQL database after installing dependencies and run `node docs/p2/measure-workplace.cjs 240`. The script creates and removes an isolated schema. Without that variable it uses in-memory SQLite.
