# Portal element-level browser audit

The registry follows the owner, worker and delegated crew chief through the English desktop portal. A row is one DOM element, label and screen-state combination. An amount printed inside a button can have a row for its text and another for the button. The denominator therefore measures element observations, not the number of unique business operations.

## Release 1dc77ea8 on 6 December 2026

Chromium signed in through the ordinary login form as a synthetic owner, delegated crew chief and ordinary worker. The production host ran a separate copy of the active portal image, `sha256:0241beed455ad4175950118369fb40b5a79513986781614ad5fd04838682ff66`, with synthetic accounts, projects, receipts, time entries and invoices. The role and identity were checked after login. The fixture used its own database, document directory and internal Docker network.

[Filterable workbook](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/role-elements.xlsx) · [Full compressed CSV](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/elements.csv.gz) · [Totals by role](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/totals.json) · [Interactions by method](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/interactions.json) · [Representative click sequences](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/representative-clicks.json)

The final workbook contains **44,082 element observations** across **175 role/view URLs**, all returning HTTP 200. Of 17,506 action observations, 2,471 received a browser pointer click and another 146 received a DOM disclosure activation. The remaining 14,889 action observations are individually marked with a reason in `actionDisposition`. The 442 plain-value gap observations are candidates for review, including original line items and values with nearby links.

| Persona | Views | Elements | Pointer clicks | DOM activation only | Unclicked actions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Owner | 142 | 38,231 | 1,983 | 139 | 13,326 |
| Worker | 15 | 2,474 | 192 | 2 | 673 |
| Delegated crew chief | 18 | 3,377 | 296 | 5 | 890 |

The `interactionEvidence` column distinguishes a browser pointer click, a native DOM disclosure activation, and a visible occurrence whose destination was exercised elsewhere. Source screens loaded the full application. Link probes preserved the source disclosure by opening the advertised address in a separate tab and comparing its path, supplied query parameters and fragment. The destination-only tab could read the server-rendered heading. Focusing a field confirms focus only.

Ordinary same-tab clicks independently verified the project overview’s **Expenses this month** and **Open invoices** tiles. Both opened the requested tab and its heading in the same project. On the worker Reports screen, **Quick date filters → Today** exposed the daily panel but lost the advertised date parameters, view and fragment. [Contextual readbacks](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/contextual-clicks.json)

A follow-up restored source screens for 38 previously unverified link occurrences. Ordinary pointer clicks verified 27 exact destinations and three canonical Clients redirects. Three project tiles reached the advertised project and tab with differences in additional query parameters. Five occurrences could not be restored for a click. [Per-control ordinary navigation results](evidence/element-inventory-2026-12-06/deployed-1dc77ea8/ordinary-navigation.json)

The workbook deduplicates checkpoints from the same fixture by role, normalized URL, UI state, selector, kind and label. It retains the observed result with the strongest evidence for each occurrence. The audit covers the English desktop interface and screens discoverable from the seeded records. The template scope and review categories list unrepresented states, write operations, disabled actions and controls awaiting direct verification. Saving, sending, deleting, payout and external download actions require separate targeted tests.

The dedicated container, internal network, temporary database, documents and remote setup scripts were removed at 14:03:10 UTC. Local transfer and credential files, exploratory browser output and the SSH forwarding listener were removed and checked. The public alias root and the canonical login both returned HTTP 200.

## Deployed image on 6 December 2026

The production VPS hosted a separate synthetic tenant using the exact portal image that was running when the audit started, sha256:0725c4e5ff694631496d249b5eac4a72d8800f974323ed17c196f6bfc1c17fb4. The registry records 32,990 element observations and 1,093 actual pointer clicks. The browser reached 164 application URLs with HTTP 200. One collector-generated URL returned HTTP 404 when an SVG link attribute was incorrectly treated as text. The Routes sheet identifies this separately; the affected chart targets remain unverified in this run.

| Persona    | Application views returning 200 | Element observations | Actual clicks |
| ---------- | ------------------------------: | -------------------: | ------------: |
| Owner      |                             132 |               28,750 |           944 |
| Worker     |                              15 |                1,840 |            68 |
| Crew chief |                              17 |                2,400 |            81 |

[Download the filterable workbook](evidence/element-inventory-2026-12-06/deployed/role-elements.xlsx) · [Download all rows as compressed CSV](evidence/element-inventory-2026-12-06/deployed/elements.csv.gz) · [Machine-readable totals](evidence/element-inventory-2026-12-06/deployed/totals.json)

The registry contains 637 direct-action gap observations. The same amount or label can recur in several roles, states or project examples. Many plain amounts have another link in the same row. The Triage sheet separates these cases from amounts without nearby controls. A focused test on the current source confirmed that the owner’s **Project details** disclosure on a project’s Settings tab closes and reopens after hydration; the initially sampled closed state alone does not establish a defect.

The isolated Docker container **ja-elem-e2c2**, its internal network **ja-elem-e2c2-net**, the synthetic database and document directory under **/tmp/ja-elem-e2c2**, temporary setup and cleanup scripts, transfer database, and SSH forwarding socket were removed. The host checks found no remaining container or network with the run’s dedicated label. The operational login returned HTTP 200 afterward. The test did not mount the operational database, mail credentials or customer documents.

## Local source comparison

The independently built **e3cb6ef** checkout predates PR7. Chromium recorded 27,067 element observations and 857 actual clicks across the owner, worker and crew-chief contexts. The first collection obtained 131 HTTP 200 responses. Seventeen additional role/view combinations timed out during collection and were individually opened with HTTP 200 on follow-up; they have availability evidence without full per-element observations. The same SVG-collector artifact appears once in the raw route attempts. A focused pointer test subsequently clicked all three painted owner-home chart segments and reached the corresponding Cash views for not due, payable and unconfirmed items.

[Download the local comparison workbook](evidence/element-inventory-2026-12-06/source-e3cb6ef/role-elements.xlsx) · [Download all local rows](evidence/element-inventory-2026-12-06/source-e3cb6ef/elements.csv.gz) · [Targeted navigation and chart readbacks](evidence/element-inventory-2026-12-06/source-e3cb6ef/readbacks.json) · [Local totals](evidence/element-inventory-2026-12-06/source-e3cb6ef/totals.json)

## Remediation against the baseline

Use the observation ID to find the original selector, visible text and surrounding controls in the deployed workbook. The changes below were tested with synthetic records. They are separate from the deployed baseline and the local e3cb6ef comparison.

| Original observation                                                           | Implemented behavior                                                                                    | Evidence                                                                                                                                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Worker Time **135d6bc7953890a9**, This week                                    | Opens the same week and protects an unsaved entry.                                                      | [Worker statement and weekly hours browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/2c2b87f/tests/e2e/worker-statement-sources.spec.ts) |
| Crew chief **f3ccc80fcec3d012**, Week total                                    | Opens the person-by-date grid. A day opens that day’s saved records.                                    | [Crew hours browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/2c2b87f/tests/e2e/crew-leader-time.spec.ts)                                |
| Owner Billing **640da4319b7c8194**, Invoices table amount                      | The saved total opens the exact invoice calculation. The outstanding balance opens the balance section. | [Invoice register browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/b58006c/tests/e2e/combined-invoice-detail.spec.ts)                   |
| Owner Money **0fd579ac36933db6**, Income for a project                         | Project amounts open the project calculation and its dated contributors.                                | [Money source-actions browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/7bf7a83/tests/e2e/owner-money-source-actions.spec.ts)            |
| Worker project **63b29e63dbdb99db**, Published schedule daily duration         | A day opens its shift details within the viewer’s assignment.                                           | [Project weekday schedule browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/4da24e1/tests/e2e/project-weekday-schedule-actions.spec.ts)  |
| Owner forecast **461c733135bde5b4**, expected ETC direct cost                  | Forecast and profit amounts expose their calculated operands and corresponding project figures.         | [Cash and forecast browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/2997391/tests/e2e/cash-forecast-amounts.spec.ts)                    |
| Owner period report **3d700de03a836869**, 72 h                                 | The approved-hours total opens contributing rows from the saved report.                                 | [Saved period browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/b7ace77/tests/e2e/period-snapshot-hours.spec.ts)                         |
| Owner Approvals **b0a7066585c1ff81**, Showing 1 of 1 week · 9:00 h · 2 entries | The aggregate opens its contributing hours.                                                             | [Approval and time aggregate browser test](https://github.com/Kripta-Studios/ja-automation-platform/blob/3834459/tests/e2e/hours-approval-total-sources.spec.ts)   |

Independent, settled-state browser checks successfully opened, closed and reopened **More**, **Remove expertise** and **Finance & control** with the pointer, Enter and Space. The project Settings **Project details** element also closed and reopened on the same DOM node. Immediate closed-state observations in the registry remain unverified.

## Reading the registry

Open **Coverage** for persona totals, **Review categories** to separate informational copy, statuses, inputs, disabled actions and drilldown candidates, and **Routes** to see HTTP results. **Template scope** records source page templates without a rendered example. The three role sheets hold the full observations. Each element has a stable observation ID, a CSS selector unique in the observed DOM, section or row context, expected behavior, click flag and observed result.

- **clicked** records the browser’s action on that exact control. An observed disabled state passes that specific check without a click. Text inside a verified control can inherit its observed behavior while retaining a false click flag.
- **equivalentClickId** links an unclicked anchor to a successful click on another anchor with the same advertised destination, role and captured screen state. **targetRendered** indicates that independent navigation reached that route. Neither column counts as a click on the original control.
- **gap** on a plain amount or duration means the value lacked an enclosing operable control. Review **nearbyControls** for possible sibling controls on the same row or card. A neighboring control requires separate verification of its business meaning. Zero balances, plain nonzero values without a neighboring control, and plain values with a nearby control have separate review categories.
- **unverified** includes informational text whose underlying calculation was never reconciled, untested form submissions, and clicks whose destination or result was inconclusive. The inventory reads form labels and rendered controls. It does not assert that saving every possible input, issuing invoices, changing a ledger or transitioning every status succeeded.

The browser logs in through the ordinary sign-in form and checks the account and role. Chief scope additionally requires the normal crew navigation link after sign-in. It follows same-origin workspace links, groups repeated record IDs by template, captures visible content before and after accessible disclosures, and exercises selected non-submitting dialogs and representative navigation links. HTTP requests after sign-in are limited to GET and HEAD. Notification details that mark items read, downloads and external routes are excluded. Link-only query views and a representative example of each linked record type are covered. Search terms, cross-project data variations, mobile breakpoints, locale variants, notifications that change read state, staged write confirmations and unlinked lifecycle states need separate evidence.

## Reproduction

Set **JA_RUN_ELEMENT_INVENTORY=1** and run the test below on an isolated fixture. It creates a synthetic project, assigns two synthetic workers and grants one crew delegation. The normal Playwright fixture lifecycle removes its database. The test attaches a role JSON file per persona.

```sh
pnpm exec playwright test --config playwright.role-elements.config.ts
```

To audit a separately provisioned deployed-image fixture, forward its private listener to **127.0.0.1:5196**, set **JA_ELEMENT_DEPLOYED_IMAGE=1**, and supply its synthetic fixture token through **JA_E2E_FIXTURE_TOKEN**. Both modes are bound to loopback. Keep the token outside the repository. The exporter requires Python and openpyxl.

```sh
python scripts/export-role-element-inventory.py RUN_FOLDER OUTPUT_FOLDER "Deployed-image synthetic tenant"
```

[Browser test](../tests/e2e/role-element-inventory.spec.ts) · [Element extraction](../tests/e2e/support/role-element-inventory.ts) · [Export implementation](../scripts/export-role-element-inventory.py)

To collect the expanded audit, run the browser test with `JA_RUN_ELEMENT_INVENTORY=1`. The default probes distinct labeled, concrete destinations in each role. Set `JA_ELEMENT_DISCOVERY_PASS=1` for a route-discovery pass that activates visible native disclosures in the browser DOM. Set `JA_ELEMENT_ROUTE_PASS=1` for a pointer pass that exercises representatives of each route and fragment while keeping every visible occurrence. Retain the output from each run and combine checkpoints from the same synthetic tenant using `--supplement RUN_FOLDER`.
