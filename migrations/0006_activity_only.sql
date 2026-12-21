-- OwnHealth's sign-in counts (D21).
--
-- A third data scope, 'activity_only': SimplexCore reads one row of counts (accounts, active in 1/7/30 days, new in 30
-- days) through the platform's simplexcore.activity view, and never its tenants, domains or anything else. OwnHealth
-- moves from 'health_only' to it. 'health_only' stays valid for a platform that should be read for health alone.
-- Nothing is read until the owner runs setup/ownhealth.sql and sets SXC_READER_OWNHEALTH.

alter table core.products drop constraint if exists products_data_scope_check;
alter table core.products add constraint products_data_scope_check
  check (data_scope in ('directory', 'activity_only', 'health_only'));

update core.products set data_scope = 'activity_only', updated_at = now()
 where key = 'ownhealth' and data_scope = 'health_only';
