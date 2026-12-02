import { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import {
  AccountStatus,
  ApiErrorCode,
  apiErrorOutputSchema,
  loginOutputSchema,
  oidcExchangeInputSchema,
} from '@colanode/core';
import {
  buildLoginSuccessOutput,
  buildLoginVerifyOutput,
} from '@colanode/server/lib/accounts';
import { config } from '@colanode/server/lib/config';
import { OidcError, oidcService } from '@colanode/server/services/oidc-service';

export const oidcExchangeRoute: FastifyPluginCallbackZod = (
  instance,
  _,
  done
) => {
  instance.route({
    method: 'POST',
    url: '/oidc/exchange',
    schema: {
      body: oidcExchangeInputSchema,
      response: {
        200: loginOutputSchema,
        400: apiErrorOutputSchema,
        401: apiErrorOutputSchema,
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
        const account = await oidcService.consumeOtc(request.body.otc);

        if (account.status === AccountStatus.Unverified) {
          if (config.account.verificationType === 'email') {
            return await buildLoginVerifyOutput(account);
          }

          return reply.code(400).send({
            code: ApiErrorCode.AccountPendingVerification,
            message:
              'Account is not verified yet. Contact your administrator to verify your account.',
          });
        }

        return await buildLoginSuccessOutput(account, request.client);
      } catch (error) {
        if (error instanceof OidcError) {
          return reply.code(error.statusCode).send({
            code: error.code,
            message: error.message,
          });
        }

        request.log.error(error, 'Failed to exchange OIDC login code');
        return reply.code(400).send({
          code: ApiErrorCode.OidcAuthFailed,
          message: 'Failed to complete OIDC login.',
        });
      }
    },
  });

  done();
};
