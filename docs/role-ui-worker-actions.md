# Worker and crew-chief source navigation

| Screen and control | Destination and meaning | Scope |
| --- | --- | --- |
| My pay → Approved hours | Shows only approved and locked time entries for the statement dates. Select a work date to open its time entry. | Signed-in worker |
| My pay → Waiting for approval | Shows submitted time entries for the same dates. Returned hours have their own link to entries needing changes. | Signed-in worker |
| My pay → Expense refunds owed to you | Shows the receipts contributing to that currency’s outstanding refund. Each row shows the receipt’s reimbursement amount. Select it to open the original receipt. | Signed-in worker |
| My pay → Reimbursement overpayment | Shows the receipts with recoverable balances for that currency. | Signed-in worker |
| My hours / My expense refunds → All hours / All refunds in this period | Restores all of the signed-in worker's statement rows for the dates selected. | Signed-in worker |
| Time → One day → This week or Week total | Opens that week’s grid. The existing unsaved-changes guard applies. | Selected timesheet subject under existing permissions |
| Time → Whole week → project/category subtotal | Expands the contributing days for that project and category. Select a day to open capture or a saved entry to inspect its original record. | Selected timesheet subject under existing permissions |
| Time → Whole week → daily total | Opens that day’s capture, including each recorded entry and its detail link. | Selected timesheet subject under existing permissions |
| Crew → Day → Crew week → person/day total | Expands the chief-recorded entries for one person and day. Select a recorded entry to inspect it. Self-recorded hours stay private to the member. | Crew chief’s authorized project and date range |
| Crew → Whole week → Week total | Goes to the editable person-by-date grid on the same page. Its totals include unsaved edits. | Crew chief’s authorized project and date range |
| Crew → Whole week → daily total | Opens the selected project's recorded crew entries for that calendar date. Each row has its own record control. | Crew chief’s authorized project and date range |

The worker's weekly phone layout has expandable day cards. Published schedule values on the project page and historical statement exports are outside the tested actions below.

## Browser evidence

Desktop Chromium opened all seven menu destinations for a synthetic worker and all eight for a synthetic crew chief. All fifteen returned HTTP 200. Opening Approvals directly returned HTTP 403 for both roles. The following actions were exercised separately with authenticated accounts in a locally built portal.

- The worker clicked Approved hours, which excluded their submitted 45-minute entry and a second worker’s approved entry on the same project and date. Waiting for approval showed the 45-minute entry and excluded the approved one. The approved date link opened the worker’s one-hour source entry.
- The worker opened the €12.50 refund from My pay. Its table excluded the $4.25 parking receipt. All refunds in this period restored the dollar receipt. Clicking €12.50 opened the original lunch receipt.
- The worker expanded the regular-hours subtotal in Whole week, confirmed that the submitted travel entry was excluded, and opened the approved regular-hours record. The worker also opened a daily total from Whole week, found the same source time entry on the daily screen, and followed Week total back to the grid.
- The owner granted the chief responsibility for two synthetic crew members. The chief recorded 7 h 30 min each, then separate 2 h and 1 h 30 min drafts. The 18:30 week total opened the grid, and the 18:30 day total opened the four contributing records. The chief expanded the 9:30 total for one person, saw the 7:30 and 2:00 sources, and opened the recorded time detail. The crew page passed the check for absence of compensation, margin and client rates.

The returned-hours and recoverable-overpayment links were reviewed in code. These browser fixtures exercised the approved, waiting and outstanding-refund links. Neither journey used the public tenant or changed customer records.
