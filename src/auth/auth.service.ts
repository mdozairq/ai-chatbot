import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import {
  createHmac,
  createPublicKey,
  timingSafeEqual,
  verify as verifySignature,
  type JsonWebKey,
} from 'node:crypto';
import { APP_CONFIG } from '../config/config.module.js';
import type { Config } from '../config/config.js';

export interface GoogleUser {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

type GoogleJwk = JsonWebKey & { kid: string; alg?: string; use?: string };
type GoogleClaims = {
  iss?: string;
  aud?: string | string[];
  azp?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
  exp?: number;
  iat?: number;
  nbf?: number;
};
type SessionClaims = GoogleUser & { iss: 'ozzy'; iat: number; exp: number };

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private signingKeys = new Map<string, GoogleJwk>();
  private signingKeysExpireAt = 0;

  constructor(@Inject(APP_CONFIG) private readonly config: Config) {}

  createSession(user: GoogleUser): { user: GoogleUser; sessionToken: string } {
    const secret = this.config.auth.session_secret;
    if (secret.length < 32) {
      throw new Error('AUTH_SESSION_SECRET must be configured with at least 32 characters');
    }
    const now = Math.floor(Date.now() / 1000);
    const claims: SessionClaims = { ...user, iss: 'ozzy', iat: now, exp: now + 60 * 60 * 24 * 14 };
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signed = `${header}.${payload}`;
    const signature = createHmac('sha256', secret).update(signed).digest('base64url');
    return { user, sessionToken: `${signed}.${signature}` };
  }

  verifySessionToken(token: string): GoogleUser {
    const secret = this.config.auth.session_secret;
    if (secret.length < 32) throw new UnauthorizedException('Sign-in session is not configured');
    try {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('Malformed session token');
      const [encodedHeader, encodedClaims, encodedSignature] = parts;
      const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString()) as { alg?: string };
      if (header.alg !== 'HS256') throw new Error('Unsupported session signature');
      const expected = createHmac('sha256', secret)
        .update(`${encodedHeader}.${encodedClaims}`)
        .digest();
      const actual = Buffer.from(encodedSignature, 'base64url');
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        throw new Error('Invalid session signature');
      }
      const claims = JSON.parse(Buffer.from(encodedClaims, 'base64url').toString()) as SessionClaims;
      const now = Math.floor(Date.now() / 1000);
      if (claims.iss !== 'ozzy' || !claims.sub || !claims.email || typeof claims.exp !== 'number' || claims.exp <= now) {
        throw new Error('Session claims are invalid or expired');
      }
      return {
        sub: claims.sub,
        email: claims.email,
        ...(claims.name ? { name: claims.name } : {}),
        ...(claims.picture ? { picture: claims.picture } : {}),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown session error';
      this.logger.warn(`Session token verification failed: ${reason}`);
      throw new UnauthorizedException('Sign-in session expired');
    }
  }

  async verifyGoogleIdToken(idToken: string): Promise<GoogleUser> {
    const audience = this.config.google.client_id;
    if (!audience) {
      throw new UnauthorizedException('Google sign-in is not configured');
    }

    try {
      const parts = idToken.split('.');
      if (parts.length !== 3) throw new Error('Malformed ID token');
      const [encodedHeader, encodedClaims, encodedSignature] = parts;
      const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString()) as {
        alg?: string;
        kid?: string;
      };
      if (header.alg !== 'RS256' || !header.kid) {
        throw new Error('Unsupported Google ID token signature');
      }
      const key = await this.getGoogleSigningKey(header.kid);
      const validSignature = verifySignature(
        'RSA-SHA256',
        Buffer.from(`${encodedHeader}.${encodedClaims}`),
        createPublicKey({ key, format: 'jwk' }),
        Buffer.from(encodedSignature, 'base64url'),
      );
      if (!validSignature) throw new Error('Invalid Google ID token signature');

      const claims = JSON.parse(Buffer.from(encodedClaims, 'base64url').toString()) as GoogleClaims;
      const now = Math.floor(Date.now() / 1000);
      const audienceMatches = Array.isArray(claims.aud)
        ? claims.aud.includes(audience)
        : claims.aud === audience;
      if (
        !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss ?? '') ||
        !audienceMatches ||
        (claims.azp !== undefined && claims.azp !== audience) ||
        typeof claims.exp !== 'number' || claims.exp <= now ||
        typeof claims.iat !== 'number' || claims.iat > now + 300 ||
        (typeof claims.nbf === 'number' && claims.nbf > now) ||
        !claims.sub || !claims.email ||
        !(claims.email_verified === true || claims.email_verified === 'true')
      ) {
        throw new Error('Google ID token claims were invalid');
      }
      return {
        sub: claims.sub,
        email: claims.email,
        ...(claims.name ? { name: claims.name } : {}),
        ...(claims.picture ? { picture: claims.picture } : {}),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown verification error';
      this.logger.warn(`Google ID token verification failed: ${reason}`);
      throw new UnauthorizedException('Invalid or expired Google sign-in credential');
    }
  }

  private async getGoogleSigningKey(kid: string): Promise<GoogleJwk> {
    if (Date.now() >= this.signingKeysExpireAt || !this.signingKeys.has(kid)) {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Could not load Google signing keys');
      const body = await response.json() as { keys?: GoogleJwk[] };
      if (!Array.isArray(body.keys)) throw new Error('Google signing keys were invalid');
      this.signingKeys = new Map(body.keys.map((key) => [key.kid, key]));
      const cacheControl = response.headers.get('cache-control') ?? '';
      const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] ?? 300);
      this.signingKeysExpireAt = Date.now() + Math.max(60, maxAge) * 1000;
    }
    const key = this.signingKeys.get(kid);
    if (!key || key.kty !== 'RSA' || key.alg && key.alg !== 'RS256') {
      throw new Error('Google signing key not found');
    }
    return key;
  }
}
