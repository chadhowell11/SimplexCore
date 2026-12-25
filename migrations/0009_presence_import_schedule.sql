-- Baselines brought in from a platform, and a rescan schedule per business (D37).
--
-- A platform may have scored a tenant before SimplexCore did. That scan is copied here once, by an operator, with its
-- own date, score and checks: source 'import', the platform and the id it had there, and when it was brought in.
-- The same scan can't be imported twice.
--
-- core.companies.rescan_every: how often a business with a baseline is scanned again. Every business was monthly (D15)
-- and stays so until an operator picks another.
alter table core.presence_scans add column if not exists imported_product text references core.products(key);
alter table core.presence_scans add column if not exists imported_id text;
alter table core.presence_scans add column if not exists imported_at timestamptz;
alter table core.presence_scans drop constraint if exists presence_scans_source_check;
alter table core.presence_scans add constraint presence_scans_source_check check (source in ('console', 'monthly', 'import'));
alter table core.presence_scans drop constraint if exists presence_scans_import_check;
alter table core.presence_scans add constraint presence_scans_import_check
  check ((source = 'import') = (imported_product is not null and imported_id is not null and imported_at is not null));
create unique index if not exists presence_scans_imported on core.presence_scans (imported_product, imported_id) where imported_id is not null;

alter table core.companies add column if not exists rescan_every text not null default 'monthly';
alter table core.companies drop constraint if exists companies_rescan_every_check;
alter table core.companies add constraint companies_rescan_every_check check (rescan_every in ('off', 'weekly', 'monthly', 'quarterly'));
