import { MutationHandler } from '@colanode/client/lib/types';
import {
  LocalFileRetryMutationInput,
  LocalFileRetryMutationOutput,
  MutationError,
  MutationErrorCode,
} from '@colanode/client/mutations';
import { AppService } from '@colanode/client/services/app-service';

export class LocalFileRetryMutationHandler
  implements MutationHandler<LocalFileRetryMutationInput>
{
  private readonly app: AppService;

  constructor(app: AppService) {
    this.app = app;
  }

  async handleMutation(
    input: LocalFileRetryMutationInput
  ): Promise<LocalFileRetryMutationOutput> {
    const workspace = this.app.getWorkspace(input.userId);
    if (!workspace) {
      throw new MutationError(
        MutationErrorCode.WorkspaceNotFound,
        'Workspace not found or has been deleted.'
      );
    }

    const localFile = await workspace.files.retryLocalFile(input.fileId);

    return {
      success: !!localFile,
    };
  }
}
