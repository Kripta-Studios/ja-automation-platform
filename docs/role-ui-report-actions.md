# Report, document and planning actions

| Screen and element | What opens | Browser coverage |
| --- | --- | --- |
| Technical report register, matching report name | The technical report for the worker and recorded work date | Worker creates and opens one synthetic report in `technical-report-work-date.spec.ts`. |
| Report header, approval status | Change history for this report. Using Enter also opens a collapsed history panel. | Worker keyboard check in the same test. |
| Report header, project number and name | The corresponding project when the viewer has project access | Owner check in the same test. The worker check follows the permission returned by the server. |
| Project schedule, assignment count | Planning register filtered to this project | Project manager follows the count into the scoped register in `project-weekday-schedule-actions.spec.ts`. |
| Project schedule, weekday hours | The configured hours, effective date and timezone. Published assignments that overlap that weekday link to the exact shift. | Worker, crew chief and project manager in `project-weekday-schedule-actions.spec.ts`. |
| Project schedule, calendar day and individual shift | The selected working day and the exact assignment in Planning | Code inspected. The browser test follows the weekday shift link, which uses the same destination helper. |
| Planning register, worker name on an assignment | The shift identified by the record ID, with its edit controls for an authorized manager | Project manager opens the row with Enter in the same test. |
| Document register, classification and Details | File type, project, size and permitted uploader or scan information for that row | Owner expands the summary with Enter and collapses it in `private-finance-document.spec.ts`. |
| Document register, filename | A preview tab using the existing authenticated file request | The same test uploads a synthetic text file and checks the preview response contains its original bytes. |
| Restricted financial document | The owner can read it. The fixture's manager and worker cannot see its filename and receive 404 when requesting its download URL. | The same document test signs in separately under both operational roles. |

## Other controls inspected

The report’s attachment count goes to the attachment panel. Individual attachment download buttons run the authenticated download handler. The report's history shortcut now opens the folded history panel just like its status link. The planning calendar already switches its agenda when a day is chosen. Published assignments retain their separate edit and cancel permissions. The document register retains its View, Download, archive and archive-recovery controls.

## Scope of verification

The report and financial-document scenarios passed on desktop and at 360 px. The weekday scenario passed on desktop for a worker, a crew chief and a project manager. All used temporary local fixtures. The existing manager publish/edit/cancel browser scenario stopped at its outdated creation-form selector, before reaching its edit or cancel assertions. Coverage of the report status is for a draft. Other approval states, daily reports, sign-off workflows, attachment scan failures, archived documents, malicious-file rejection, supplier roles, and historical schedule versions were inspected only where their code shares the affected component. They were not exercised in this run.
