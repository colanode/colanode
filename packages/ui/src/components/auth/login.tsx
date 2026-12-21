import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';

import { LoginOutput } from '@colanode/core';
import { collections } from '@colanode/ui/collections';
import { LoginForm } from '@colanode/ui/components/auth/email-login-form';
import { EmailVerifyForm } from '@colanode/ui/components/auth/email-verify-form';
import { GoogleLogin } from '@colanode/ui/components/auth/google-login';
import { OidcLogin } from '@colanode/ui/components/auth/oidc-login';
import { Button } from '@colanode/ui/components/ui/button';
import { useAuth } from '@colanode/ui/contexts/auth';
import { useMutation } from '@colanode/ui/hooks/use-mutation';

type LoginState =
  | {
      type: 'login';
    }
  | {
      type: 'verify';
      id: string;
      expiresAt: string;
    };

export const Login = () => {
  const navigate = useNavigate();
  const auth = useAuth();

  const [state, setState] = useState<LoginState>({ type: 'login' });

  const { mutate: mutateEmailLogin, isPending: isEmailLoginPending } =
    useMutation();
  const { mutate: mutateEmailVerify, isPending: isEmailVerifyPending } =
    useMutation();
  const { mutate: mutateGoogleLogin, isPending: isGoogleLoginPending } =
    useMutation();

  const navigateToLoginWorkspace = async (
    workspaces: Array<{ id: string; user: { id: string } }>
  ) => {
    if (workspaces.length === 0) {
      navigate({ to: '/create' });
      return;
    }

    const firstWorkspace = workspaces[0]!;
    const userId = firstWorkspace.user.id;
    const tNavStart = performance.now();

    for (let attempt = 0; attempt < 40; attempt++) {
      if (collections.workspaces.has(userId)) {
        console.info(
          `[LoginTiming] navigateToLoginWorkspace (SPA): ${Math.round(performance.now() - tNavStart)}ms (attempt ${attempt})`
        );
        navigate({
          to: '/workspace/$userId',
          params: { userId },
        });
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    console.info(
      `[LoginTiming] navigateToLoginWorkspace (reload fallback): ${Math.round(performance.now() - tNavStart)}ms`
    );
    window.location.assign(`/${firstWorkspace.id}`);
  };

  const handleLoginSubmit = async (values: {
    email: string;
    password: string;
  }) => {
    if (isEmailLoginPending) return;
    if (isEmailVerifyPending || isGoogleLoginPending) return;
    if (state.type !== 'login') return;

    mutateEmailLogin({
      input: {
        type: 'email.login',
        email: values.email,
        password: values.password,
        server: auth.server.domain,
      },
      async onSuccess(output) {
        if (output.type === 'success') {
          await navigateToLoginWorkspace(output.workspaces);
        } else if (output.type === 'verify') {
          setState({
            type: 'verify',
            id: output.id,
            expiresAt: output.expiresAt,
          });
        }
      },
      onError(error) {
        toast.error(error.message);
      },
    });
  };

  const handleVerifySubmit = async (values: { otp: string }) => {
    if (isEmailVerifyPending) return;
    if (isEmailLoginPending || isGoogleLoginPending) return;
    if (state.type !== 'verify') return;

    mutateEmailVerify({
      input: {
        type: 'email.verify',
        otp: values.otp,
        server: auth.server.domain,
        id: state.id,
      },
      async onSuccess(output: LoginOutput) {
        if (output.type === 'success') {
          await navigateToLoginWorkspace(output.workspaces);
        } else if (output.type === 'verify') {
          setState({
            type: 'verify',
            id: output.id,
            expiresAt: output.expiresAt,
          });
        }
      },
      onError(error) {
        toast.error(error.message);
      },
    });
  };

  const handleGoogleLogin = async (code: string) => {
    if (isGoogleLoginPending) return;
    if (isEmailLoginPending || isEmailVerifyPending) return;
    if (state.type !== 'login') return;

    const tClick = performance.now();
    console.info('[LoginTiming] handleGoogleLogin start');

    mutateGoogleLogin({
      input: { type: 'google.login', code, server: auth.server.domain },
      async onSuccess(output) {
        console.info(
          `[LoginTiming] google.login mutation resolved: ${Math.round(performance.now() - tClick)}ms`
        );
        if (output.type === 'success') {
          await navigateToLoginWorkspace(output.workspaces);
        } else if (output.type === 'verify') {
          setState({
            type: 'verify',
            id: output.id,
            expiresAt: output.expiresAt,
          });
        }
      },
      onError(error) {
        console.info(
          `[LoginTiming] google.login mutation error after ${Math.round(performance.now() - tClick)}ms:`,
          error.message
        );
        toast.error(error.message);
      },
    });
  };

  const passwordLoginEnabled =
    auth.server.attributes.account?.passwordLoginEnabled !== false;

  return (
    <div className="flex flex-col gap-6 w-full">
      <div className="flex flex-col gap-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          {state.type === 'login'
            ? 'Login to your account'
            : 'Verify your email'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {state.type === 'login'
            ? passwordLoginEnabled
              ? 'Enter your email and password to login to your account'
              : 'Sign in with your organization account'
            : 'Enter the code sent to your email'}
        </p>
      </div>
      <div className="flex flex-col gap-6">
        {state.type === 'login' && (
          <>
            {passwordLoginEnabled && (
              <LoginForm
                onSubmit={handleLoginSubmit}
                isPending={isEmailLoginPending}
              />
            )}
            <OidcLogin
              disabled={
                isEmailLoginPending ||
                isEmailVerifyPending ||
                isGoogleLoginPending
              }
            />
            <GoogleLogin
              context="login"
              onLogin={handleGoogleLogin}
              isPending={isGoogleLoginPending}
            />
            {passwordLoginEnabled && (
              <Button
                variant="link"
                className="w-full text-muted-foreground"
                onClick={() => {
                  navigate({ to: '/auth/register' });
                }}
                type="button"
              >
                No account yet? Register
              </Button>
            )}
          </>
        )}
        {state.type === 'verify' && (
          <>
            <EmailVerifyForm
              onSubmit={handleVerifySubmit}
              isPending={isEmailVerifyPending}
              expiresAt={state.expiresAt}
            />
            <Button
              variant="link"
              className="w-full text-muted-foreground"
              onClick={() => {
                setState({ type: 'login' });
              }}
              type="button"
            >
              Back to login
            </Button>
          </>
        )}
      </div>
    </div>
  );
};
