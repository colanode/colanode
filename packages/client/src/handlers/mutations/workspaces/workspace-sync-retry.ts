import { MutationHandler } from '@colanode/client/lib/types';
import {
  MutationError,
  MutationErrorCode,
  WorkspaceSyncRetryMutationInput,
  WorkspaceSyncRetryMutationOutput,
} from '@colanode/client/mutations';
import { AppService } from '@colanode/client/services/app-service';

export class WorkspaceSyncRetryMutationHandler
  implements MutationHandler<WorkspaceSyncRetryMutationInput>
{
  private readonly app: AppService;

  constructor(app: AppService) {
    this.app = app;
  }

  async handleMutation(
    input: WorkspaceSyncRetryMutationInput
  ): Promise<WorkspaceSyncRetryMutationOutput> {
    const workspace = this.app.getWorkspace(input.userId);
    if (!workspace) {
      throw new MutationError(
        MutationErrorCode.WorkspaceNotFound,
        'Workspace not found or has been deleted.'
      );
    }

    await workspace.mutations.retrySync();
    const retriedUploads = await workspace.files.retryPendingUploads(true);

    return {
      success: true,
      retriedUploads,
    };
  }
}
