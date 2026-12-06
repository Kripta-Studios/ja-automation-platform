# Expense actions by role

## Expenses and receipts

| Screen | What to press | What opens |
| --- | --- | --- |
| Overview | A currency amount under **Period total** | Groups and counts filtered to receipts in that currency. The period, project, employee and other active filters carry over. The download links use the same currency. **Currency · USD · Clear**, for example, removes just the currency filter. |
| Overview | An approval status and count | Groups matching the selected status. Press the active status again to clear it. |
| Overview | A group heading, then a receipt amount or status | The contributing receipt. An owner can edit eligible source fields in its panel. |
| Add & submit | A week total or employee heading | A list of receipts included in the figure. Press one to reach its source. |
| Add & submit | An individual amount, quantity calculation or status | The capture editor for an editable draft or the authorized receipt detail for an approved worker receipt. |
| Approvals → Expenses | A group heading, then a receipt amount | The underlying receipt. The approval decision remains a separate action. A reviewer who can see a worker reimbursement or client charge can also follow that value to the receipt. |

On an individual receipt, press the amount under **Amount**. An editable receipt opens the amount editor. A read-only amount expands to show the recorded date, vendor or category, currency, and the stored quantity and unit price when available.

On **Projects → [project] → Expenses**, press **Charge to client**'s amount to see the receipts that add up to it. Each link shows the receipt date, category and original amount. A foreign receipt also shows its verified contribution in project currency. Press a receipt to open its detail. This project breakdown uses the existing financial-visibility permission.
Currency totals represent separate currencies. Status counts and amounts reflect the selected period and filters. Labels and available actions depend on role and receipt state.

## Browser checks

The checks used Chromium on a local build with a disposable database and English labels. The desktop owner opened the USD period total, narrowed it to approved receipts, and pressed Enter on the USD 120 receipt. Clearing the currency brought back all five receipts. The owner selected all five and applied classification to the two eligible receipts. The three linked invoice rows remained selected. The owner also opened the week and employee breakdowns, edited a receipt and deleted an eligible receipt.

In **Approvals → Expenses**, the desktop owner pressed Enter on a submitted EUR 17.50 receipt and opened its detail. The stored approval state was still submitted after navigation.

The same owner overview workflow passed at 360 px, including editing and deleting the eligible receipt. On desktop, a worker opened their own draft from the amount, changed and saved its description, then opened an approved receipt and saw its detail without owner controls. All four scheduled Chromium checks passed. The worker and approval-queue checks ran on desktop only. Eleven overview unit tests passed, including a mixed-currency, mixed-status intersection.

No authenticated production session, translated interface, screen reader, crew-chief or auditor account was exercised in this check. The download link carried the selected currency. File contents and review-queue reimbursement and client-charge links were not exercised.

## Expense CRUD and issued-charge review

The December 6 deployed inventory contains 1,997 observations across 14 expense, expense approval and project-expense URLs. These include repeated navigation, labels and controls appearing in multiple states. It recorded 133 successful observations, 16 gaps and 1,848 unverified observations. Its baseline applies to the deployment captured in that file.

The 16 flagged observations cover the receipt's reported and converted amounts, project client and worker-only expense totals, per-person rows across currencies and dates, and a time subtotal shown in two approval views. The local browser journeys below have a narrower scope. Counts from the inventory are not browser pass counts.

For a never-submitted personal draft, open **Expenses → Add & submit**, press its amount, then **Delete draft**. The first prompt focuses **Keep it**. **Yes, delete** permanently removes the draft. A crew-recorded receipt instead links to its detail, which presents withdrawal options based on the record and your permissions.

On an approved receipt, **Owner controls** shows who paid the vendor. **Reimburse [person]** controls the worker entitlement. **Charge the client** controls billing eligibility. On an issued receipt, open the invoice under the charge corrections section. The original amount expands to show source lines, net and tax. Current issued charge shows applied receipt adjustments. Payments opens recorded and reversed cash and links to the payment ledger. Outstanding shows all invoice lines, net payments and applied credits.


On **Projects → [project] → Expenses**, **Worker only** opens the contributing receipts in each original currency. In the person table, press a monthly or all-time amount for its receipt list. The monthly list includes sent receipts dated within the project’s current month through today. The all-time list also includes active drafts. An empty monthly total opens an empty-state explanation. On a receipt with a verified project-currency amount, press that amount to compare it with the original currency.

Desktop Chromium on a disposable build verified that a worker could create three €12.50 tickets, reopen the draft, change it to two €14 tickets, and reopen it at €28. Keeping the draft cancelled deletion and retained the row. Confirming deletion removed the row from the register after reload and from the database.

An owner saved **Reimburse = No** and **Charge the client = Yes** on a €150 receipt. Both choices survived a reload. Finance Ready showed the receipt at €150. The owner selected just that receipt, created the €150 draft and issued it. Back on the receipt the client decision was locked. After returning to Finance Ready, the receipt was absent. Database read-back found a single invoice source and no worker reimbursement override granting payment.

The issued-charge browser check used three EUR receipts of €175, €175 and €700 on one €1,050 invoice. The owner expanded the €700 original charge, current charge, €0 payments and €1,050 outstanding. Entering €701 tax was refused. Entering €35 included tax on the same €700 gross showed €665 net and €35 tax. The owner staged and issued a correction with −€35 net, +€35 tax and zero gross. Reopening the receipt showed €700, €35 included tax and €1,050 outstanding. The original invoice retained its €1,050 net, zero original tax and its sent state.

Desktop Chromium also verified that the receipt’s direct adjustment link opened the correction controls. After issuing the tax correction, changing the proposed gross from €700 to €350 recalculated the included tax from €35 to €17.50 and displayed €332.50 net. This second change was previewed only.

## Finding receipts in an issued invoice PDF

1. In **Expenses**, press **Add expense**. Under **Receipt**, press **Choose photo or PDF** or **Take photo**. Save and submit the receipt for approval. JPEG, PNG and PDF work for an attachment that needs to appear in the client invoice.
2. When preparing the invoice, check that the receipt appears under **Expenses to re-bill** and is selected. If hours and expenses use separate invoices, open the expense invoice.
3. After **Issue invoice**, open that invoice in **Invoices**, then press **Open PDF** or **Download PDF**. Go to the pages after the invoice lines. A receipt image takes one page. A multipage receipt PDF keeps all its pages in order. The appendix is enabled by default. The portal has no appendix checkbox to set.

The draft PDF preview is rendered without receipt pages. Corrections rendered as Version 2 or later also omit the receipt pages; open Version 1 for the files attached at issue. The issuer freezes each eligible receipt at issue. An expense omitted from the invoice contributes no attachment. Missing or unreadable receipts and unsupported files such as HEIC can produce a missing-receipt note. Sensitive receipts are excluded by default. The renderer also supports stored WebP images. At a 15 MiB combined-file limit it can generate a second receipts PDF, named in the invoice. A separate receipts download button was not found on the inspected invoice screen.

Six synthetic tests passed on 6 December 2026 in `tests/invoice-receipts-appendix.test.ts` and `tests/integration/invoice-receipts-appendix-issue.test.ts`. They parsed generated PDFs, checked a two-page invoice followed by a JPEG, a PNG and both pages of a receipt PDF, issued separate hours and expense invoices, and exercised missing receipts, changed files and the size fallback. UI labels and the draft and revision exceptions were checked in source. No production invoice or attachment was opened for this check.
