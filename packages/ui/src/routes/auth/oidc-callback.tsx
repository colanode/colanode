import { createRoute } from '@tanstack/react-router';

import { OidcCallback } from '@colanode/ui/components/auth/oidc-callback';
import { rootRoute } from '@colanode/ui/routes/root';

export const oidcCallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/auth/oidc/callback',
  component: OidcCallback,
});
