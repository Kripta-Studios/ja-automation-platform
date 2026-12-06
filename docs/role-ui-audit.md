# Portal role UI audit

Evidence recorded on 6 December 2026. A route visit verifies that the page opens for the persona. The action tests below also interacted with the controls and checked the result.

## Production and deployed-image observations

The public site redirected to employee sign-in and displayed the email or username, password and passkey controls. The public-domain observation reached sign-in. It did not establish authenticated page or transaction coverage. [Production employee sign-in](https://app.j-aautomation.com/)

On the production host, an isolated instance ran the deployed portal image against a synthetic database. The browser submitted the normal sign-in form and verified the resulting identity, role and crew grant. The owner visited 50 routes and opened 236 disclosures. The worker visited 13 and opened 24. The delegated chief visited 14 and opened 27. All 77 page responses returned HTTP 200. Only the owner’s Ready page lacked a main landmark on this image. The source change adds that landmark. The isolated instance and its temporary data were removed after the run. [Census actions](../scripts/production-role-ui-census.mjs) · [Ready page](../apps/portal/src/routes/app/finance/ready/+page.svelte)

The tested image digest was `sha256:0725c4e5ff694631496d249b5eac4a72d8800f974323ed17c196f6bfc1c17fb4`. Authenticated owner, worker and chief menu coverage on the canonical public domain remains unverified.

The protected QA workflow attempted a normal worker sign-in on the public domain. The portal returned HTTP 401 before establishing a session. The run visited zero authenticated routes. Only the worker credential pair is configured in the protected environment. [Public worker run](https://github.com/Kripta-Studios/ja-automation-platform/actions/runs/47642571150)

No production customer expense, invoice, payment or role assignment was changed for this audit.

## Synthetic Chromium walkthroughs

The local desktop census signed in as ten personas and opened 134 navigation destinations. Every visit returned HTTP 200 without a login redirect. The route inventory lists the destinations and controls rendered for each persona. [Per-role route inventory](role-ui-inventory.md) · [Browser census](../tests/e2e/role-ui-route-inventory.spec.ts)

| Persona | Actions demonstrated in synthetic data | Actions outside the recorded walkthrough |
| --- | --- | --- |
| Owner | Selected five approved expenses, applied a classification to two eligible receipts, edited an approved receipt, opened week and worker breakdowns, and removed an eligible receipt. The expense overview ran on desktop and a 360 px phone. The linked-receipt and Payments cases below ran on desktop. | Customer-facing send, collection, credit issuance and worker cash recovery on the live service. |
| Worker | Changed and saved the description on an own draft. Opening an approved receipt showed the worker detail view. | Editing another worker’s receipt or changing billing decisions as a worker. |
| Delegated crew chief | An owner granted project crew access. The chief recorded shared and individual hours, and recorded a colleague’s expense from crew hours without seeing that colleague’s refund. | Changing a colleague’s client charge or worker refund, correcting a sent invoice, and acting outside a current delegation. |
| Project manager | Opened the manager’s navigation destinations. | Complete project approval and correction journeys in this run. |
| Finance administrator | Opened the finance navigation destinations. | Creating, issuing, paying or reversing a document as this persona in this run. |
| Auditor | Opened the auditor’s navigation destinations. | Direct attempts to submit each privileged write from read-only screens. |
| Four back-office configurations | Visited navigation with each combination of worker-pay visibility and owner review of approved edits. | A proposal’s full submission, owner review, and final accounting outcome for each switch combination. |
| Supplier coordinator and external technician | Dedicated workforce profiles were identified in the navigation projection. | Authenticated route and action walkthroughs for these two profiles. |

The delegated chief uses a worker identity. Access depends on the active project and colleague delegation. Owner corrections to linked receipts and client charges remain owner operations. The census does not grant those powers to a chief, manager or ordinary worker. [Crew hours](../tests/e2e/crew-leader-time.spec.ts) · [Crew expense intake](../tests/e2e/crew-expense-intake.spec.ts) · [Expense overview and owner corrections](../tests/e2e/expense-overview-receipts.spec.ts)

## Finance action evidence

| Scenario | Browser result |
| --- | --- |
| Correct a linked receipt | The owner changed a €7 receipt to €9 and could compare its current and original values. A €7 worker payment with a corrected entitlement of €4 showed €3 recoverable. The original €140 invoice still showed €30 collected and €110 outstanding. Explicitly setting the client charge to zero created a separate €7 credit draft for review. Removing another €70 receipt kept its original amount and invoice charge accessible. [Linked receipt test](../tests/e2e/expense-overview-receipts.spec.ts) |
| Correct a sent invoice line | Changing the safety allowance quantity from 11 to 10 at €100 reduced the invoice from €1,790 to €1,690. The regenerated PDF reflected the correction, and the original PDF remained available. The Payments walkthrough separately reconciled €1,790 less €25 collected and opened all five lines. [Invoice correction and Payments tests](../tests/e2e/sent-invoice-line-quantity.spec.ts) |
| Configure per diem | **Expenses → Add expense → Per diem or allowance** preserved an entered receipt amount when switching modes. Three approved time entries on two work dates produced €100 billable and €60 owed at €50 and €30 per day. Saving updated the assignment, created no receipt, and opened invoice preview for the selected project and dates. [Allowance test](../tests/e2e/expense-entry-allowance.spec.ts) |
| Select derived billing items | In the synthetic owner flow, Ready created a draft with an individually selected milestone and a draft with a standalone daily minimum. [Ready selection test](../tests/e2e/finance-ready-amount-breakdown.spec.ts) |

## Invoice period and service-date filters

**Period printed on the invoice** controls the two document dates. The project record list initially includes all service dates. Turning off **Show records from all project dates** exposes a separate service-date filter. Checked records retain their service dates, and the picker reports selected records hidden by a filter. Billing-cycle presets fill the document dates when selected. The Ready handoff preserves source identity, version, currency, amount and billing stream when the owner changes the printed dates. [Composer](../apps/portal/src/lib/portal/sections/ProjectInvoiceComposer.svelte) · [Ready handoff](../apps/portal/src/lib/portal/ready-composer.ts)

Three desktop browser cases passed on the compiled portal. In **Finance → Ready to invoice**, the owner chose the €350 and €450 November records and left out the €400 record between them. The saved draft contained those two source IDs, totaled €800 and printed 3–9 December 2026. A second case saved a standalone daily minimum and an individually selected milestone. In the regular monthly composer, the owner filtered service records to 24–25 October, selected €65 of work, and saved it with the same 3–9 December printed period. The October service dates remained attached to the records. [Ready selection and saved dates](../tests/e2e/finance-ready-amount-breakdown.spec.ts) · [Monthly composer and service dates](../tests/e2e/project-invoiced-hours.spec.ts)
