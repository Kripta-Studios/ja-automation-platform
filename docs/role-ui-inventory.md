# Portal routes and role coverage

A Chromium desktop browser signed in as ten synthetic personas and visited every destination in their main, secondary, administration, security and personal navigation on 6 December 2026. All 134 visits returned HTTP 200 without a redirect to login. The table counts distinct visible main-content control labels on the fixture. The same label can occur on multiple controls. A dash means the role’s menu did not offer that destination. A rendered control can still require an approval, a record in the proper state or additional permission when submitted.

[Browser regression](../tests/e2e/role-ui-route-inventory.spec.ts) · [Navigation projections and shortcuts](../apps/portal/src/lib/portal-navigation.ts) · [Production browser observations](role-ui-audit.md)

## Desktop menu and controls

A crew chief has a worker login with an active project and colleague delegation. Back office uses a finance login with two independent settings. **Pay** governs visibility of worker compensation and **Approval** governs whether edits to approved records require owner review. BO columns use pay/approval in that order. Supplier coordinator and external technician navigation are additional workforce projections in the linked navigation source. They were outside this ten-persona browser run.

| Destination                | Owner | Worker | Crew chief | Manager | Auditor | Finance | BO off/off | BO off/on | BO on/off | BO on/on |
| -------------------------- | ----- | ------ | ---------- | ------- | ------- | ------- | ---------- | --------- | --------- | -------- |
| `/`                        | 33    | 7      | 9          | 7       | —       | 24      | 19         | 19        | 25        | 25       |
| `/accounting`              | 15    | —      | —          | —       | 9       | 15      | —          | —         | 15        | 15       |
| `/approvals`               | 14    | —      | —          | 14      | —       | 8       | 8          | 8         | 8         | 8        |
| `/audit`                   | 36    | —      | —          | —       | 36      | —       | —          | —         | —         | —        |
| `/billing`                 | 18    | —      | —          | —       | 13      | 17      | 15         | 15        | 17        | 17       |
| `/crew`                    | 3     | —      | 11         | —       | —       | —       | —          | —         | —         | —        |
| `/documents`               | 18    | —      | —          | 12      | —       | 13      | 13         | 13        | 13        | 13       |
| `/expenses`                | 20    | 3      | 3          | 5       | 18      | —       | 20         | 20        | 20        | 20       |
| `/finance/cash`            | 11    | —      | —          | —       | —       | 11      | 11         | 11        | 11        | 11       |
| `/finance/conversions`     | 3     | —      | —          | —       | —       | 3       | 3          | 3         | 3         | 3        |
| `/finance/subcontractors`  | 7     | —      | —          | —       | —       | 7       | —          | —         | 7         | 7        |
| `/finance?view=commercial` | 29    | —      | —          | —       | —       | 29      | —          | —         | 29        | 29       |
| `/finance?view=economic`   | —     | —      | —          | —       | 43      | —       | —          | —         | —         | —        |
| `/finance?view=overview`   | 31    | —      | —          | —       | 28      | 31      | 29         | 29        | 31        | 31       |
| `/ledger`                  | 44    | —      | —          | —       | 43      | 44      | 43         | 43        | 44        | 44       |
| `/manage`                  | 49    | —      | —          | —       | —       | —       | —          | —         | —         | —        |
| `/notifications`           | 24    | 2      | 15         | 2       | 2       | 2       | 2          | 2         | 2         | 2        |
| `/pay`                     | —     | 7      | 7          | 7       | —       | —       | —          | —         | —         | —        |
| `/planning`                | 81    | —      | —          | 65      | —       | —       | —          | —         | —         | —        |
| `/profile`                 | 67    | 61     | 61         | 61      | 53      | 61      | 61         | 61        | 61        | 61       |
| `/projects`                | 119   | —      | —          | 63      | 73      | 96      | 96         | 96        | 96        | 96       |
| `/projects?view=clients`   | 31    | —      | —          | —       | —       | —       | —          | —         | —         | —        |
| `/projects?view=team`      | 15    | —      | —          | 8       | —       | —       | —          | —         | —         | —        |
| `/reports`                 | 37    | 22     | 34         | 29      | —       | —       | —          | —         | —         | —        |
| `/supplier`                | 11    | —      | —          | —       | —       | —       | —          | —         | —         | —        |
| `/time`                    | 19    | 15     | 17         | 19      | 16      | —       | 19         | 19        | 19        | 19       |

The fixture also exercised three workflows through actual forms. The owner granted a crew delegation, and the chief entered shared and individual hours. A chief entered a colleague’s expense without gaining visibility of that colleague’s reimbursement. A worker opened single and bulk expense capture with the selected project and day preserved. Money-sensitive operations such as issuing an invoice were outside these three workflow checks. [Crew time](../tests/e2e/crew-leader-time.spec.ts) · [Crew expenses](../tests/e2e/crew-expense-intake.spec.ts) · [Worker expense navigation](../tests/e2e/worker-expense-entry-navigation.spec.ts)

## Phone and account navigation from source

The table uses the same navigation functions as the application shell. Conditional features can depend on assignments or grants.

| Role                            | Phone bar                           | Account menu                              |
| ------------------------------- | ----------------------------------- | ----------------------------------------- |
| Owner                           | Home, Approve, Time, Invoices       | Documents, Profile, Notifications         |
| Worker                          | Today, Time, Expenses, Reports      | My Pay, Profile, Notifications            |
| Crew chief                      | Today, Time, Crew hours, Expenses   | My Pay, Profile, Notifications            |
| Manager                         | Home, Approve, Time, Projects       | Documents, My Pay, Profile, Notifications |
| Finance                         | Home, Money, Projects, Invoices     | Documents, Profile, Notifications         |
| Auditor                         | Money, Invoices, Payments, Projects | Profile, Notifications                    |
| Back office, worker pay hidden  | Home, Time, Expenses, Invoices      | Documents, Profile, Notifications         |
| Back office, worker pay visible | Home, Time, Expenses, Invoices      | Documents, Profile, Notifications         |
| Supplier coordinator            | My team, Operational report         | Profile                                   |
| External technician             | Time, Expenses, Reports             | Profile                                   |

## Source inventory of page templates

Paths below are relative to the portal. The section router serves Time, Reports, Expenses, Projects, Pay, Documents, Notifications, Profile, Planning, Approvals, Billing, Finance, Ledger, Accounting and Audit. Its action registry connects role-aware form submissions to their server implementations. Dedicated pages with a record ID or token require a matching record or invitation. Their presence in source does not establish a successful visit to that record as any particular role. [Section actions](../apps/portal/src/routes/app/%5Bsection%5D/section-actions.ts) · [Section loader](../apps/portal/src/routes/app/%5Bsection%5D/section-load.ts)

| Route                        | Implementation                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `/`                          | [Page controls](../apps/portal/src/routes/app/+page.svelte)                               |
| `/[...rest]`                 | [Page controls](../apps/portal/src/routes/app/%5B...rest%5D/+page.svelte)                 |
| `/[section]`                 | [Page controls](../apps/portal/src/routes/app/%5Bsection%5D/+page.svelte)                 |
| `/billing/invoices/[id]`     | [Page controls](../apps/portal/src/routes/app/billing/invoices/%5Bid%5D/+page.svelte)     |
| `/clients/[id]`              | [Page controls](../apps/portal/src/routes/app/clients/%5Bid%5D/+page.svelte)              |
| `/crew`                      | [Page controls](../apps/portal/src/routes/app/crew/+page.svelte)                          |
| `/crew/time/[id]`            | [Page controls](../apps/portal/src/routes/app/crew/time/%5Bid%5D/+page.svelte)            |
| `/document-unavailable`      | [Page controls](../apps/portal/src/routes/app/document-unavailable/+page.svelte)          |
| `/expenses/[id]`             | [Page controls](../apps/portal/src/routes/app/expenses/%5Bid%5D/+page.svelte)             |
| `/finance/cash`              | [Page controls](../apps/portal/src/routes/app/finance/cash/+page.svelte)                  |
| `/finance/conversions`       | [Page controls](../apps/portal/src/routes/app/finance/conversions/+page.svelte)           |
| `/finance/preview`           | [Page controls](../apps/portal/src/routes/app/finance/preview/+page.svelte)               |
| `/finance/ready`             | [Page controls](../apps/portal/src/routes/app/finance/ready/+page.svelte)                 |
| `/finance/settlements/[id]`  | [Page controls](../apps/portal/src/routes/app/finance/settlements/%5Bid%5D/+page.svelte)  |
| `/finance/subcontractors`    | [Page controls](../apps/portal/src/routes/app/finance/subcontractors/+page.svelte)        |
| `/help`                      | [Page controls](../apps/portal/src/routes/app/help/+page.svelte)                          |
| `/invite/[token]`            | [Page controls](../apps/portal/src/routes/app/invite/%5Btoken%5D/+page.svelte)            |
| `/login`                     | [Page controls](../apps/portal/src/routes/app/login/+page.svelte)                         |
| `/login/two-factor`          | [Page controls](../apps/portal/src/routes/app/login/two-factor/+page.svelte)              |
| `/manage`                    | [Page controls](../apps/portal/src/routes/app/manage/+page.svelte)                        |
| `/manage/worker-pay`         | [Page controls](../apps/portal/src/routes/app/manage/worker-pay/+page.svelte)             |
| `/mfa-enrollment`            | [Page controls](../apps/portal/src/routes/app/mfa-enrollment/+page.svelte)                |
| `/notifications/[id]`        | [Page controls](../apps/portal/src/routes/app/notifications/%5Bid%5D/+page.svelte)        |
| `/projects/[id]`             | [Page controls](../apps/portal/src/routes/app/projects/%5Bid%5D/+page.svelte)             |
| `/projects/[id]/calculation` | [Page controls](../apps/portal/src/routes/app/projects/%5Bid%5D/calculation/+page.svelte) |
| `/projects/[id]/closeout`    | [Page controls](../apps/portal/src/routes/app/projects/%5Bid%5D/closeout/+page.svelte)    |
| `/reports/[id]`              | [Page controls](../apps/portal/src/routes/app/reports/%5Bid%5D/+page.svelte)              |
| `/reports/period/[id]`       | [Page controls](../apps/portal/src/routes/app/reports/period/%5Bid%5D/+page.svelte)       |
| `/reports/review`            | [Page controls](../apps/portal/src/routes/app/reports/review/+page.svelte)                |
| `/restricted`                | [Page controls](../apps/portal/src/routes/app/restricted/+page.svelte)                    |
| `/supplier`                  | [Page controls](../apps/portal/src/routes/app/supplier/+page.svelte)                      |
| `/supplier/report`           | [Page controls](../apps/portal/src/routes/app/supplier/report/+page.svelte)               |
| `/time/[id]`                 | [Page controls](../apps/portal/src/routes/app/time/%5Bid%5D/+page.svelte)                 |
| `/workflow`                  | [Page controls](../apps/portal/src/routes/app/workflow/+page.svelte)                      |
| `/workflow/capture`          | [Page controls](../apps/portal/src/routes/app/workflow/capture/+page.svelte)              |
| `/workflow/cases/[id]`       | [Page controls](../apps/portal/src/routes/app/workflow/cases/%5Bid%5D/+page.svelte)       |

## Contextual access

| Screen or action                          | Access condition                                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Crew                                      | An active delegation lets the chief record work for assigned colleagues. Owner accounts manage those delegations. |
| Worker hours, expenses, pay and reports   | Record ownership, assigned project and lifecycle determine available editing or review controls.                  |
| Project details, calculation and closeout | Project scope applies. Commercial and worker-pay visibility apply to financial panels.                            |
| Billing, Finance, Ledger and Accounting   | Owner, finance and auditor have distinct access. Actions also depend on record status and pay visibility.         |
| Approval and audit                        | Approvals have owner, manager and finance paths. Audit navigation is available to owner and auditor.              |
| Management and worker pay                 | Owner administration. Worker-pay access for back-office staff is separately granted.                              |
| Personal notifications                    | Opening an individual notification can mark it read. The live read-only census skips that route.                  |
| Supplier and team reporting               | Supplier workforce profile and assignment scope govern dedicated team and reporting views.                        |

## Other user-facing entry points

- `/billing/invoices/[id]/preview-style`
- `/documents/[id]`
- `/expenses/export`
- `/finance/subcontractors/export`
- `/help/[manual]/download`
- `/manifest.webmanifest`
- `/profile/password`
- `/projects/assignment-terms`
- `/projects/delete-preview`
- `/reports/[id]/preview`
- `/reports/period/[id]/preview`
- `/service-worker.js`
- `/supplier/report.csv`
- `/time/overview-export`

## Reproduction and production evidence

Set **JA_RUN_ROLE_UI_CENSUS=1** and run **pnpm exec playwright test tests/e2e/role-ui-route-inventory.spec.ts --project=desktop** on a dedicated fixture. The opt-in isolates its changes to worker delegation and back-office grants from other browser tests. Playwright attaches the synthetic per-page control list. The public website and its contact or inquiry submissions are outside the authenticated portal.

The manual **Production read-only role UI census** workflow targets one designated role on main using the protected production-qa environment. It verifies the authenticated account and, for the chief, an active delegation before inventorying linked page templates and visible controls. One example of each record template and supported view is sampled. Reports contain route templates, fixed action words and aggregate counts. No production authenticated result is asserted here without a successful workflow artifact. [Workflow](../.github/workflows/production-role-ui-census.yml) · [Inspection script](../scripts/production-role-ui-census.mjs)

## Isolated deployment verification on the production host

On 6 December 2026 three separate Chromium sessions signed in through the normal employee form on the VPS. Each used the exact deployed portal image, with an isolated synthetic SQLite database and document directory. SSH forwarded the browser to the test container on an internal network. Loopback authentication used the development origin setting. This verifies the deployed image and the three synthetic identities. The public domain, its authentication policy and operational database require separate canonical evidence.

| Identity verified after form submission | Sampled linked routes, all HTTP 200 | Opened native disclosures | Deidentified evidence                                                                |
| --------------------------------------- | ----------------------------------: | ------------------------: | ------------------------------------------------------------------------------------ |
| Owner                                   |                                  50 |                       236 | [Owner route and control counts](evidence/role-ui-census-2026-12-06/owner.json)      |
| Worker without delegation               |                                  13 |                        24 | [Worker route and control counts](evidence/role-ui-census-2026-12-06/worker.json)    |
| Worker with active crew delegation      |                                  14 |                        27 | [Crew chief route and control counts](evidence/role-ui-census-2026-12-06/chief.json) |

After sign-in the browser visited visible links and opened native disclosures. The census blocked writes and notification-detail views that mark a notification read. On the deployed image, the owner’s Ready to invoice page returned 200 and displayed controls but lacked a main landmark. The working branch adds that landmark.

### Temporary resource register

| Resource                             | Scope and cleanup verification                                                                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Portal image                         | Read the running portal image ID, sha256:0725c4e5ff694631496d249b5eac4a72d8800f974323ed17c196f6bfc1c17fb4. No replacement or restart of the operational portal.                                                                                                                |
| QA container                         | Created and removed ja-census-a56f. Verified that no container bearing its dedicated audit label remained.                                                                                                                                                                     |
| Internal Docker network              | Created and removed ja-census-a56f-net. Verified that no network bearing its dedicated label remained. The container had no production mounts or mail credentials.                                                                                                             |
| Test database and documents          | Copied a disposable synthetic fixture containing the test users, project, assignments and crew grant to /tmp/ja-census-a56f. Removed the container before deleting its file tree and explicitly checked that the directory no longer existed. Removed the local transfer copy. |
| Browser sessions, tunnel and scripts | Closing each isolated browser released its session locally. Removing the synthetic database removed server-side test sessions. Verified the temporary setup and cleanup scripts were absent and the local SSH forwarding socket closed.                                        |
| Operational portal                   | The operational sign-in page returned HTTP 200 after cleanup. No QA accounts or transactions were added to its database. Its operational audit records were preserved.                                                                                                         |
