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
