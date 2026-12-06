# Migration 110 rehearsal on a production database copy

On 6 December 2026, the operator rehearsed the upgrade from schema 109 to 110 using a consistent SQLite online backup of the production database. The source connection was read-only. The deployed portal image ran the candidate's reviewed migration contract and application migrator twice against the isolated backup, with networking disabled. Only the candidate files and temporary working copy were mounted into the rehearsal container.

| Comparison | Production-copy result |
| --- | --- |
| Schema version | 109 before, 110 after |
| All table row counts | 217 compared, 215 business table counts unchanged |
| Migration bookkeeping | One new row each in schema_migration and migration_contract_metadata |
| Existing migration and finance history | All 87 earlier reviewed metadata rows and the finance cutover record preserved |
| Time entries and expenses | 90 time entries and 17 expenses before and after |
| Invoices and traceability | 8 invoices, 103 lines and 79 invoice source rows before and after |
| Existing hourly overrides | All four newly added override columns were NULL on every existing time entry |
| Integrity and referential checks | SQLite integrity check returned ok before and after. Both foreign key checks returned zero violations. |
| Second migration run | Completed with the same final schema and bookkeeping counts |
| Cleanup | The operator verified removal of the temporary database directory at the end of the run. |

An earlier attempt stopped with a SQLite temporary-file I/O error in the read-only container. Its temporary database was removed. The successful run supplied a writable private SQLite temporary directory, a writable temporary filesystem, and a free-space check after backup.

A separate populated synthetic rehearsal used 216 tables. It preserved 43 time entries, 41 expenses, 8 invoices, 48 invoice lines and 36 invoice source rows. Both integrity and foreign key checks passed and only the two migration bookkeeping tables gained rows.

The production upgrade itself was outside the rehearsal. The deployment script verifies a backup before migration and records the database, documents and application image to use for rollback.
