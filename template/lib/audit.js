// @ts-check
// The audit log. Row changes on tenant tables are recorded by the database trigger; console actions are recorded here
// with { from, to }. A failure to record is logged and never fails the change.
import { createAudit, sqlInsert } from '@simplexit/audit';
import { platformQuery } from './db.js';
import { report } from './observe.js';

export { changeDiff } from '@simplexit/audit';
export const audit = createAudit({ insert: sqlInsert(platformQuery), onFailure: (e) => report(e, { area: 'audit' }) });
