export default async function teardown() {
  try {
    const config = await fetch('http://127.0.0.1:24666/api/config').then(r => r.json());
    await fetch('http://127.0.0.1:24666/api/quit', { method: 'POST', headers: { 'X-Forge-Key': config.hostKey } });
  } catch { /* The server may already have exited after a test failure. */ }
}
