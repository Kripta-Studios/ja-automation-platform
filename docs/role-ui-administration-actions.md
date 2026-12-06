# Administration and operations interaction coverage

| Screen | Action | Destination or facts |
| --- | --- | --- |
| Profile, Passkeys | Expand the registered device count. | The authenticated device list shows names, registration dates and existing revoke controls. An empty result and an unavailable result have different states. |
| Profile, Authenticator app | Expand the setup status. | Explains whether sign-in uses an authenticator. The separate enable and disable controls still require an explicit action. |
| Activity inbox | Select the total beside the heading. | Opens all records visible to that person, including from the unread-only view. |
| Planning | Select the filtered date range and result count. | Moves to the list of assignments for those filters, or its empty result. Individual assignments open their own detail. |
| Data management | Expand a domain total, then select a source count. | Opens its existing owner catalog and preserves applicable history filters. Compound totals without a catalog remain explained in the breakdown. |
| Documents, Archived | Select the filename. | Shows preserved file type, size and sensitivity. Restore opens separately and applies to that document. |
| Worker reports | Open a direct daily or technical panel link or choose a quick date filter. | Opens the matching tab in the older-reports register. |

The focused desktop scenarios use disposable records. The security scenario leaves the account credentials unchanged. It covers the empty passkey list and inactive authenticator state. Enrolled devices, MFA enrollment or removal, and the offline retry state are outside that scenario. The archive scenario uses a seeded synthetic document and exercises owner archive and restore. The existing financial-document scenario separately covers access to an uploaded finance-only file. The data management scenario follows one catalog source. Other domain counts, the settings mutation forms, generated file types and every notification type are outside these tests.
