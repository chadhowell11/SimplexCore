-- A logo a tenant uploaded into its own folder is its own, even when the file is the same as its platform's icon (D53).
-- Tenants whose page was judged to show only the platform's icon are looked at again at the next round, not tomorrow.
delete from core.tenant_logos where state = 'none' and why = 'the home page shows only the platform''s own icon';
