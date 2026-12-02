import { Injectable } from '@nestjs/common';
import { validateHeaderName } from 'node:http';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Actor } from '../utils/actor.js';
import { localActor } from '../utils/actor.js';
import { AppUnauthorizedException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';

const signingAlgorithms = new Set([
  'EdDSA',
  'Ed25519',
  'ES256',
  'ES384',
  'ES512',
  'RS256',
  'RS384',
  'RS512',
  'PS256',
  'PS384',
  'PS512',
]);

function requiredSetting(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`${name} is required when AUTH_MODE=oauth`);
  return value;
}

function logoutUrl(): string | null {
  const value = process.env.AUTH_LOGOUT_URL;
  if (!value) return null;
  if (!/[\\\s\p{Cc}]/u.test(value)) {
    if (value.startsWith('/') && !value.startsWith('//')) return value;
    if (/^https:\/\/[^/]/i.test(value) && URL.canParse(value)) {
      const url = new URL(value);
      if (!url.username && !url.password) return url.href;
    }
  }
  throw new Error('AUTH_LOGOUT_URL must be an absolute HTTPS URL or a same-origin path');
}

@Injectable()
export class AuthService {
  // Production must opt in explicitly: a missing AUTH_MODE must never expose the app as local admin.
  readonly mode = process.env.AUTH_MODE ?? (process.env.NODE_ENV === 'production' ? '' : 'none');
  readonly headerName: string = 'x-gateway-identity';
  readonly logoutUrl: string | null = null;
  private readonly proxy?: {
    issuer: string;
    audience: string;
    emails: Set<string>;
    algorithms: string[];
    jwks: ReturnType<typeof createRemoteJWKSet>;
  };

  constructor() {
    if (this.mode !== 'none' && this.mode !== 'oauth')
      throw new Error('AUTH_MODE must be set to none or oauth (required in production)');
    if (this.mode === 'none') return;

    const headerName = process.env.AUTH_PROXY_JWT_HEADER ?? 'X-Gateway-Identity';
    try {
      validateHeaderName(headerName);
    } catch {
      throw new Error('AUTH_PROXY_JWT_HEADER must be a valid HTTP header name');
    }
    this.headerName = headerName.toLowerCase();
    const jwksUrl = requiredSetting('AUTH_PROXY_JWKS_URL');
    if (!/^https?:\/\/[^/]/i.test(jwksUrl) || !URL.canParse(jwksUrl))
      throw new Error('AUTH_PROXY_JWKS_URL must be an absolute HTTP or HTTPS URL');
    const url = new URL(jwksUrl);
    if (url.username || url.password || url.hash)
      throw new Error(
        'AUTH_PROXY_JWKS_URL must be an absolute URL without credentials or a fragment'
      );
    const localHttp =
      process.env.NODE_ENV !== 'production' &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !localHttp)
      throw new Error(
        'AUTH_PROXY_JWKS_URL must use HTTPS (HTTP is allowed on loopback outside production)'
      );

    const issuer = requiredSetting('AUTH_PROXY_JWT_ISSUER');
    const audience = requiredSetting('AUTH_PROXY_JWT_AUDIENCE');
    const emails = new Set(
      requiredSetting('AUTH_ALLOWED_EMAILS')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!emails.size)
      throw new Error('AUTH_ALLOWED_EMAILS must contain at least one email when AUTH_MODE=oauth');
    const algorithms = (process.env.AUTH_PROXY_JWT_ALGORITHMS ?? 'EdDSA')
      .split(',')
      .map((algorithm) => algorithm.trim());
    if (algorithms.some((algorithm) => !signingAlgorithms.has(algorithm)))
      throw new Error(
        `AUTH_PROXY_JWT_ALGORITHMS must be a comma-separated list of: ${[...signingAlgorithms].join(', ')}`
      );

    this.logoutUrl = logoutUrl();
    this.proxy = {
      issuer,
      audience,
      emails,
      algorithms,
      jwks: createRemoteJWKSet(url, {
        cacheMaxAge: 600_000,
        cooldownDuration: 30_000,
        timeoutDuration: 5000,
      }),
    };
  }

  async authenticate(values: string[] | undefined): Promise<Actor> {
    if (!this.proxy) return localActor();
    if (!values?.length || (values.length === 1 && !values[0]))
      throw new AppUnauthorizedException(ErrorCode.AUTH_REQUIRED, 'Proxy identity JWT is required');
    if (values.length !== 1)
      throw new AppUnauthorizedException(ErrorCode.AUTH_INVALID, 'Multiple proxy identity headers');
    try {
      const { payload } = await jwtVerify(values[0], this.proxy.jwks, {
        algorithms: this.proxy.algorithms,
        issuer: this.proxy.issuer,
        audience: this.proxy.audience,
        requiredClaims: ['exp', 'iat', 'sub', 'email'],
        clockTolerance: 5,
      });
      const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
      if (
        !email ||
        email.length > 160 ||
        !this.proxy.emails.has(email) ||
        payload.email_verified === false
      )
        throw new Error('Email is not allowed');
      // Email is the stable ownership key; display names may change at the identity provider.
      return {
        name: email,
        email,
        displayName: typeof payload.name === 'string' ? payload.name : email,
        origin: localActor().origin,
      };
    } catch {
      throw new AppUnauthorizedException(ErrorCode.AUTH_INVALID, 'Invalid proxy identity JWT');
    }
  }
}
