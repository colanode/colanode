import { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod/v4';

import { ApiErrorCode, apiErrorOutputSchema } from '@colanode/core';
import { OidcError, oidcService } from '@colanode/server/services/oidc-service';

const oidcCallbackQuerySchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

const buildClientRedirect = (
  baseRedirectUri: string,
  params: Record<string, string>
): string => {
  const url = new URL(baseRedirectUri);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
};

export const oidcCallbackRoute: FastifyPluginCallbackZod = (
  instance,
  _,
  done
) => {
  instance.route({
    method: 'GET',
    url: '/oidc/callback',
    schema: {
      querystring: oidcCallbackQuerySchema,
      response: {
        400: apiErrorOutputSchema,
      },
    },
    handler: async (request, reply) => {
      if (!oidcService.isEnabled()) {
        return reply.code(400).send({
          code: ApiErrorCode.OidcNotEnabled,
          message: 'OIDC login is not enabled on this server.',
        });
      }

      const { state, error, error_description: errorDescription } =
        request.query;

      if (!state) {
        return reply.code(400).send({
          code: ApiErrorCode.OidcInvalidState,
          message: 'Missing OIDC state parameter.',
        });
      }

      const statePayload = await oidcService.consumeState(state);
      if (!statePayload) {
        return reply.code(400).send({
          code: ApiErrorCode.OidcInvalidState,
          message: 'Invalid or expired OIDC login session.',
        });
      }

      if (error) {
        return reply.redirect(
          buildClientRedirect(statePayload.clientRedirectUri, {
            error: ApiErrorCode.OidcAuthFailed,
            error_description: errorDescription || error,
          })
        );
      }

      const rawUrl = request.raw.url ?? '';
      const queryIndex = rawUrl.indexOf('?');
      const queryString = queryIndex >= 0 ? rawUrl.slice(queryIndex + 1) : '';

      try {
        const otc = await oidcService.handleCallback({
          statePayload,
          queryString,
        });

        return reply.redirect(
          buildClientRedirect(statePayload.clientRedirectUri, { otc })
        );
      } catch (err) {
        if (err instanceof OidcError) {
          return reply.redirect(
            buildClientRedirect(statePayload.clientRedirectUri, {
              error: err.code,
              error_description: err.message,
            })
          );
        }

        request.log.error(err, 'OIDC callback failed');
        return reply.redirect(
          buildClientRedirect(statePayload.clientRedirectUri, {
            error: ApiErrorCode.OidcAuthFailed,
            error_description: 'Authentication failed. Please try again.',
          })
        );
      }
    },
  });

  done();
};
