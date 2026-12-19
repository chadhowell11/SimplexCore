# @simplexit/ops

Health, honest errors and headers (PLATFORM-STANDARD §8).

```js
import { createHealth, HEALTH_WRITE_SQL, errorHandler, securityHeaders, HttpError } from '@simplexit/ops';
const health = createHealth({ checks: {
  read: () => query('select 1'), write: () => query(HEALTH_WRITE_SQL), registry: () => registry.loaded(),
} });
app.get('/healthz', health.handler);           // 200 { ok: true, ts, checks: { read: 'ok', … } } or 503 naming the failed check
app.use(securityHeaders({ production: isProd }));
app.use(errorHandler({ log }));                // { code, message, request_id }; 5xx text never leaks a database error
throw new HttpError(403, 'NOT_A_MEMBER', 'You are not a member here.');
```

- Each check has a timeout (3 s); concurrent requests share one probe; a result is reused for 5 s.
- `fromStoreError` turns a datastore failure on a write into 503 "nothing was saved", never 400.
- `sql/health.sql`: the one-row `platform.health_checks` table the write probe updates.
