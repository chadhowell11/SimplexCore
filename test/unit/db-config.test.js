import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionConfig } from '../../lib/db.js';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
const URL_ = 'postgres://u.ref:pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres?sslmode=no-verify';

test('without SXC_DATABASE_CA the address is used as given', () => {
  delete process.env.SXC_DATABASE_CA;
  assert.deepEqual(connectionConfig(URL_), { connectionString: URL_ });
});

test('with SXC_DATABASE_CA the certificate is checked and the address cannot turn that off', () => {
  process.env.SXC_DATABASE_CA = PEM;
  try {
    const c = connectionConfig(URL_);
    assert.deepEqual(c.ssl, { ca: PEM, rejectUnauthorized: true });
    assert.doesNotMatch(c.connectionString, /sslmode/);
    assert.match(c.connectionString, /pooler\.supabase\.com:5432\/postgres$/);
    process.env.SXC_DATABASE_CA = PEM.replace(/\n/g, '\\n'); // pasted as one line
    assert.equal(connectionConfig(URL_).ssl.ca, PEM);
    process.env.SXC_DATABASE_CA = 'not a certificate';
    assert.throws(() => connectionConfig(URL_), /PEM certificate/);
  } finally { delete process.env.SXC_DATABASE_CA; }
});
