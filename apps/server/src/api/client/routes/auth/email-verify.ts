import { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import {
  AccountStatus,
  ApiErrorCode,
  apiErrorOutputSchema,
  emailVerifyInputSchema,
  loginOutputSchema,
} from '@colanode/core';
import { database } from '@colanode/server/data/database';
import { config } from '@colanode/server/lib/config';
import {
  buildLoginSuccessOutput,
  verifyOtpCode,
} from '@colanode/server/lib/accounts';

export const emailVerifyRoute: FastifyPluginCallbackZod = (
  instance,
  _,
  done
) => {
  instance.route({
    method: 'POST',
    url: '/email/verify',
    schema: {
      body: emailVerifyInputSchema,
      response: {
        200: loginOutputSchema,
        400: apiErrorOutputSchema,
        403: apiErrorOutputSchema,
        404: apiErrorOutputSchema,
        429: apiErrorOutputSchema,
      },
    },
    handler: async (request, reply) => {
      if (
        config.account.oidc.enabled &&
        config.account.oidc.disablePasswordLogin
      ) {
        return reply.code(403).send({
          code: ApiErrorCode.PasswordLoginDisabled,
          message: 'Password login is disabled on this server. Please sign in with SSO.',
        });
      }
      const input = request.body;
      const accountId = await verifyOtpCode(input.id, input.otp);

      if (!accountId) {
        return reply.code(400).send({
          code: ApiErrorCode.AccountOtpInvalid,
          message:
            'Invalid or expired OTP code. Please request a new OTP code.',
        });
      }

      const account = await database
        .updateTable('accounts')
        .returningAll()
        .set({
          status: AccountStatus.Active,
        })
        .where('id', '=', accountId)
        .executeTakeFirst();

      if (!account) {
        return reply.code(404).send({
          code: ApiErrorCode.AccountNotFound,
          message: 'Account not found.',
        });
      }

      const output = await buildLoginSuccessOutput(account, request.client);
      return output;
    },
  });

  done();
};
