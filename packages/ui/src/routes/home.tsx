import { createRoute, redirect } from '@tanstack/react-router';

import { collections } from '@colanode/ui/collections';
import { rootRoute } from '@colanode/ui/routes/root';
import { getDefaultWorkspaceUserId } from '@colanode/ui/routes/utils';

export const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => null,
  beforeLoad: () => {
    const defaultWorkspaceUserId = getDefaultWorkspaceUserId();
    if (defaultWorkspaceUserId) {
      throw redirect({
        to: '/workspace/$userId',
        params: { userId: defaultWorkspaceUserId },
        replace: true,
      });
    }

    if (collections.accounts.size > 0) {
      throw redirect({ to: '/create', replace: true });
    }

    throw redirect({ to: '/auth/login', replace: true });
  },
});
