import ms from 'ms';
import { Upload } from 'tus-js-client';

import {
  SelectLocalFile,
  SelectUpload,
  UpdateUpload,
} from '@colanode/client/databases';
import {
  JobHandler,
  JobOutput,
  JobConcurrencyConfig,
} from '@colanode/client/jobs';
import { eventBus, mapNode, mapUpload } from '@colanode/client/lib';
import { isNodeSynced } from '@colanode/client/lib/nodes';
import { AccountService } from '@colanode/client/services/accounts/account-service';
import { AppService } from '@colanode/client/services/app-service';
import { WorkspaceService } from '@colanode/client/services/workspaces/workspace-service';
import { LocalFileNode, UploadStatus } from '@colanode/client/types';
import {
  ApiHeader,
  build,
  calculatePercentage,
  FILE_UPLOAD_PART_SIZE,
} from '@colanode/core';

export type FileUploadInput = {
  type: 'file.upload';
  userId: string;
  fileId: string;
};

declare module '@colanode/client/jobs' {
  interface JobMap {
    'file.upload': {
      input: FileUploadInput;
    };
  }
}

const UPLOAD_RETRIES_LIMIT = 10;
const UPLOAD_RETRY_DELAYS_MS = [15_000, 30_000, 60_000];

export class FileUploadJobHandler implements JobHandler<FileUploadInput> {
  private readonly app: AppService;

  constructor(app: AppService) {
    this.app = app;
  }

  public readonly concurrency: JobConcurrencyConfig<FileUploadInput> = {
    limit: 1,
    key: (input: FileUploadInput) => `file.upload.${input.fileId}`,
  };

  public async handleJob(input: FileUploadInput): Promise<JobOutput> {
    const workspace = this.app.getWorkspace(input.userId);
    if (!workspace) {
      return {
        type: 'cancel',
      };
    }

    const account = this.app.getAccount(workspace.accountId);
    if (!account) {
      return {
        type: 'cancel',
      };
    }

    const upload = await this.fetchUpload(workspace, input.fileId);
    if (!upload) {
      return {
        type: 'cancel',
      };
    }

    const file = await this.fetchNode(workspace, upload.file_id);
    if (!file) {
      await this.deleteUpload(workspace, upload.file_id);

      return {
        type: 'cancel',
      };
    }

    const localFile = await this.fetchLocalFile(workspace, file.id);
    if (!localFile) {
      await this.deleteUpload(workspace, upload.file_id);

      return {
        type: 'cancel',
      };
    }

    if (!account.server.isAvailable) {
      return {
        type: 'retry',
        delay: ms('2 seconds'),
      };
    }

    if (!isNodeSynced(file)) {
      return {
        type: 'retry',
        delay: ms('2 seconds'),
      };
    }

    return this.performUpload(account, workspace, upload, file, localFile);
  }

  private async performUpload(
    account: AccountService,
    workspace: WorkspaceService,
    upload: SelectUpload,
    file: LocalFileNode,
    localFile: SelectLocalFile
  ): Promise<JobOutput> {
    try {
      workspace.files.markUploadProgress(upload.file_id);

      await this.updateUpload(workspace, upload.file_id, {
        status: UploadStatus.Uploading,
        started_at: new Date().toISOString(),
        error_code: null,
        error_message: null,
      });

      const updateUpload = async (values: UpdateUpload) => {
        await this.updateUpload(workspace, upload.file_id, {
          ...values,
        });
      };

      const fileStream = await this.app.fs.readStream(localFile.path);
      await new Promise<void>((resolve, reject) => {
        const tusUpload = new Upload(fileStream, {
          endpoint: `${account.server.httpBaseUrl}/v1/workspaces/${workspace.workspaceId}/files/${file.id}/tus`,
          chunkSize: FILE_UPLOAD_PART_SIZE,
          retryDelays: [0, ms('3 seconds'), ms('5 seconds'), ms('10 seconds')],
          metadata: {
            filename: file.name,
            contentType: file.mimeType,
          },
          headers: {
            Authorization: `Bearer ${account.token}`,
            [ApiHeader.ClientType]: this.app.meta.type,
            [ApiHeader.ClientPlatform]: this.app.meta.platform,
            [ApiHeader.ClientVersion]: build.version,
          },
          onError: function (error) {
            reject(error);
          },
          onProgress: function (bytesUploaded, bytesTotal) {
            workspace.files.markUploadProgress(upload.file_id);
            const percentage = calculatePercentage(bytesUploaded, bytesTotal);
            updateUpload({
              progress: percentage,
            });
          },
          onSuccess: function () {
            resolve();
          },
        });

        tusUpload.findPreviousUploads().then((previousUploads) => {
          const previousUpload = previousUploads[0];
          if (previousUpload) {
            tusUpload.resumeFromPreviousUpload(previousUpload);
          } else {
            tusUpload.start();
          }
        });
      });

      workspace.files.clearUploadProgress(upload.file_id);

      await this.updateUpload(workspace, upload.file_id, {
        status: UploadStatus.Completed,
        progress: 100,
        completed_at: new Date().toISOString(),
        error_code: null,
        error_message: null,
      });

      return {
        type: 'success',
      };
    } catch (error) {
      const tusResponse = (
        error as {
          originalResponse?: {
            getStatus?: () => number;
            getBody?: () => string;
          };
        }
      )?.originalResponse;
      const status = tusResponse?.getStatus?.();
      const body = tusResponse?.getBody?.() ?? '';

      if (status === 400 && body.includes('file_already_uploaded')) {
        workspace.files.clearUploadProgress(upload.file_id);
        await this.updateUpload(workspace, upload.file_id, {
          status: UploadStatus.Completed,
          progress: 100,
          completed_at: new Date().toISOString(),
          error_code: null,
          error_message: null,
        });

        return {
          type: 'success',
        };
      }

      const errorMessage =
        error instanceof Error && error.message
          ? error.message
          : status
            ? `HTTP ${status}`
            : 'Failed to upload file';

      if (status === 403 || status === 404 || status === 413) {
        workspace.files.clearUploadProgress(upload.file_id);
        await this.updateUpload(workspace, upload.file_id, {
          status: UploadStatus.Failed,
          completed_at: new Date().toISOString(),
          progress: 0,
          error_code: 'file_upload_rejected',
          error_message: `HTTP ${status}: ${errorMessage}`,
        });

        return {
          type: 'cancel',
        };
      }

      const newRetries = upload.retries + 1;

      if (newRetries >= UPLOAD_RETRIES_LIMIT) {
        await this.updateUpload(workspace, upload.file_id, {
          status: UploadStatus.Failed,
          completed_at: new Date().toISOString(),
          progress: 0,
          error_code: 'file_upload_failed',
          error_message: errorMessage,
        });

        return {
          type: 'cancel',
        };
      }

      await this.updateUpload(workspace, upload.file_id, {
        status: UploadStatus.Pending,
        retries: newRetries,
        started_at: new Date().toISOString(),
        error_code: 'file_upload_retrying',
        error_message: errorMessage,
      });

      const delay =
        UPLOAD_RETRY_DELAYS_MS[
          Math.min(newRetries - 1, UPLOAD_RETRY_DELAYS_MS.length - 1)
        ] ?? 60_000;

      return {
        type: 'retry',
        delay,
      };
    }
  }

  private async fetchUpload(
    workspace: WorkspaceService,
    fileId: string
  ): Promise<SelectUpload | undefined> {
    return workspace.database
      .selectFrom('uploads')
      .selectAll()
      .where('file_id', '=', fileId)
      .executeTakeFirst();
  }

  private async fetchNode(
    workspace: WorkspaceService,
    fileId: string
  ): Promise<LocalFileNode | undefined> {
    const node = await workspace.database
      .selectFrom('nodes')
      .selectAll()
      .where('id', '=', fileId)
      .executeTakeFirst();

    if (!node) {
      return undefined;
    }

    return mapNode(node) as LocalFileNode;
  }

  private async fetchLocalFile(
    workspace: WorkspaceService,
    fileId: string
  ): Promise<SelectLocalFile | undefined> {
    return workspace.database
      .selectFrom('local_files')
      .selectAll()
      .where('id', '=', fileId)
      .executeTakeFirst();
  }

  private async updateUpload(
    workspace: WorkspaceService,
    fileId: string,
    values: UpdateUpload
  ): Promise<void> {
    const updatedUpload = await workspace.database
      .updateTable('uploads')
      .returningAll()
      .set(values)
      .where('file_id', '=', fileId)
      .executeTakeFirst();

    if (!updatedUpload) {
      return;
    }

    eventBus.publish({
      type: 'upload.updated',
      workspace: {
        workspaceId: workspace.workspaceId,
        userId: workspace.userId,
        accountId: workspace.accountId,
      },
      upload: mapUpload(updatedUpload),
    });
  }

  private async deleteUpload(
    workspace: WorkspaceService,
    fileId: string
  ): Promise<void> {
    const deletedUpload = await workspace.database
      .deleteFrom('uploads')
      .where('file_id', '=', fileId)
      .returningAll()
      .executeTakeFirst();

    if (deletedUpload) {
      eventBus.publish({
        type: 'upload.deleted',
        workspace: {
          workspaceId: workspace.workspaceId,
          userId: workspace.userId,
          accountId: workspace.accountId,
        },
        upload: mapUpload(deletedUpload),
      });
    }
  }
}
