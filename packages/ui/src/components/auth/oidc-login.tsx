import { useNavigate } from '@tanstack/react-router';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@colanode/ui/components/ui/button';
import { Spinner } from '@colanode/ui/components/ui/spinner';
import { useApp } from '@colanode/ui/contexts/app';
import { useAuth } from '@colanode/ui/contexts/auth';

export const OIDC_SERVER_STORAGE_KEY = 'colanode_oidc_server';

interface OidcLoginProps {
  disabled?: boolean;
}

export const OidcLogin = ({ disabled }: OidcLoginProps) => {
  const app = useApp();
  const auth = useAuth();
  const navigate = useNavigate();
  const [isPending, setIsPending] = useState(false);

  const oidcConfig = auth.server.attributes.account?.oidc;
  if (!oidcConfig || !oidcConfig.enabled) {
    return null;
  }

  const displayName = oidcConfig.displayName || 'SSO';

  const handleClick = async () => {
    if (isPending || disabled) {
      return;
    }

    setIsPending(true);
    try {
      if (app.type === 'web') {
        const redirectUri = `${window.location.origin}/auth/oidc/callback`;
        const startResult = await window.colanode.executeMutation({
          type: 'oidc.start',
          server: auth.server.domain,
          clientType: 'web',
          redirectUri,
        });

        if (!startResult.success) {
          toast.error(startResult.error.message);
          return;
        }

        window.sessionStorage.setItem(
          OIDC_SERVER_STORAGE_KEY,
          auth.server.domain
        );
        window.location.assign(startResult.output.authorizationUrl);
        return;
      }

      if (
        app.type === 'desktop' &&
        window.colanode.startOidcLoopback &&
        window.colanode.waitForOidcCallback
      ) {
        const { sessionId, redirectUri } =
          await window.colanode.startOidcLoopback();

        const startResult = await window.colanode.executeMutation({
          type: 'oidc.start',
          server: auth.server.domain,
          clientType: 'desktop',
          redirectUri,
        });

        if (!startResult.success) {
          toast.error(startResult.error.message);
          return;
        }

        await window.colanode.openExternalUrl(
          startResult.output.authorizationUrl
        );
        const callbackResult =
          await window.colanode.waitForOidcCallback(sessionId);

        if (callbackResult.error || !callbackResult.otc) {
          toast.error(
            callbackResult.errorDescription ||
              callbackResult.error ||
              'SSO sign-in was cancelled or failed.'
          );
          return;
        }

        const exchangeResult = await window.colanode.executeMutation({
          type: 'oidc.exchange',
          server: auth.server.domain,
          otc: callbackResult.otc,
        });

        if (!exchangeResult.success) {
          toast.error(exchangeResult.error.message);
          return;
        }

        const loginOutput = exchangeResult.output;
        if (loginOutput.type === 'success') {
          if (loginOutput.workspaces.length > 0) {
            navigate({
              to: '/workspace/$userId',
              params: { userId: loginOutput.workspaces[0]!.user.id },
            });
          } else {
            navigate({ to: '/create' });
          }
        }
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to sign in with SSO.';
      toast.error(message);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Button
      variant="default"
      className="w-full"
      onClick={handleClick}
      disabled={isPending || disabled}
      type="button"
    >
      {isPending ? (
        <Spinner className="mr-2 size-4" />
      ) : (
        <KeyRound className="mr-2 size-4" />
      )}
      Continue with {displayName}
    </Button>
  );
};
