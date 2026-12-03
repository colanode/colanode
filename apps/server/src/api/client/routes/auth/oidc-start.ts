import { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import {
  ApiErrorCode,
  apiErrorOutputSchema,
  oidcStartInputSchema,
  oidcStartOutputSchema,
} from '@colanode/core';
import { generateUrl } from '@colanode/server/lib/fastify';
import { OidcError, oidcService } from '@colanode/server/services/oidc-service';

export const oidcStartRoute: FastifyPluginCallbackZod = (
  instance,
  _,
  done
) => {
  instance.route({
    method: 'POST',
    url: '/oidc/start',
    schema: {
      body: oidcStartInputSchema,
      response: {
        200: oidcStartOutputSchema,
        400: apiErrorOutputSchema,
        403: apiErrorOutputSchema,
        429: apiErrorOutputSchema,
      },
    },
    handler: async (request, reply) => {
      if (!oidcService.isEnabled()) {
        return reply.code(400).send({
          code: ApiErrorCode.OidcNotEnabled,
          message: 'OIDC login is not enabled on this server.',
        });
      }

      try {
        const serverCallbackUri = generateUrl(
          request,
          '/client/v1/auth/oidc/callback'
        );

        const authorizationUrl = await oidcService.startAuth({
          clientType: request.body.clientType,
          redirectUri: request.body.redirectUri,
          serverCallbackUri,
        });

        return { authorizationUrl };
      } catch (error) {
        if (error instanceof OidcError) {
          return reply.code(error.statusCode === 401 ? 400 : error.statusCode).send({
            code: error.code,
            message: error.message,
          });
        }

        request.log.error(error, 'Failed to start OIDC login');
        return reply.code(400).send({
          code: ApiErrorCode.OidcAuthFailed,
          message: 'Failed to start OIDC login.',
        });
      }
    },
  });

  done();
};
