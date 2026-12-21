export type WorkspaceSyncRetryMutationInput = {
  type: 'workspace.sync.retry';
  userId: string;
};

export type WorkspaceSyncRetryMutationOutput = {
  success: boolean;
  retriedUploads: number;
};

declare module '@colanode/client/mutations' {
  interface MutationMap {
    'workspace.sync.retry': {
      input: WorkspaceSyncRetryMutationInput;
      output: WorkspaceSyncRetryMutationOutput;
    };
  }
}
