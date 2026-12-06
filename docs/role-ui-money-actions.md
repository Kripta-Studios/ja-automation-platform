# Owner finance amount controls

| Screen and amount | Action and result |
| --- | --- |
| Money → Invoiced | Opens issued documents in the chosen currency and issue-date period. Credit notes contribute negative amounts. Select an amount to view the invoice lines. |
| Money → Credits | Opens the credit-note subset of invoiced value. Each negative contribution links to its document. |
| Money → Collected | Opens the dated customer payment and reversal entries. Each signed amount links to the invoice payment history. |
| Money → Outstanding / overdue | Opens positive invoice balances after applied credits, across issue dates. Overdue uses the due date. Each balance links to the invoice. |
| Money → single-currency estimate | Open converted income, cost or profit to see native figures, the exchange rate and its date. Select a native amount for its own project breakdown. Missing rates are identified. |
| Money → project work value, direct cost, or margin | Opens the project calculation using the selected period start and end. |
| Money → project Ready to invoice | Opens the project source breakdown with individual records and invoice-selection controls. Review hours opens the reviewed-hours list. Selecting the project subtotal opens its item list. A source receipt or time amount links to its original record. |
| Money → project unpaid / overdue | Opens the matching ledger balances filtered to the project and currency. |
| Money → Income / Cost / Profit → breakdown row | Select the income or cost amount to view just that side of the calculation. Profit shows both sides. Margin shows their relationship. Select a group to view its days and select a dated source amount to open its record where one exists. |
| Money → breakdown currency footer | Select income, cost, profit or margin to see the calculation across the currency and current period. The project filter is preserved when present. |
| Payments → currency contributions / invoice balance | Select the contributing document amount for the invoice balance. In the expanded calculation, invoice gross links to the invoice lines and payments and reversals link to payment history. |
| Cash → expected in, expected out, expected net, actual net or unconfirmed | Select a total to list the signed movements counted in that currency, period and entity. Each amount opens its invoice, settlement or receipt. The source-list amounts open the same records. |
| Budgets and forecast → Estimate to complete | Select ETC to see remaining work, forecast labor cost and the budget and costs used. Select EAC to see current direct cost plus ETC. Expected final margin shows the difference between projected revenue and projected cost. |
| Budgets and forecast → Profit / Unapproved WIP | Profit uses project revenue candidate minus approved direct cost. Unapproved WIP lists pending labor and expense values. The equivalent Money profit row uses the Finance engine period and its own income and cost contributions. |
| Budgets and forecast → Portfolio source table | Select a project’s hours, revenue, cost, profit or WIP amount to review its all-history measure. The breakdown respects the project billing model, including internal and fixed-price projects. |
| Period reports → Actual / Approved / Billable hours | Select the hours total to show the worker, date, category and minutes recorded in that report version. A separate adjustment row explains daily minimums. |

## Accounting evidence

The ledger regression fixture has a 100.00 invoice, a separate −5.00 credit note, a 30.00 current-period receipt, a 5.00 prior-period receipt, and a 5.00 reversal effective in the current period. It verifies 95.00 net issued, −5.00 credited, 25.00 collected and 70.00 open and overdue, while excluding a different currency and project. The existing credit and expense-decision summary regression also passes.

The desktop browser test passed. The fixture signs in as the owner and records a 12.34 EUR payment against a synthetic issued invoice. Its assertions compare the displayed Collected headline with the total of every signed ledger contribution, follow the payment to its originating invoice, open the project profit formula from its numeric value, switch to income-only contributions, then click a dated amount and verify the source URL. Other table entries describe the implemented controls.

The desktop period-report fixture displayed 72 approved hours and opened the saved worker/date rows. Cash and forecast coverage verifies the signed cash total against its visible contributing amounts and opens one source. It also opens ETC, EAC, final margin, project profit and pending WIP to inspect their operands. The cash-calendar integration and snapshot-unit suite exercises ten cases.
