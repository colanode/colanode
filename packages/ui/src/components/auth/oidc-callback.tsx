import { useLiveQuery } from '@tanstack/react-db';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { collections } from '@colanode/ui/collections';
import { OIDC_SERVER_STORAGE_KEY } from '@colanode/ui/components/auth/oidc-login';
import { Button } from '@colanode/ui/components/ui/button';
import { ColanodeLogo } from '@colanode/ui/components/ui/logo';
import { Spinner } from '@colanode/ui/components/ui/spinner';

export const OidcCallback = () => {
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const startedRef = useRef(false);

  const serversQuery = useLiveQuery(
    (q) => q.from({ servers: collections.servers }),
    []
  );
  const servers = serversQuery.data;

  useEffect(() => {
    if (startedRef.current) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const error = params.get('error');
    const errorDescription = params.get('error_description');
    const otc = params.get('otc');

    if (error) {
      startedRef.current = true;
      window.sessionStorage.removeItem(OIDC_SERVER_STORAGE_KEY);
      const message = errorDescription || error;
      setErrorMessage(message);
      toast.error(message);
      return;
    }

    if (!otc) {
      startedRef.current = true;
      setErrorMessage('Missing login confirmation code.');
      return;
    }

    const storedServer = window.sessionStorage.getItem(OIDC_SERVER_STORAGE_KEY);
    const fallbackServer =
      servers.find((s) => s.attributes.account?.oidc?.enabled)?.domain ??
      (servers.length === 1 ? servers[0]?.domain : undefined);
    const targetServer = storedServer || fallbackServer;

    if (!targetServer) {
      if (servers.length === 0) {
        return;
      }
      startedRef.current = true;
      setErrorMessage('Could not determine the server for this SSO login.');
      return;
    }

    startedRef.current = true;
    window.sessionStorage.removeItem(OIDC_SERVER_STORAGE_KEY);

    (async () => {
      try {
        const result = await window.colanode.executeMutation({
          type: 'oidc.exchange',
          server: targetServer,
          otc,
        });

        if (!result.success) {
          setErrorMessage(result.error.message);
          toast.error(result.error.message);
          return;
        }

        const output = result.output;
        if (output.type === 'success') {
          if (output.workspaces.length > 0) {
            navigate({
              to: '/workspace/$userId',
              params: { userId: output.workspaces[0]!.user.id },
            });
          } else {
            navigate({ to: '/create' });
          }
        } else {
          setErrorMessage(
            'Your account requires verification before signing in.'
          );
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to complete SSO sign-in.';
        setErrorMessage(message);
        toast.error(message);
      }
    })();
  }, [navigate, servers]);

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background px-6">
      <div className="flex w-96 max-w-md flex-col items-center gap-6 text-center">
        <ColanodeLogo className="size-12" />
        {errorMessage ? (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="text-xl font-semibold tracking-tight">
                SSO sign-in failed
              </h1>
              <p className="text-sm text-muted-foreground">{errorMessage}</p>
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => navigate({ to: '/auth/login' })}
              type="button"
            >
              Back to login
            </Button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <Spinner className="size-6" />
            <p className="text-sm text-muted-foreground">
              Completing single sign-on...
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
