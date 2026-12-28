// Loaded before every test file (--import): no test may depend on an EXC_* value it did not set itself.
for (const k of Object.keys(process.env)) if (k.startsWith('EXC_') || k === 'RENDER_GIT_COMMIT') delete process.env[k];
