import { HTTPError } from 'ky';

import { eventBus } from '@colanode/client/lib/event-bus';
import { parseApiError } from '@colanode/client/lib/ky';
import { mapMutation } from '@colanode/client/lib/mappers';
import { WorkspaceService } from '@colanode/client/services/workspaces/workspace-service';
import {
  createDebugger,
  Mutation,
  MutationStatus,
  SyncMutationsInput,
  SyncMutationsOutput,
} from '@colanode/core';

const READ_SIZE = 500;
const BATCH_SIZE = 50;
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000];

const debug = createDebugger('desktop:service:mutation');

export type MutationSyncResult = {
  shouldRetry: boolean;
  retryDelay?: number;
};

type SendMutationsResult = {
  hasMore: boolean;
  networkError?: string;
  hadRejected?: boolean;
};

export class MutationService {
  private readonly workspace: WorkspaceService;
  private syncing = false;
  private syncError: string | null = null;
  private syncedAt: string | null = null;
  private consecutiveErrors = 0;

  constructor(workspaceService: WorkspaceService) {
    this.workspace = workspaceService;
  }

  public get isSyncing(): boolean {
    return this.syncing;
  }

  public get lastError(): string | null {
    return this.syncError;
  }

  public get lastSyncedAt(): string | null {
    return this.syncedAt;
  }

  private publishStatusUpdated(): void {
    eventBus.publish({
      type: 'workspace.sync.status.updated',
      workspace: {
        workspaceId: this.workspace.workspaceId,
        userId: this.workspace.userId,
        accountId: this.workspace.accountId,
      },
    });
  }

  private getNextRetryDelay(): number {
    const index = Math.min(
      Math.max(this.consecutiveErrors - 1, 0),
      RETRY_DELAYS_MS.length - 1
    );
    return RETRY_DELAYS_MS[index] ?? 60_000;
  }

  private async extractErrorMessage(error: unknown): Promise<string> {
    if (error instanceof HTTPError) {
      const parsed = await parseApiError(error);
      if (parsed.message && parsed.message !== 'An unknown error occurred') {
        return `HTTP ${error.response.status}: ${parsed.message}`;
      }
      return `HTTP ${error.response.status}`;
    }

    if (error instanceof Error && error.message) {
      return error.message;
    }

    return 'Network error while syncing changes';
  }

  public async scheduleSync(delay = 500): Promise<void> {
    this.publishStatusUpdated();

    await this.workspace.account.app.jobs.addJob(
      {
        type: 'mutations.sync',
        userId: this.workspace.userId,
      },
      {
        deduplication: {
          key: `mutations.sync.${this.workspace.userId}`,
          replace: true,
        },
        delay,
      }
    );
  }

  public async retrySync(): Promise<void> {
    this.syncError = null;
    this.consecutiveErrors = 0;
    await this.scheduleSync(0);
  }

  public async sync(): Promise<MutationSyncResult> {
    this.syncing = true;
    this.publishStatusUpdated();

    try {
      let hasMore = true;
      let hadRejected = false;
      let syncedAny = false;

      while (hasMore) {
        const result = await this.sendMutations();

        if (result.networkError) {
          this.syncError = result.networkError;
          this.consecutiveErrors += 1;
          return {
            shouldRetry: true,
            retryDelay: this.getNextRetryDelay(),
          };
        }

        if (result.hadRejected) {
          hadRejected = true;
        }

        if (result.hasMore) {
          syncedAny = true;
        }

        hasMore = result.hasMore;
      }

      await this.revertInvalidMutations();

      const remaining = await this.workspace.database
        .selectFrom('mutations')
        .select('id')
        .limit(1)
        .executeTakeFirst();

      if (remaining) {
        this.consecutiveErrors += 1;
        this.syncError = hadRejected
          ? 'Some changes were rejected by the server and will be retried'
          : this.syncError;
        return {
          shouldRetry: true,
          retryDelay: this.getNextRetryDelay(),
        };
      }

      this.syncError = null;
      this.consecutiveErrors = 0;
      if (syncedAny || !this.syncedAt) {
        this.syncedAt = new Date().toISOString();
      }

      return {
        shouldRetry: false,
      };
    } catch (error) {
      debug(`Error syncing mutations: ${error}`);
      this.syncError = await this.extractErrorMessage(error);
      this.consecutiveErrors += 1;
      return {
        shouldRetry: true,
        retryDelay: this.getNextRetryDelay(),
      };
    } finally {
      this.syncing = false;
      this.publishStatusUpdated();
    }
  }

  private async sendMutations(): Promise<SendMutationsResult> {
    if (!this.workspace.account.server.isAvailable) {
      return {
        hasMore: false,
        networkError: 'Server is currently unavailable',
      };
    }

    const pendingMutations = await this.workspace.database
      .selectFrom('mutations')
      .selectAll()
      .orderBy('id', 'asc')
      .limit(READ_SIZE)
      .execute();

    if (pendingMutations.length === 0) {
      return { hasMore: false };
    }

    const allMutations: Mutation[] = pendingMutations.map(mapMutation);
    const { validMutations, deletedMutationIds } =
      this.consolidateMutations(allMutations);

    if (deletedMutationIds.size > 0) {
      await this.deleteMutations(
        Array.from(deletedMutationIds),
        'consolidated'
      );
    }

    if (validMutations.length === 0) {
      return { hasMore: pendingMutations.length >= READ_SIZE };
    }

    debug(
      `Sending ${pendingMutations.length} local pending mutations for user ${this.workspace.userId}`
    );

    const totalBatches = Math.ceil(validMutations.length / BATCH_SIZE);
    let currentBatch = 1;
    let hadRejected = false;
    let syncedCount = 0;

    try {
      while (validMutations.length > 0) {
        const batch = validMutations.splice(0, BATCH_SIZE);

        debug(
          `Sending batch ${currentBatch++} of ${totalBatches} mutations for user ${this.workspace.userId}`
        );

        const body: SyncMutationsInput = {
          mutations: batch,
        };

        const response = await this.workspace.account.client
          .post(`v1/workspaces/${this.workspace.workspaceId}/mutations`, {
            json: body,
          })
          .json<SyncMutationsOutput>();

        const syncedMutationIds: string[] = [];
        const unsyncedMutationIds: string[] = [];

        for (const result of response.results) {
          if (
            result.status === MutationStatus.OK ||
            result.status === MutationStatus.CREATED
          ) {
            syncedMutationIds.push(result.id);
          } else {
            unsyncedMutationIds.push(result.id);
          }
        }

        if (syncedMutationIds.length > 0) {
          syncedCount += syncedMutationIds.length;
          await this.deleteMutations(syncedMutationIds, 'synced');
          this.syncedAt = new Date().toISOString();
          this.publishStatusUpdated();
        }

        if (unsyncedMutationIds.length > 0) {
          hadRejected = true;
          await this.markMutationsAsFailed(unsyncedMutationIds);
        }
      }
    } catch (error) {
      debug(
        `Failed to send local pending mutations for user ${this.workspace.userId}: ${error}`
      );

      return {
        hasMore: false,
        networkError: await this.extractErrorMessage(error),
      };
    }

    return {
      hasMore: syncedCount > 0 && pendingMutations.length >= READ_SIZE,
      hadRejected,
    };
  }

  private async revertInvalidMutations(): Promise<void> {
    const invalidMutations = await this.workspace.database
      .selectFrom('mutations')
      .selectAll()
      .where('retries', '>=', 10)
      .execute();

    if (invalidMutations.length === 0) {
      return;
    }

    debug(
      `Reverting ${invalidMutations.length} invalid mutations for user ${this.workspace.userId}`
    );

    for (const mutationRow of invalidMutations) {
      const mutation = mapMutation(mutationRow);

      if (mutation.type === 'node.create') {
        await this.workspace.nodes.revertNodeCreate(mutation.data);
      } else if (mutation.type === 'node.update') {
        await this.workspace.nodes.revertNodeUpdate(mutation.data);
      } else if (mutation.type === 'node.delete') {
        await this.workspace.nodes.revertNodeDelete(mutation.data);
      } else if (mutation.type === 'node.reaction.create') {
        await this.workspace.nodeReactions.revertNodeReactionCreate(
          mutation.data
        );
      } else if (mutation.type === 'node.reaction.delete') {
        await this.workspace.nodeReactions.revertNodeReactionDelete(
          mutation.data
        );
      } else if (mutation.type === 'document.update') {
        await this.workspace.documents.revertDocumentUpdate(mutation.data);
      }
    }

    const mutationIds = invalidMutations.map((m) => m.id);
    await this.deleteMutations(mutationIds, 'invalid');
  }

  private async deleteMutations(
    mutationIds: string[],
    reason: string
  ): Promise<void> {
    debug(
      `Deleting ${mutationIds.length} local mutations for user ${this.workspace.userId}. Reason: ${reason}`
    );

    await this.workspace.database
      .deleteFrom('mutations')
      .where('id', 'in', mutationIds)
      .execute();
  }

  private async markMutationsAsFailed(mutationIds: string[]): Promise<void> {
    debug(
      `Marking ${mutationIds.length} local pending mutations as failed for user ${this.workspace.userId}`
    );

    await this.workspace.database
      .updateTable('mutations')
      .set((eb) => ({ retries: eb('retries', '+', 1) }))
      .where('id', 'in', mutationIds)
      .execute();
  }

  private consolidateMutations(mutations: Mutation[]) {
    const validMutations: Mutation[] = [];
    const deletedMutationIds: Set<string> = new Set();

    for (let i = mutations.length - 1; i >= 0; i--) {
      const mutation = mutations[i];
      if (!mutation) {
        continue;
      }

      if (deletedMutationIds.has(mutation.id)) {
        continue;
      }

      if (mutation.type === 'node.delete') {
        for (let j = i - 1; j >= 0; j--) {
          const previousMutation = mutations[j];
          if (!previousMutation) {
            continue;
          }

          if (
            previousMutation.type === 'node.create' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(mutation.id);
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.update' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(mutation.id);
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.delete' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          } else if (previousMutation.type === 'document.update') {
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.interaction.seen' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.interaction.opened' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.reaction.create' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.reaction.delete' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          }
        }
      } else if (mutation.type === 'node.reaction.delete') {
        for (let j = i - 1; j >= 0; j--) {
          const previousMutation = mutations[j];
          if (!previousMutation) {
            continue;
          }

          if (
            previousMutation.type === 'node.reaction.create' &&
            previousMutation.data.nodeId === mutation.data.nodeId &&
            previousMutation.data.reaction === mutation.data.reaction
          ) {
            deletedMutationIds.add(mutation.id);
            deletedMutationIds.add(previousMutation.id);
          } else if (
            previousMutation.type === 'node.reaction.delete' &&
            previousMutation.data.nodeId === mutation.data.nodeId &&
            previousMutation.data.reaction === mutation.data.reaction
          ) {
            deletedMutationIds.add(previousMutation.id);
          }
        }
      } else if (mutation.type === 'node.interaction.seen') {
        for (let j = i - 1; j >= 0; j--) {
          const previousMutation = mutations[j];
          if (!previousMutation) {
            continue;
          }

          if (
            previousMutation.type === 'node.interaction.seen' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          }
        }
      } else if (mutation.type === 'node.interaction.opened') {
        for (let j = i - 1; j >= 0; j--) {
          const previousMutation = mutations[j];
          if (!previousMutation) {
            continue;
          }

          if (
            previousMutation.type === 'node.interaction.opened' &&
            previousMutation.data.nodeId === mutation.data.nodeId
          ) {
            deletedMutationIds.add(previousMutation.id);
          }
        }
      }

      if (!deletedMutationIds.has(mutation.id)) {
        validMutations.push(mutation);
      }
    }

    return {
      validMutations: validMutations.reverse(),
      deletedMutationIds,
    };
  }
}
