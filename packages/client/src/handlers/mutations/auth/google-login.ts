import { AuthMutationHandlerBase } from '@colanode/client/handlers/mutations/auth/base';
import { parseApiError } from '@colanode/client/lib/ky';
import { MutationHandler } from '@colanode/client/lib/types';
import {
  GoogleLoginMutationInput,
  MutationError,
  MutationErrorCode,
} from '@colanode/client/mutations';
import { AppService } from '@colanode/client/services/app-service';
import { GoogleLoginInput, LoginOutput } from '@colanode/core';

export class GoogleLoginMutationHandler
  extends AuthMutationHandlerBase
  implements MutationHandler<GoogleLoginMutationInput>
{
  constructor(appService: AppService) {
    super(appService);
  }

  async handleMutation(input: GoogleLoginMutationInput): Promise<LoginOutput> {
    const server = this.app.getServer(input.server);

    if (!server) {
      throw new MutationError(
        MutationErrorCode.ServerNotFound,
        `Server ${input.server} was not found! Try using a different server.`
      );
    }

    try {
      const body: GoogleLoginInput = {
        code: input.code,
      };

      const tStart = performance.now();
      const response = await this.app.client
        .post(`${server.httpBaseUrl}/v1/auth/google/login`, {
          json: body,
        })
        .json<LoginOutput>();
      const tApi = performance.now();
      console.info(
        `[LoginTiming] google.login API: ${Math.round(tApi - tStart)}ms`
      );

      if (response.type === 'verify') {
        return response;
      }

      await this.handleLoginSuccess(response, server);
      console.info(
        `[LoginTiming] google.login total: ${Math.round(performance.now() - tStart)}ms`
      );

      return response;
    } catch (error) {
      const apiError = await parseApiError(error);
      throw new MutationError(MutationErrorCode.ApiError, apiError.message);
    }
  }
}
