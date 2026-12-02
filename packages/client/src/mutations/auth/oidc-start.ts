import { OidcClientType, OidcStartOutput } from '@colanode/core';

export type OidcStartMutationInput = {
  type: 'oidc.start';
  server: string;
  clientType: OidcClientType;
  redirectUri?: string;
};

declare module '@colanode/client/mutations' {
  interface MutationMap {
    'oidc.start': {
      input: OidcStartMutationInput;
      output: OidcStartOutput;
    };
  }
}
