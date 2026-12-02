import { exportJWK, generateKeyPair, importJWK, SignJWT, type JWK } from 'jose';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const ADMIN_EMAIL = 'e2e-admin@example.test';
export const MEMBER_EMAIL = 'e2e-member@example.test';
export type E2eKeys = { privateKey: JWK; publicKey: JWK };
export async function e2eKeys(): Promise<E2eKeys> {
  if (process.env.PT_E2E_KEYS_FILE)
    return JSON.parse(await readFile(process.env.PT_E2E_KEYS_FILE, 'utf8')) as E2eKeys;
  const pair = await generateKeyPair('EdDSA', { extractable: true });
  const keys = {
    privateKey: await exportJWK(pair.privateKey),
    publicKey: { ...(await exportJWK(pair.publicKey)), kid: 'e2e', alg: 'EdDSA' },
  };
  const path = join(tmpdir(), `panda-tasker-e2e-${process.pid}.json`);
  await writeFile(path, JSON.stringify(keys), { mode: 0o600 });
  process.env.PT_E2E_KEYS_FILE = path;
  return keys;
}
export async function authHeaders(email = ADMIN_EMAIL) {
  const keys = await e2eKeys();
  const key = await importJWK(keys.privateKey, 'EdDSA');
  const jwt = await new SignJWT({
    email,
    name: email === ADMIN_EMAIL ? 'E2E Admin' : 'E2E Member',
    email_verified: true,
  })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'e2e' })
    .setIssuer('panda-e2e')
    .setAudience('panda-e2e')
    .setSubject(email)
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(key);
  return { 'X-Gateway-Identity': jwt };
}
