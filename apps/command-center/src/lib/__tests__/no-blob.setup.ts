/** Runs before every test file: whatever the shell has set, no test may reach a real Blob store. */
for (const name of Object.keys(process.env)) {
  if (/BLOB_|^VERCEL/.test(name)) delete process.env[name];
}
