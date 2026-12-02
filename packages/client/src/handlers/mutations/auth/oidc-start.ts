import { parseApiError } from '@colanode/client/lib/ky';
import { MutationHandler } from '@colanode/client/lib/types';
import {
  MutationError,
  MutationErrorCode,
  OidcStartMutationInput,
} from '@colanode/client/mutations';
import { AppService } from '@colanode/client/services/app-service';
import { OidcStartInput, OidcStartOutput } from '@colanode/core';

export class OidcStartMutationHandler
  implements MutationHandler<OidcStartMutationInput>
{
  private readonly app: AppService;

  constructor(app: AppService) {
    this.app = app;
  }

  async handleMutation(
    input: OidcStartMutationInput
  ): Promise<OidcStartOutput> {
    const server = this.app.getServer(input.server);

    if (!server) {
      throw new MutationError(
        MutationErrorCode.ServerNotFound,
        `Server ${input.server} was not found! Try using a different server.`
      );
    }

    try {
      const body: OidcStartInput = {
        clientType: input.clientType,
        redirectUri: input.redirectUri,
      };

      const response = await this.app.client
        .post(`${server.httpBaseUrl}/v1/auth/oidc/start`, {
          json: body,
        })
        .json<OidcStartOutput>();

      return response;
    } catch (error) {
      const apiError = await parseApiError(error);
      throw new MutationError(MutationErrorCode.ApiError, apiError.message);
    }
  }
}
