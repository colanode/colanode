import crypto from 'node:crypto';

import ky from 'ky';
import * as oidc from 'openid-client';
import sharp from 'sharp';

import {
  AccountStatus,
  ApiErrorCode,
  generateId,
  IdType,
  OidcClientType,
} from '@colanode/core';
import { database } from '@colanode/server/data/database';
import { redis } from '@colanode/server/data/redis';
import { SelectAccount, UpdateAccount } from '@colanode/server/data/schema';
import { config } from '@colanode/server/lib/config';
import { storage } from '@colanode/server/lib/storage';

const OIDC_STATE_TTL_SECONDS = 300;
const OIDC_OTC_TTL_SECONDS = 60;
const OIDC_AVATAR_TIMEOUT_MS = 10_000;

export interface OidcStatePayload {
  codeVerifier: string;
  nonce: string;
  clientType: OidcClientType;
  clientRedirectUri: string;
  serverCallbackUri: string;
}

export interface OidcOtcPayload {
  accountId: string;
}

export class OidcError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly statusCode: 400 | 401 | 403 = 400
  ) {
    super(message);
  }
}

const getStateRedisKey = (state: string) => `oidc:state:${state}`;
const getOtcRedisKey = (otc: string) => `oidc:otc:${otc}`;

const getAllowedWebOrigins = (): Set<string> => {
  const origins = new Set<string>();

  if (config.web) {
    try {
      origins.add(
        new URL(`${config.web.protocol}://${config.web.domain}`).origin
      );
    } catch {
      // Ignore invalid web config
    }
  }

  const corsOrigin = config.cors.origin;
  const corsOrigins =
    typeof corsOrigin === 'string'
      ? [corsOrigin]
      : Array.isArray(corsOrigin)
        ? corsOrigin
        : [];

  for (const raw of corsOrigins) {
    if (raw === '*') {
      continue;
    }
    try {
      origins.add(new URL(raw).origin);
    } catch {
      // Ignore non-URL CORS entries
    }
  }

  return origins;
};

export const validateClientRedirectUri = (
  clientType: OidcClientType,
  redirectUri?: string
): string => {
  if (clientType === 'web') {
    const allowedOrigins = getAllowedWebOrigins();

    if (!redirectUri) {
      if (config.web) {
        return `${config.web.protocol}://${config.web.domain}/auth/oidc/callback`;
      }
      const firstOrigin = allowedOrigins.values().next().value;
      if (firstOrigin) {
        return `${firstOrigin}/auth/oidc/callback`;
      }
      throw new OidcError(
        ApiErrorCode.OidcAuthFailed,
        'Web redirect URI could not be determined.'
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(redirectUri);
    } catch {
      throw new OidcError(
        ApiErrorCode.OidcAuthFailed,
        'Invalid web redirect URI.'
      );
    }

    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.pathname !== '/auth/oidc/callback' ||
      !allowedOrigins.has(parsed.origin)
    ) {
      throw new OidcError(
        ApiErrorCode.OidcAuthFailed,
        'Redirect URI is not allowed.'
      );
    }

    return `${parsed.origin}${parsed.pathname}`;
  }

  if (!redirectUri) {
    throw new OidcError(
      ApiErrorCode.OidcAuthFailed,
      'Desktop redirect URI is required.'
    );
  }

  if (redirectUri === 'colanode://oidc/callback') {
    return redirectUri;
  }

  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new OidcError(
      ApiErrorCode.OidcAuthFailed,
      'Invalid desktop redirect URI.'
    );
  }

  const port = Number(parsed.port);
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    parsed.pathname !== '/oidc/callback'
  ) {
    throw new OidcError(
      ApiErrorCode.OidcAuthFailed,
      'Desktop redirect URI must be a 127.0.0.1 loopback or colanode:// callback.'
    );
  }

  return `${parsed.origin}${parsed.pathname}`;
};

export const isEmailDomainAllowed = (
  email: string,
  allowedDomains: string[]
): boolean => {
  if (allowedDomains.length === 0) {
    return true;
  }

  const atIndex = email.lastIndexOf('@');
  if (atIndex === -1) {
    return false;
  }

  const domain = email.slice(atIndex + 1).toLowerCase();
  return allowedDomains.some((allowed) => allowed.toLowerCase() === domain);
};

const uploadOidcPictureAsAvatar = async (
  pictureUrl: string
): Promise<string | null> => {
  try {
    const arrayBuffer = await ky
      .get(pictureUrl, { timeout: OIDC_AVATAR_TIMEOUT_MS })
      .arrayBuffer();

    const jpegBuffer = await sharp(Buffer.from(arrayBuffer))
      .resize({ width: 500, height: 500, fit: 'inside' })
      .jpeg()
      .toBuffer();

    const avatarId = generateId(IdType.Avatar);
    await storage.upload(`avatars/${avatarId}.jpeg`, jpegBuffer, 'image/jpeg');
    return avatarId;
  } catch {
    return null;
  }
};

const getStringClaim = (
  claims: Record<string, unknown>,
  key: string
): string | undefined => {
  const value = claims[key];
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return undefined;
};

const isEmailVerifiedClaim = (claims: Record<string, unknown>): boolean => {
  return claims.email_verified === true || claims.email_verified === 'true';
};

class OidcService {
  private discoveredConfig: oidc.Configuration | null = null;
  private discoveredIssuer: string | null = null;

  public isEnabled(): boolean {
    return config.account.oidc.enabled;
  }

  public isPasswordLoginDisabled(): boolean {
    return (
      config.account.oidc.enabled && config.account.oidc.disablePasswordLogin
    );
  }

  private async getConfiguration(): Promise<oidc.Configuration> {
    if (!config.account.oidc.enabled) {
      throw new OidcError(
        ApiErrorCode.OidcNotEnabled,
        'OIDC login is not enabled.'
      );
    }

    const { issuerUrl, clientId, clientSecret } = config.account.oidc;

    if (this.discoveredConfig && this.discoveredIssuer === issuerUrl) {
      return this.discoveredConfig;
    }

    const parsedIssuer = new URL(issuerUrl);
    const allowInsecure =
      process.env.NODE_ENV !== 'production' &&
      parsedIssuer.protocol === 'http:' &&
      (parsedIssuer.hostname === 'localhost' ||
        parsedIssuer.hostname === '127.0.0.1');

    const discovered = await oidc.discovery(
      parsedIssuer,
      clientId,
      clientSecret,
      undefined,
      allowInsecure ? { execute: [oidc.allowInsecureRequests] } : undefined
    );

    this.discoveredConfig = discovered;
    this.discoveredIssuer = issuerUrl;
    return discovered;
  }

  public async startAuth(params: {
    clientType: OidcClientType;
    redirectUri?: string;
    serverCallbackUri: string;
  }): Promise<string> {
    if (!config.account.oidc.enabled) {
      throw new OidcError(
        ApiErrorCode.OidcNotEnabled,
        'OIDC login is not enabled.'
      );
    }

    const clientRedirectUri = validateClientRedirectUri(
      params.clientType,
      params.redirectUri
    );

    const configuration = await this.getConfiguration();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();

    const statePayload: OidcStatePayload = {
      codeVerifier,
      nonce,
      clientType: params.clientType,
      clientRedirectUri,
      serverCallbackUri: params.serverCallbackUri,
    };

    await redis.set(getStateRedisKey(state), JSON.stringify(statePayload), {
      expiration: {
        type: 'EX',
        value: OIDC_STATE_TTL_SECONDS,
      },
    });

    const scope = config.account.oidc.scopes.join(' ');
    const authorizationUrl = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: params.serverCallbackUri,
      scope,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    });

    return authorizationUrl.toString();
  }

  public async consumeState(state: string): Promise<OidcStatePayload | null> {
    const raw = await redis.getDel(getStateRedisKey(state));
    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as OidcStatePayload;
    } catch {
      return null;
    }
  }

  public async handleCallback(params: {
    statePayload: OidcStatePayload;
    queryString: string;
  }): Promise<string> {
    if (!config.account.oidc.enabled) {
      throw new OidcError(
        ApiErrorCode.OidcNotEnabled,
        'OIDC login is not enabled.'
      );
    }

    const oidcConfig = config.account.oidc;
    const configuration = await this.getConfiguration();
    const currentUrl = new URL(
      `${params.statePayload.serverCallbackUri}${params.queryString ? `?${params.queryString}` : ''}`
    );

    const expectedState = currentUrl.searchParams.get('state') ?? undefined;
    if (!expectedState) {
      throw new OidcError(
        ApiErrorCode.OidcInvalidState,
        'Missing OIDC state parameter.'
      );
    }

    let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
    try {
      tokens = await oidc.authorizationCodeGrant(configuration, currentUrl, {
        pkceCodeVerifier: params.statePayload.codeVerifier,
        expectedState,
        expectedNonce: params.statePayload.nonce,
        idTokenExpected: true,
      });
    } catch {
      throw new OidcError(
        ApiErrorCode.OidcAuthFailed,
        'Failed to verify OIDC authorization response.'
      );
    }

    const idTokenClaims = tokens.claims();
    if (!idTokenClaims?.sub) {
      throw new OidcError(
        ApiErrorCode.OidcAuthFailed,
        'OIDC ID token is missing subject claim.'
      );
    }

    let mergedClaims: Record<string, unknown> = { ...idTokenClaims };
    const issuer =
      (typeof idTokenClaims.iss === 'string' && idTokenClaims.iss) ||
      configuration.serverMetadata().issuer ||
      oidcConfig.issuerUrl;
    const subject = idTokenClaims.sub;

    const needsUserInfo =
      !getStringClaim(mergedClaims, oidcConfig.claims.email) ||
      !getStringClaim(mergedClaims, oidcConfig.claims.name) ||
      !getStringClaim(mergedClaims, oidcConfig.claims.avatar) ||
      mergedClaims.email_verified === undefined;

    if (needsUserInfo && tokens.access_token) {
      try {
        const userInfo = await oidc.fetchUserInfo(
          configuration,
          tokens.access_token,
          subject
        );
        mergedClaims = { ...userInfo, ...mergedClaims };
        if (mergedClaims.email_verified === undefined && userInfo.email_verified !== undefined) {
          mergedClaims.email_verified = userInfo.email_verified;
        }
      } catch {
        // Proceed with ID token claims if userinfo endpoint is unavailable
      }
    }

    const emailRaw = getStringClaim(mergedClaims, oidcConfig.claims.email);
    const email = emailRaw?.toLowerCase();
    const emailVerified = isEmailVerifiedClaim(mergedClaims);
    const name =
      getStringClaim(mergedClaims, oidcConfig.claims.name) ||
      email?.split('@')[0] ||
      'User';
    const picture = getStringClaim(mergedClaims, oidcConfig.claims.avatar);

    const account = await this.resolveOrProvisionAccount({
      issuer,
      subject,
      email,
      emailVerified,
      name,
      picture,
    });

    const otc = crypto.randomBytes(32).toString('base64url');
    const otcPayload: OidcOtcPayload = {
      accountId: account.id,
    };

    await redis.set(getOtcRedisKey(otc), JSON.stringify(otcPayload), {
      expiration: {
        type: 'EX',
        value: OIDC_OTC_TTL_SECONDS,
      },
    });

    return otc;
  }

  public async resolveOrProvisionAccount(params: {
    issuer: string;
    subject: string;
    email?: string;
    emailVerified: boolean;
    name: string;
    picture?: string;
  }): Promise<SelectAccount> {
    if (!config.account.oidc.enabled) {
      throw new OidcError(
        ApiErrorCode.OidcNotEnabled,
        'OIDC login is not enabled.'
      );
    }

    const oidcConfig = config.account.oidc;
    const now = new Date();

    // 1. Exact identity match by (issuer, subject)
    const existingIdentity = await database
      .selectFrom('account_oidc_identities')
      .where('issuer', '=', params.issuer)
      .where('subject', '=', params.subject)
      .selectAll()
      .executeTakeFirst();

    if (existingIdentity) {
      await database
        .updateTable('account_oidc_identities')
        .set({
          last_login_at: now,
          email: params.email ?? existingIdentity.email,
        })
        .where('id', '=', existingIdentity.id)
        .execute();

      const account = await database
        .selectFrom('accounts')
        .where('id', '=', existingIdentity.account_id)
        .selectAll()
        .executeTakeFirst();

      if (!account) {
        throw new OidcError(
          ApiErrorCode.AccountNotFound,
          'Linked account not found.'
        );
      }

      return account;
    }

    if (!params.email) {
      throw new OidcError(
        ApiErrorCode.OidcAuthFailed,
        'OIDC provider did not return an email address.'
      );
    }

    if (!isEmailDomainAllowed(params.email, oidcConfig.allowedDomains)) {
      throw new OidcError(
        ApiErrorCode.OidcDomainNotAllowed,
        'Your email domain is not allowed to sign in to this server.',
        403
      );
    }

    // 2. Check existing account by verified email
    let existingAccount = await database
      .selectFrom('accounts')
      .where('email', '=', params.email)
      .selectAll()
      .executeTakeFirst();

    if (existingAccount) {
      if (!oidcConfig.autoLinkByVerifiedEmail) {
        throw new OidcError(
          ApiErrorCode.OidcAccountNotAllowed,
          'Automatic linking to existing accounts is disabled.',
          403
        );
      }

      if (!params.emailVerified) {
        throw new OidcError(
          ApiErrorCode.OidcEmailUnverified,
          'Your OIDC provider must assert a verified email to link an existing account.',
          403
        );
      }

      const updateAccount: UpdateAccount = {};
      if (existingAccount.status !== AccountStatus.Active) {
        updateAccount.status = AccountStatus.Active;
      }
      if (!existingAccount.avatar && params.picture) {
        updateAccount.avatar = await uploadOidcPictureAsAvatar(params.picture);
      }

      const linkedAccount = await database.transaction().execute(async (trx) => {
        await trx
          .insertInto('account_oidc_identities')
          .values({
            id: generateId(IdType.OidcIdentity),
            account_id: existingAccount!.id,
            issuer: params.issuer,
            subject: params.subject,
            email: params.email!,
            created_at: now,
            last_login_at: now,
          })
          .execute();

        if (Object.keys(updateAccount).length > 0) {
          updateAccount.updated_at = now;
          const updated = await trx
            .updateTable('accounts')
            .returningAll()
            .set(updateAccount)
            .where('id', '=', existingAccount!.id)
            .executeTakeFirst();
          return updated ?? existingAccount!;
        }

        return existingAccount!;
      });

      return linkedAccount;
    }

    // 3. JIT Provisioning
    if (!oidcConfig.autoCreateAccount) {
      throw new OidcError(
        ApiErrorCode.OidcAccountNotAllowed,
        'Automatic account creation is disabled. Contact your administrator.',
        403
      );
    }

    const avatar = params.picture
      ? await uploadOidcPictureAsAvatar(params.picture)
      : null;

    const status =
      params.emailVerified || config.account.verificationType === 'automatic'
        ? AccountStatus.Active
        : AccountStatus.Unverified;

    const createdAccount = await database.transaction().execute(async (trx) => {
      const account = await trx
        .insertInto('accounts')
        .values({
          id: generateId(IdType.Account),
          name: params.name,
          email: params.email!,
          avatar,
          status,
          created_at: now,
          password: null,
          attributes: null,
        })
        .returningAll()
        .executeTakeFirst();

      if (!account) {
        throw new OidcError(
          ApiErrorCode.AccountCreationFailed,
          'Failed to create account.'
        );
      }

      await trx
        .insertInto('account_oidc_identities')
        .values({
          id: generateId(IdType.OidcIdentity),
          account_id: account.id,
          issuer: params.issuer,
          subject: params.subject,
          email: params.email!,
          created_at: now,
          last_login_at: now,
        })
        .execute();

      return account;
    });

    return createdAccount;
  }

  public async consumeOtc(otc: string): Promise<SelectAccount> {
    const raw = await redis.getDel(getOtcRedisKey(otc));
    if (!raw) {
      throw new OidcError(
        ApiErrorCode.OidcInvalidState,
        'Invalid or expired OIDC login code.',
        401
      );
    }

    let payload: OidcOtcPayload;
    try {
      payload = JSON.parse(raw) as OidcOtcPayload;
    } catch {
      throw new OidcError(
        ApiErrorCode.OidcInvalidState,
        'Invalid OIDC login code.',
        401
      );
    }

    const account = await database
      .selectFrom('accounts')
      .where('id', '=', payload.accountId)
      .selectAll()
      .executeTakeFirst();

    if (!account) {
      throw new OidcError(ApiErrorCode.AccountNotFound, 'Account not found.');
    }

    return account;
  }
}

export const oidcService = new OidcService();
