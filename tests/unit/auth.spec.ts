import { createServer, type Server } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../src/services/auth.service.js';

describe('Proxy identity JWTs', () => {
  let http: Server;
  let key: CryptoKey;
  let auth: AuthService;
  let requests = 0;
  let publicKeys: JWK[];
  let ed25519: CryptoKey;
  beforeAll(async () => {
    const pair = await generateKeyPair('ES256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'local', alg: 'ES256' };
    const edPair = await generateKeyPair('EdDSA');
    ed25519 = edPair.privateKey;
    publicKeys = [jwk, { ...(await exportJWK(edPair.publicKey)), kid: 'ed25519', alg: 'EdDSA' }];
    http = createServer((_req, res) => {
      requests++;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ keys: publicKeys }));
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    const address = http.address();
    if (!address || typeof address === 'string') throw new Error('Missing JWKS port');
    vi.stubEnv('AUTH_MODE', 'oauth');
    vi.stubEnv('AUTH_PROXY_JWKS_URL', `http://127.0.0.1:${address.port}/jwks`);
    vi.stubEnv('AUTH_PROXY_JWT_ISSUER', 'tasks.example.com');
    vi.stubEnv('AUTH_PROXY_JWT_AUDIENCE', 'tasks.example.com');
    vi.stubEnv('AUTH_ALLOWED_EMAILS', 'luca@example.com');
    vi.stubEnv('AUTH_PROXY_JWT_ALGORITHMS', 'ES256');
    auth = new AuthService();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    http?.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  const token = (
    payload: Record<string, unknown> = {},
    issuer = 'tasks.example.com',
    audience = 'tasks.example.com',
    algorithm = 'ES256'
  ) =>
    new SignJWT({ email: 'luca@example.com', name: 'Luca', ...payload })
      .setProtectedHeader({ alg: algorithm, kid: algorithm === 'EdDSA' ? 'ed25519' : 'local' })
      .setSubject('user-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .setIssuer(issuer)
      .setAudience(audience)
      .sign(algorithm === 'EdDSA' ? ed25519 : key);
  it('verifies ES256 against a local HTTP JWKS, caches keys and extracts stable identity', async () => {
    expect(await auth.authenticate([await token()])).toMatchObject({
      name: 'luca@example.com',
      displayName: 'Luca',
      email: 'luca@example.com',
    });
    await auth.authenticate([await token()]);
    expect(requests).toBe(1);
  });
  it('rejects missing, duplicate, malformed and altered assertions', async () => {
    for (const value of [undefined, ['a', 'b'], ['garbage'], [`${await token()}x`]])
      await expect(auth.authenticate(value)).rejects.toMatchObject({
        errorCode: expect.stringMatching(/^AUTH_/),
      });
  });
  it('rejects the wrong audience and issuer, disallowed and unverified emails', async () => {
    for (const jwt of [
      await token({}, 'wrong'),
      await token({}, 'tasks.example.com', 'wrong'),
      await token({ email: 'other@example.com' }),
      await token({ email_verified: false }),
      await token({ email: null }),
    ])
      await expect(auth.authenticate([jwt])).rejects.toMatchObject({ errorCode: 'AUTH_INVALID' });
  });
  it('rejects expiration, missing expiration, future nbf and wrong signing keys', async () => {
    const expired = await new SignJWT({ email: 'luca@example.com' })
      .setProtectedHeader({ alg: 'ES256', kid: 'local' })
      .setSubject('1')
      .setIssuedAt()
      .setIssuer('tasks.example.com')
      .setAudience('tasks.example.com')
      .setExpirationTime('1s')
      .setExpirationTime(1)
      .sign(key);
    const noExpiry = await new SignJWT({ email: 'luca@example.com' })
      .setProtectedHeader({ alg: 'ES256', kid: 'local' })
      .setSubject('1')
      .setIssuedAt()
      .setIssuer('tasks.example.com')
      .setAudience('tasks.example.com')
      .sign(key);
    const other = await generateKeyPair('ES256');
    const wrong = await new SignJWT({ email: 'luca@example.com' })
      .setProtectedHeader({ alg: 'ES256', kid: 'local' })
      .setSubject('1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .setIssuer('tasks.example.com')
      .setAudience('tasks.example.com')
      .sign(other.privateKey);
    for (const jwt of [
      expired,
      noExpiry,
      wrong,
      await token({ nbf: Math.floor(Date.now() / 1000) + 300 }),
    ])
      await expect(auth.authenticate([jwt])).rejects.toMatchObject({ errorCode: 'AUTH_INVALID' });
  });
  it('rejects an otherwise valid token signed with a different algorithm', async () => {
    const jwt = await new SignJWT({ email: 'luca@example.com' })
      .setProtectedHeader({ alg: 'HS256', kid: 'local' })
      .setSubject('user-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .setIssuer('tasks.example.com')
      .setAudience('tasks.example.com')
      .sign(new Uint8Array(32));
    await expect(auth.authenticate([jwt])).rejects.toMatchObject({ errorCode: 'AUTH_INVALID' });
  });
  it('defaults to EdDSA and only accepts a different asymmetric algorithm when configured', async () => {
    const esToken = await token();
    const edToken = await token({}, undefined, undefined, 'EdDSA');
    vi.stubEnv('AUTH_PROXY_JWT_ALGORITHMS', undefined);
    const defaultAuth = new AuthService();
    expect(defaultAuth.headerName).toBe('x-gateway-identity');
    expect(defaultAuth.logoutUrl).toBeNull();
    await expect(defaultAuth.authenticate([edToken])).resolves.toMatchObject({
      email: 'luca@example.com',
    });
    await expect(defaultAuth.authenticate([esToken])).rejects.toMatchObject({
      errorCode: 'AUTH_INVALID',
    });

    vi.stubEnv('AUTH_PROXY_JWT_ALGORITHMS', 'EdDSA, ES256');
    const mixedAuth = new AuthService();
    for (const jwt of [edToken, esToken])
      await expect(mixedAuth.authenticate([jwt])).resolves.toMatchObject({
        email: 'luca@example.com',
      });
    vi.stubEnv('AUTH_PROXY_JWT_ALGORITHMS', 'ES256');
  });
  it('refreshes cached JWKS for a rotated kid after the cooldown', async () => {
    const pair = await generateKeyPair('ES256');
    publicKeys = [
      ...publicKeys,
      { ...(await exportJWK(pair.publicKey)), kid: 'rotated', alg: 'ES256' },
    ];
    const jwt = await new SignJWT({ email: 'luca@example.com' })
      .setProtectedHeader({ alg: 'ES256', kid: 'rotated' })
      .setSubject('user-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .setIssuer('tasks.example.com')
      .setAudience('tasks.example.com')
      .sign(pair.privateKey);
    const previousRequests = requests;
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31000);
    try {
      expect(await auth.authenticate([jwt])).toMatchObject({ email: 'luca@example.com' });
      expect(requests).toBe(previousRequests + 1);
      await auth.authenticate([jwt]);
      expect(requests).toBe(previousRequests + 1);
    } finally {
      now.mockRestore();
    }
  });
});

describe('auth configuration', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('defaults to the existing local actor', async () => {
    vi.stubEnv('AUTH_MODE', 'none');
    vi.stubEnv('LOCAL_USER_NAME', 'Local test');
    expect(await new AuthService().authenticate(undefined)).toMatchObject({ name: 'Local test' });
  });
  it('lists the valid modes for an unsupported mode or missing production mode', () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const value of ['wrong', undefined]) {
      vi.stubEnv('AUTH_MODE', value);
      expect(() => new AuthService()).toThrow('AUTH_MODE must be set to none or oauth');
    }
  });

  describe('oauth mode', () => {
    beforeEach(() => {
      vi.stubEnv('AUTH_MODE', 'oauth');
      vi.stubEnv('AUTH_PROXY_JWKS_URL', 'https://auth.example.com/.well-known/jwks.json');
      vi.stubEnv('AUTH_PROXY_JWT_ISSUER', 'https://auth.example.com');
      vi.stubEnv('AUTH_PROXY_JWT_AUDIENCE', 'tasks.example.com');
      vi.stubEnv('AUTH_ALLOWED_EMAILS', 'owner@example.com');
    });

    it.each([
      ['AUTH_PROXY_JWKS_URL', ''],
      ['AUTH_PROXY_JWKS_URL', '/jwks'],
      ['AUTH_PROXY_JWKS_URL', 'http://auth.example.com/jwks'],
      ['AUTH_PROXY_JWKS_URL', 'https://user:password@auth.example.com/jwks'],
      ['AUTH_PROXY_JWT_ISSUER', ''],
      ['AUTH_PROXY_JWT_AUDIENCE', ''],
      ['AUTH_ALLOWED_EMAILS', ', ,'],
      ['AUTH_PROXY_JWT_HEADER', 'invalid header'],
      ['AUTH_PROXY_JWT_ALGORITHMS', ''],
      ['AUTH_PROXY_JWT_ALGORITHMS', 'EdDSA,none'],
      ['AUTH_PROXY_JWT_ALGORITHMS', 'ES256,HS256'],
      ['AUTH_PROXY_JWT_ALGORITHMS', 'unknown'],
      ['AUTH_LOGOUT_URL', '//auth.example.com/logout'],
      ['AUTH_LOGOUT_URL', 'javascript:void(0)'],
      ['AUTH_LOGOUT_URL', 'http://auth.example.com/logout'],
    ])('rejects invalid %s (%s)', (name, value) => {
      vi.stubEnv(name, value);
      expect(() => new AuthService()).toThrow(name);
    });
  });
});
