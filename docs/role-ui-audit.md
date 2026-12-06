# Portal role UI audit

## Production browser observation

On 6 December 2026 a browser opened the public portal and followed the redirect to the employee sign-in page. The page offers email or username, password and passkey sign-in. The active browser had no authenticated portal session. [Production employee sign-in](https://app.j-aautomation.com/)

| Role | Production GUI coverage | Local browser coverage with synthetic records |
| --- | --- | --- |
| Owner | Sign-in page only | Desktop and 360px phone. Selected five approved expenses, applied a classification to two eligible meals, edited a receipt, opened weekly and employee breakdowns, and deleted an eligible receipt. On desktop, opened a currency total in Payments, reconciled €1,790 minus €25 collected and opened the five invoice lines. |
| Worker | Sign-in page only | Desktop. Opened an own draft in Add & submit, changed and saved its description, then opened an approved receipt on its read-only detail page. |
| Crew chief | Sign-in page only | No authenticated crew-chief walkthrough recorded in this audit. |

The production smoke runner supports a designated worker account through its configured QA credential input. The local checkout lacks the expected private QA account file and configured worker credential pair. Its role list has no owner or crew-chief test profile. Testing the protected production menus requires an authorized portal sign-in for each relevant account. Host access alone does not establish a portal identity.

The local results came from a disposable SQLite database and Chromium. The regression cases are in `tests/e2e/expense-overview-receipts.spec.ts` and `tests/e2e/sent-invoice-line-quantity.spec.ts` of the expense-overview feature checkout. Production verification of the signed-in menus and of the latest deployed build remains open.
