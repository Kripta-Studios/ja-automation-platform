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
