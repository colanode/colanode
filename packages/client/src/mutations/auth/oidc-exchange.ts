import { LoginOutput } from '@colanode/core';

export type OidcExchangeMutationInput = {
  type: 'oidc.exchange';
  server: string;
  otc: string;
};

declare module '@colanode/client/mutations' {
  interface MutationMap {
    'oidc.exchange': {
      input: OidcExchangeMutationInput;
      output: LoginOutput;
    };
  }
}
