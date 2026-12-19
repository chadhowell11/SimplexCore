# @simplexit/audit

Every change says `{from, to}`; recording it never fails the change (PLATFORM-STANDARD §8).

```js
import { createAudit, sqlInsert, changeDiff } from '@simplexit/audit';
const audit = createAudit({ insert: sqlInsert(query) });
await audit({ tenantId, userId, table: 'tenants', rowId: tenantId, action: 'features.set', diff: changeDiff(before, after) });
```

```sql
-- in the platform's next migration, after sql/audit.sql
select platform.attach_audit('public.menu_items');
```

- `changeDiff` keeps only the fields that changed and masks anything named like a password, token, secret or key.
- The trigger records inserts, updates and deletes, skips an update that only touched `updated_at`, takes the user from
  the request's JWT, and on its own failure raises a warning instead of blocking the write.
- `row_id` is text so uuid rows, logins and slugs all fit.
