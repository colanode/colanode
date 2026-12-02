import { describe, expect, it } from 'vitest';

import { ApiErrorCode } from '@colanode/core';
import { accountConfigSchema } from '@colanode/server/lib/config/account';
import {
  isEmailDomainAllowed,
  OidcError,
  validateClientRedirectUri,
} from '@colanode/server/services/oidc-service';

describe('OIDC configuration schema', () => {
  it('defaults to disabled when oidc is omitted', () => {
    const parsed = accountConfigSchema.parse({});
    expect(parsed.oidc.enabled).toBe(false);
  });

  it('allows enabled=false while preserving saved credentials', () => {
    const parsed = accountConfigSchema.parse({
      oidc: {
        enabled: false,
        issuerUrl: 'https://sso.example.com/application/o/colanode/',
        clientId: 'saved-id',
      },
    });
    expect(parsed.oidc.enabled).toBe(false);
  });

  it('validates required fields when oidc is enabled', () => {
    const result = accountConfigSchema.safeParse({
      oidc: {
        enabled: true,
        issuerUrl: 'not-a-url',
      },
    });
    expect(result.success).toBe(false);
  });

  it('parses enabled oidc config with defaults and normalized domains', () => {
    const parsed = accountConfigSchema.parse({
      oidc: {
        enabled: true,
        displayName: 'Authentik',
        issuerUrl: 'https://sso.example.com/application/o/colanode/',
        clientId: 'cid',
        clientSecret: 'csec',
        allowedDomains: [' Example.COM ', 'sub.Example.org'],
        disablePasswordLogin: true,
      },
    });

    expect(parsed.oidc.enabled).toBe(true);
    if (parsed.oidc.enabled) {
      expect(parsed.oidc.displayName).toBe('Authentik');
      expect(parsed.oidc.scopes).toEqual(['openid', 'email', 'profile']);
      expect(parsed.oidc.autoCreateAccount).toBe(true);
      expect(parsed.oidc.autoLinkByVerifiedEmail).toBe(true);
      expect(parsed.oidc.allowedDomains).toEqual([
        'example.com',
        'sub.example.org',
      ]);
      expect(parsed.oidc.disablePasswordLogin).toBe(true);
      expect(parsed.oidc.claims).toEqual({
        email: 'email',
        name: 'name',
        avatar: 'picture',
      });
    }
  });
});

describe('OIDC security helpers', () => {
  it('validates allowed email domains', () => {
    expect(isEmailDomainAllowed('alice@anything.com', [])).toBe(true);
    expect(isEmailDomainAllowed('alice@example.com', ['example.com'])).toBe(
      true
    );
    expect(isEmailDomainAllowed('ALICE@EXAMPLE.COM', ['example.com'])).toBe(
      true
    );
    expect(isEmailDomainAllowed('charlie@other.com', ['example.com'])).toBe(
      false
    );
  });

  it('accepts valid desktop loopback and custom protocol redirect URIs', () => {
    expect(
      validateClientRedirectUri('desktop', 'http://127.0.0.1:54321/oidc/callback')
    ).toBe('http://127.0.0.1:54321/oidc/callback');
    expect(
      validateClientRedirectUri('desktop', 'colanode://oidc/callback')
    ).toBe('colanode://oidc/callback');
  });

  it('rejects untrusted desktop and web redirect URIs', () => {
    expect(() =>
      validateClientRedirectUri('desktop', 'https://evil.example/oidc/callback')
    ).toThrow(OidcError);

    expect(() =>
      validateClientRedirectUri('web', 'https://evil.example/auth/oidc/callback')
    ).toThrow(OidcError);

    try {
      validateClientRedirectUri('web', 'https://evil.example/auth/oidc/callback');
    } catch (err) {
      expect(err).toBeInstanceOf(OidcError);
      expect((err as OidcError).code).toBe(ApiErrorCode.OidcAuthFailed);
    }
  });
});
