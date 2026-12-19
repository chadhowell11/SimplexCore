// Loaded before every test file (--import): no test may depend on an SXC_* value it did not set itself.
for (const k of Object.keys(process.env)) if (k.startsWith('SXC_')) delete process.env[k];
