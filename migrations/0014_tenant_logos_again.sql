-- Logos are now also looked for at the address a platform gives every tenant, <slug>.<platform's domain> (D43). Tenants
-- without a logo are looked at again at once instead of tomorrow; a kept picture is never dropped.
delete from core.tenant_logos where png is null;
