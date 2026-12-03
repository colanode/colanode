import { z } from 'zod/v4';

import { resolveConfigReference } from './utils';

export const accountVerificationTypeSchema = z.enum([
  'automatic',
  'manual',
  'email',
]);

export type AccountVerificationType = z.infer<
  typeof accountVerificationTypeSchema
>;

export const googleConfigSchema = z
  .discriminatedUnion('enabled', [
    z.object({
      enabled: z.literal(true),
      clientId: z
        .string({
          error: 'Google client ID is required when Google login is enabled.',
        })
        .transform(resolveConfigReference),
      clientSecret: z
        .string({
          error:
            'Google client secret is required when Google login is enabled.',
        })
        .transform(resolveConfigReference),
    }),
    z.object({
      enabled: z.literal(false),
    }),
  ])
  .prefault({
    enabled: false,
  });

const normalizeOidcIssuerUrl = (
  value: string,
  ctx: z.core.$RefinementCtx<string>
): string => {
  const resolved = resolveConfigReference(value, ctx);
  if (resolved === z.NEVER) {
    return z.NEVER;
  }

  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    ctx.addIssue({
      code: 'invalid_value',
      message: 'OIDC issuer URL must be a valid absolute http(s) URL.',
      values: [resolved],
    });
    return z.NEVER;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    ctx.addIssue({
      code: 'invalid_value',
      message: 'OIDC issuer URL must use http or https.',
      values: [resolved],
    });
    return z.NEVER;
  }

  return resolved;
};

const oidcClaimsSchema = z
  .object({
    email: z.string().min(1).default('email'),
    name: z.string().min(1).default('name'),
    avatar: z.string().min(1).default('picture'),
  })
  .prefault({});

const oidcEnabledSchema = z.object({
  enabled: z.literal(true),
  displayName: z
    .string()
    .min(1)
    .default('SSO')
    .transform(resolveConfigReference),
  issuerUrl: z
    .string({
      error: 'OIDC issuer URL is required when OIDC login is enabled.',
    })
    .min(1)
    .transform(normalizeOidcIssuerUrl),
  clientId: z
    .string({
      error: 'OIDC client ID is required when OIDC login is enabled.',
    })
    .min(1)
    .transform(resolveConfigReference),
  clientSecret: z
    .string({
      error: 'OIDC client secret is required when OIDC login is enabled.',
    })
    .min(1)
    .transform(resolveConfigReference),
  scopes: z.array(z.string().min(1)).default(['openid', 'email', 'profile']),
  autoCreateAccount: z.boolean().default(true),
  autoLinkByVerifiedEmail: z.boolean().default(true),
  allowedDomains: z
    .array(z.string().min(1))
    .default([])
    .transform((domains) =>
      domains.map((d) => d.trim().toLowerCase()).filter(Boolean)
    ),
  disablePasswordLogin: z.boolean().default(false),
  claims: oidcClaimsSchema,
});

const oidcDisabledSchema = z
  .object({
    enabled: z.literal(false),
  })
  .loose();

export const oidcConfigSchema = z
  .discriminatedUnion('enabled', [oidcEnabledSchema, oidcDisabledSchema])
  .prefault({
    enabled: false,
  });

export type OidcConfig = z.infer<typeof oidcConfigSchema>;

export const accountConfigSchema = z
  .object({
    verificationType: accountVerificationTypeSchema
      .transform(resolveConfigReference)
      .default('automatic'),
    otpTimeout: z.coerce.number().default(600),
    google: googleConfigSchema,
    oidc: oidcConfigSchema,
  })
  .prefault({});

export type AccountConfig = z.infer<typeof accountConfigSchema>;
