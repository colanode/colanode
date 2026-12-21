import { WorkspaceQueryHandlerBase } from '@colanode/client/handlers/queries/workspace-query-handler-base';
import { ChangeCheckResult, QueryHandler } from '@colanode/client/lib/types';
import { WorkspaceSyncStatusGetQueryInput } from '@colanode/client/queries';
import { UploadStatus } from '@colanode/client/types/files';
import { Event } from '@colanode/client/types/events';
import { WorkspaceSyncStatus } from '@colanode/client/types/workspaces';

export class WorkspaceSyncStatusGetQueryHandler
  extends WorkspaceQueryHandlerBase
  implements QueryHandler<WorkspaceSyncStatusGetQueryInput>
{
  public async handleQuery(
    input: WorkspaceSyncStatusGetQueryInput
  ): Promise<WorkspaceSyncStatus | null> {
    const workspace = this.app.getWorkspace(input.userId);
    if (!workspace) {
      return null;
    }

    const mutations = await workspace.database
      .selectFrom('mutations')
      .select(['created_at', 'retries'])
      .orderBy('created_at', 'asc')
      .execute();

    const pendingMutationsCount = mutations.length;
    const failedMutationsCount = mutations.filter((m) => m.retries > 0).length;
    const oldestMutationAt = mutations[0]?.created_at ?? null;

    const uploads = await workspace.database
      .selectFrom('uploads')
      .select([
        'file_id',
        'status',
        'progress',
        'created_at',
        'started_at',
        'error_message',
      ])
      .where('status', '!=', UploadStatus.Completed)
      .orderBy('created_at', 'asc')
      .execute();

    let pendingUploadsCount = 0;
    let uploadingUploadsCount = 0;
    let failedUploadsCount = 0;
    let uploadProgressSum = 0;
    let uploadProgressCount = 0;
    let oldestPendingUploadAt: string | null = null;
    let uploadError: string | null = null;
    const activeUploadIds: string[] = [];

    for (const upload of uploads) {
      if (upload.status === UploadStatus.Pending) {
        pendingUploadsCount += 1;
        activeUploadIds.push(upload.file_id);
        if (!oldestPendingUploadAt) {
          oldestPendingUploadAt = upload.started_at ?? upload.created_at;
        }
      } else if (upload.status === UploadStatus.Uploading) {
        uploadingUploadsCount += 1;
        activeUploadIds.push(upload.file_id);
        uploadProgressSum += upload.progress;
        uploadProgressCount += 1;
        if (!oldestPendingUploadAt) {
          oldestPendingUploadAt = upload.started_at ?? upload.created_at;
        }
      } else if (upload.status === UploadStatus.Failed) {
        failedUploadsCount += 1;
      }

      if (upload.error_message && !uploadError) {
        uploadError = upload.error_message;
      }
    }

    const activeUploadProgress =
      uploadProgressCount > 0
        ? Math.round(uploadProgressSum / uploadProgressCount)
        : null;

    const lastUploadProgressAt =
      workspace.files.getLastUploadProgressAt(activeUploadIds);

    return {
      pendingMutationsCount,
      failedMutationsCount,
      oldestMutationAt,
      pendingUploadsCount,
      uploadingUploadsCount,
      failedUploadsCount,
      activeUploadProgress,
      oldestPendingUploadAt,
      lastUploadProgressAt,
      lastSyncError: workspace.mutations.lastError ?? uploadError,
      isSyncingMutations: workspace.mutations.isSyncing,
      isServerAvailable: workspace.account.server.isAvailable,
      lastSyncedAt: workspace.mutations.lastSyncedAt,
    };
  }

  public async checkForChanges(
    event: Event,
    input: WorkspaceSyncStatusGetQueryInput,
    _: WorkspaceSyncStatus | null
  ): Promise<ChangeCheckResult<WorkspaceSyncStatusGetQueryInput>> {
    if (
      event.type === 'workspace.deleted' &&
      event.workspace.userId === input.userId
    ) {
      return {
        hasChanges: true,
        result: null,
      };
    }

    if (
      (event.type === 'workspace.sync.status.updated' ||
        event.type === 'upload.created' ||
        event.type === 'upload.updated' ||
        event.type === 'upload.deleted') &&
      event.workspace.userId === input.userId
    ) {
      const result = await this.handleQuery(input);
      return {
        hasChanges: true,
        result,
      };
    }

    if (
      event.type === 'account.connection.opened' ||
      event.type === 'account.connection.closed'
    ) {
      const workspace = this.app.getWorkspace(input.userId);
      if (workspace && workspace.accountId === event.accountId) {
        const result = await this.handleQuery(input);
        return {
          hasChanges: true,
          result,
        };
      }
    }

    if (event.type === 'server.availability.changed') {
      const workspace = this.app.getWorkspace(input.userId);
      if (workspace && workspace.account.server.domain === event.domain) {
        const result = await this.handleQuery(input);
        return {
          hasChanges: true,
          result,
        };
      }
    }

    return {
      hasChanges: false,
    };
  }
}
