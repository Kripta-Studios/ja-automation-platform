# Portal element-level browser audit

The registry follows the owner, worker and delegated crew chief through the English desktop portal. A row is one DOM element, label and screen-state combination. An amount printed inside a button can have a row for its text and another for the button. The denominator therefore measures element observations, not the number of unique business operations.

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
