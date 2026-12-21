export type LocalFileRetryMutationInput = {
  type: 'local.file.retry';
  userId: string;
  fileId: string;
};

export type LocalFileRetryMutationOutput = {
  success: boolean;
};

declare module '@colanode/client/mutations' {
  interface MutationMap {
    'local.file.retry': {
      input: LocalFileRetryMutationInput;
      output: LocalFileRetryMutationOutput;
    };
  }
}
