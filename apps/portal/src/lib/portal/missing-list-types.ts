/** R5 "Missing" list payload (built in $lib/server/missing-list). No money: names and dates. */
export type MissingRow = Readonly<{
  key: string;
  workerId: string;
  workerName: string;
  projectId: string;
  projectName: string;
  /** Expected days with no hours sent (oldest first). */
  hoursDays: readonly string[];
  /** Days with hours sent and no daily report sent (only with the reports chip). */
  reportDays: readonly string[];
  /** Created date of the newest open message to this person about this project, if any. */
  askedOn: string | null;
}>;

export type MissingList = Readonly<{
  from: string;
  to: string;
  projectId: string | null;
  reports: boolean;
  rows: readonly MissingRow[];
  /** Messages can be sent from the list (owner or back office, and the R5 schema exists). */
  canMessage: boolean;
  /** "Add hours for this person" (owner and back office; plan 10, 6.2). */
  canAddHours: boolean;
}>;

