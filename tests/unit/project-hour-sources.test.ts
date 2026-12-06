import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { projectHourSources } from '../../apps/portal/src/lib/server/project-hour-sources';

it('reconciles client and project month scopes with their own draft and correction rules', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(
      "CREATE TABLE user(id TEXT PRIMARY KEY,name TEXT); INSERT INTO user VALUES('w','Worker'); CREATE TABLE time_entry(id TEXT PRIMARY KEY,project_id TEXT,worker_id TEXT,work_date TEXT,approval_state TEXT,minutes INTEGER,category TEXT); CREATE TABLE record_correction_link(record_type TEXT,original_id TEXT,correction_id TEXT)",
    );
    const today = new Date().toISOString().slice(0, 10);
    const insert = db.prepare("INSERT INTO time_entry VALUES(?,'p','w',?,?,?,'regular')");
    for (const [id, state, minutes] of [
      ['approved', 'approved', 45],
      ['draft', 'draft', 30],
      ['superseded', 'rejected', 400],
      ['replacement', 'submitted', 20],
      ['removed', 'void', 90],
    ] as const)
      insert.run(id, today, state, minutes);
    insert.run('old', '2000-01-01', 'approved', 120);
    db.exec("INSERT INTO record_correction_link VALUES('time_entry','superseded','replacement')");
    const detail = (hourDetail: string) =>
      projectHourSources(db, 'p', 'UTC', new URLSearchParams({ hourDetail }))!;
    expect(detail('client_month').minutes).toBe(75);
    expect(detail('project_month').minutes).toBe(65);
    expect(detail('client_all').minutes).toBe(195);
    expect(detail('project_all').minutes).toBe(215);
    expect(detail('project_waiting').rows.map((row) => row.id)).toEqual(['replacement']);
    expect(detail('client_waiting').rows).toEqual([]);
  } finally {
    db.close();
  }
});
