# Held SQL changes

Files in this directory are preserved for review and are **not Supabase migrations**.

Do not apply them automatically or move them into `supabase/migrations` until:
- the SQL has been reviewed against both live database schemas and function definitions;
- staging validation is planned and explicitly approved; and
- a unique migration version is assigned.

The finance hardening script is parked here because it is not recorded as applied in either environment and its expected fee-payment guard is not present in the live database function definitions.
