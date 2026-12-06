# Billing register and invoice actions

The register opens each invoice in its own currency. The line breakdown uses the saved document revision and the same quantity and unit-price reader as the inline editor. Opening an amount requires no changes to the document. Four Chromium cases passed against a disposable database on 6 December 2026: owner at 360 px and desktop, finance at desktop and auditor at desktop.

| Visible control | Destination or result | Verification |
| --- | --- | --- |
| Invoice number | Opens the selected document | Existing document route |
| Project name when the project is visible | Opens the project's billing view | Reviewed the register route and the project visibility check |
| Invoice total, desktop and mobile | Opens **Invoice amount breakdown** with the selection already expanded | Finance register browser scenario |
| Invoice status | Opens the document, or its outstanding balance when the ledger is available | Finance opened an issued invoice's balance using the status link. Other states were reviewed in code |
| Balance beneath the status and the mobile balance action | Opens the issued document's total, collections, credit notes and outstanding amount | Finance register browser scenario |
| Known cost, incomplete cost, profit and margin | Opens the selected invoice's cost and profit panel. The panel expands calculation lines when the ledger provides them | Finance browser scenario covers the available cost button. Margin and incomplete-cost states share its handler |
| Mobile financial calculation action | Selects the invoice and opens the same cost panel | Reviewed mobile card and hash navigation |
| Individual invoice line | Shows description, displayed quantity, unit price and saved subtotal before tax | Mixed-document browser scenario |
| Editable line description | Opens the existing pricing editor for users allowed to edit that invoice state | Owner browser scenario opens the editor |
| Time or receipt source on an operational line | Links to that exact record for Owner and Finance | Owner opened the selected receipt, verified its destination and returned to the same invoice |
| Subtotal, discount, tax and total | Shows the amounts saved on the document, including a discount when present | Mixed-document scenario checks the tax row |
| Payment history | Opens the dated list of payments and reversals. The fragment is `#invoice-payment-history` | Reviewed target and hash behavior on documents with history |
| Auditor's line and balance view | Displays the commercial amounts and omits the pricing editor and operational source links | Auditor browser scenario covers Spanish and Portuguese labels |

The browser scenarios are in [combined-invoice-detail.spec.ts](../tests/e2e/combined-invoice-detail.spec.ts). The checklist covers invoice register and detail controls. Sending an email, collecting or reversing a payment, issuing a credit, recalculating a frozen cost and saving a financial revision were outside this walkthrough.

## Direct amount targets

| Original observation | Amount action | Evidence |
| --- | --- | --- |
| Project, Invoices tab, Total | Opens that exact document at its expanded invoice calculation | Finance project-tab browser scenario |
| Project, Invoices tab, Outstanding | A nonzero balance opens that document's balance when the role can read the ledger | Destination and role conditions reviewed |
| Milestone, expense and worker tables, unit price and line amount | An individually editable line opens its pricing editor. A read-only line opens its saved pricing breakdown | Renderer tests exercise all three templates, including their read-only and editable output |
| Worker grouping, displayed rate and total | Opens only the invoice lines that contributed to that worker/rate group | Renderer test groups two records and excludes a third at a different rate |
| Invoice table monetary footer | Opens the contributing records in that table and sums their saved subtotals | Renderer tests cover milestone, expenses and labor |
| Mixed invoice, Labor subtotal and Expenses subtotal | Opens the members of the selected section and their subtotal | Browser compares the expense section's row IDs and formatted total to the disclosure |
| Lifecycle header, draft, issued, read-only and void | Opens the full document calculation | Source mapping reviewed |
| Document, total and tax summary | Opens the invoice amount breakdown with the selected figure identified | Browser exercises the grand total. Other summary figures share its action |
| Customer PDF | Portal interactions are opt-in. The customer output uses the document renderer's default mode | Renderer verifies absence of portal action attributes and the historical document hash tests pass |

The invoice-number and register-total links recorded above already addressed the register observation. The project invoice list and the rendered document have separate controls.

## Desktop browser verification on the source-rate branch

The disposable Chromium run covered the following individual workflows. It used the browser form to sign in and a synthetic database.

| Workflow | Result |
| --- | --- |
| Change Safety quantity on a sent invoice | Passed. The corrected document and PDF reflect the changed quantity, and the historical PDF remains available. |
| Auditor opens an invoice calculation in Spanish | Passed. The saved lines are visible and the pricing edit and operational source controls are unavailable. |
| Discard an unlinked invoice and inspect protections for linked invoices | The browser reached the register. The existing scenario looked for the obsolete generic search next to the table. The test now uses the invoice filter, and the filter accepts an unnumbered draft's ID. The updated interaction still needs a browser pass. |
| Open calculation, balance or payment history from a direct fragment URL | The mixed-document scenario found its calculation panel closed on direct navigation. The detail page now opens these three destinations when mounting and when the fragment changes. The updated destinations still need a browser pass. |
| Recalculate an approved invoice, archive its billing stream, open the register amount or inspect payment contributions | The local run timed out during sign-in or navigation. These workflows were not verified in this run. |
| Retry a failed load of an invoice's previous cost | The previous-cost panel now displays a retry button when the history request fails. The browser fixture initially had no invoice with legacy cost data. The rerun timed out starting the local web server. The retry remains unverified in a browser. |
