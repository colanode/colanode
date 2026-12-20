import { WorkspaceSyncStatus } from '@colanode/client/types/workspaces';

export type WorkspaceSyncStatusGetQueryInput = {
  type: 'workspace.sync.status.get';
  userId: string;
};

declare module '@colanode/client/queries' {
  interface QueryMap {
    'workspace.sync.status.get': {
      input: WorkspaceSyncStatusGetQueryInput;
      output: WorkspaceSyncStatus | null;
    };
  }
}
