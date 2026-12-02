import { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import ms from 'ms';

import {
  generateId,
  IdType,
  ApiErrorCode,
  EmailPasswordResetInitOutput,
  apiErrorOutputSchema,
  emailPasswordResetInitOutputSchema,
  emailPasswordResetInitInputSchema,
} from '@colanode/core';
import { database } from '@colanode/server/data/database';
import { config } from '@colanode/server/lib/config';
import { generateOtpCode, saveOtp } from '@colanode/server/lib/otps';
import { isAuthEmailRateLimited } from '@colanode/server/lib/rate-limits';
import { jobService } from '@colanode/server/services/job-service';
import {
  AccountPasswordResetOtpAttributes,
  Otp,
} from '@colanode/server/types/otps';

export const emailPasswordResetInitRoute: FastifyPluginCallbackZod = (
  instance,
  _,
  done
) => {
  instance.route({
    method: 'POST',
    url: '/email/password-reset/init',
    schema: {
      body: emailPasswordResetInitInputSchema,
      response: {
        200: emailPasswordResetInitOutputSchema,
        400: apiErrorOutputSchema,
        403: apiErrorOutputSchema,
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
      const email = input.email.toLowerCase();

      const isEmailRateLimited = await isAuthEmailRateLimited(email);
      if (isEmailRateLimited) {
        return reply.code(429).send({
          code: ApiErrorCode.TooManyRequests,
          message: 'Too many authentication attempts. Please try again later.',
        });
      }

      const id = generateId(IdType.OtpCode);
      const expiresAt = new Date(
        Date.now() + ms(`${config.account.otpTimeout} seconds`)
      ).toISOString();
      const otpCode = generateOtpCode();

      const account = await database
        .selectFrom('accounts')
        .selectAll()
        .where('email', '=', email)
        .executeTakeFirst();

      if (!account) {
        const output: EmailPasswordResetInitOutput = {
          id,
          expiresAt,
        };
        return output;
      }

      const otp: Otp<AccountPasswordResetOtpAttributes> = {
        id,
        expiresAt,
        otp: otpCode,
        attributes: {
          accountId: account.id,
          attempts: 0,
        },
      };

      await saveOtp(id, otp);
      await jobService.addJob({
        type: 'email.password.reset.send',
        otpId: id,
      });

      const output: EmailPasswordResetInitOutput = {
        id,
        expiresAt,
      };

      return output;
    },
  });

  done();
};
