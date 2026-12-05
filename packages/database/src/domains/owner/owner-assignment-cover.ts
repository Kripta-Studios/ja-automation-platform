import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';

/**
 * R2 follow-up (plan 06, section 11): an Owner change that puts hours or an expense on a day
 * no active assignment covers would leave that day without rates or extras. The change is
 * refused with the block `no_assignment` and these details (who, which project, which day);
 * the screen offers one button that resends the change with `ensureAssignment`, and the
 * nearest assignment is extended (or a one-day assignment created) in the same transaction
 * as the change (WorkforceRepository.ownerEnsureCoveringAssignment, audited and notified).
 */
export type OwnerAssignmentNeed = Readonly<{
  workerId: string;
  projectId: string;
  date: string;
  personName: string;
  projectLabel: string;
}>;

/** The repository's Owner assignment extension, injected by the caller (portal routes). */
export type OwnerEnsureAssignment = (
  principal: Principal,
  input: Readonly<{ projectId: string; workerId: string; date: string; reason: string }>,
) => unknown;

export function assignmentCovers(
  sqlite: DatabaseSync,
  projectId: string,
  workerId: string,
  date: string,
): boolean {
  return Boolean(
    sqlite
      .prepare(
        `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
           AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
      )
      .get(projectId, workerId, date, date),
  );
}

export function assignmentNeed(
  sqlite: DatabaseSync,
  projectId: string,
  workerId: string,
  date: string,
): OwnerAssignmentNeed {
  const project = sqlite
    .prepare('SELECT project_number,name FROM project WHERE id=?')
    .get(projectId) as { project_number: string; name: string } | undefined;
  const person = sqlite.prepare('SELECT name,email FROM user WHERE id=?').get(workerId) as
    | { name: string | null; email: string }
    | undefined;
  return {
    workerId,
    projectId,
    date,
    personName: person ? person.name || person.email : '',
    projectLabel: project ? `${project.project_number} · ${project.name}` : '',
  };
}

export const NO_ASSIGNMENT_MESSAGE =
  'This person has no assignment on this project for that day. Extend the assignment first.';
export const NO_ASSIGNMENT_EXTENSION =
  'The assignment cannot be extended from here. Open the project team.';
