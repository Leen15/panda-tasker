// Test harness only: it serves ephemeral public keys, never a bypass in the application.
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { spawn } from 'node:child_process';
import { e2eKeys, ADMIN_EMAIL, MEMBER_EMAIL } from '../tests/e2e/auth-fixture.js';
const probe = createNetServer();
await new Promise<void>((resolve, reject) => {
  probe.once('error', reject);
  probe.listen(Number(process.env.PT_E2E_PORT ?? '4300'), '127.0.0.1', () =>
    probe.close(() => resolve())
  );
});
const keys = await e2eKeys();
const jwks = createServer((_req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ keys: [keys.publicKey] }));
});
await new Promise<void>((resolve) => jwks.listen(0, '127.0.0.1', resolve));
const address = jwks.address();
if (!address || typeof address === 'string') throw new Error('No JWKS address');
const child = spawn('npm', ['run', 'start:dev'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: process.env.PT_E2E_PORT ?? '4300',
    AUTH_MODE: 'oauth',
    AUTH_PROXY_JWT_HEADER: 'X-Gateway-Identity',
    AUTH_PROXY_JWT_ALGORITHMS: 'EdDSA',
    AUTH_LOGOUT_URL: '/logout',
    ADMIN_EMAILS: ADMIN_EMAIL,
    AUTH_ALLOWED_EMAILS: `${ADMIN_EMAIL},${MEMBER_EMAIL}`,
    AUTH_PROXY_JWT_ISSUER: 'panda-e2e',
    AUTH_PROXY_JWT_AUDIENCE: 'panda-e2e',
    AUTH_PROXY_JWKS_URL: `http://127.0.0.1:${address.port}/jwks`,
  },
});
let isStopping = false;
function stop() {
  if (isStopping) return;
  isStopping = true;
  if (child.pid) {
    try {
      child.kill('SIGTERM');
    } catch {
      /* already stopped */
    }
  }
  jwks.closeAllConnections();
  jwks.close();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
child.on('exit', (code) => {
  stop();
  process.exitCode = code ?? 0;
});
