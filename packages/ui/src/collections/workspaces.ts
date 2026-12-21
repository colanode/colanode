import { BasicIndex, createCollection } from '@tanstack/react-db';

import { Workspace } from '@colanode/client/types';

export const createWorkspacesCollection = () => {
  return createCollection<Workspace, string>({
    getKey(item) {
      return item.userId;
    },
    defaultIndexType: BasicIndex,
    autoIndex: 'eager',
    sync: {
      sync({ begin, write, commit, markReady }) {
        const knownKeys = new Set<string>();

        window.colanode
          .executeQuery({
            type: 'workspace.list',
          })
          .then((workspaces) => {
            begin();

            for (const workspace of workspaces) {
              write({
                type: knownKeys.has(workspace.userId) ? 'update' : 'insert',
                value: workspace,
              });
              knownKeys.add(workspace.userId);
            }

            commit();
            markReady();
          });

        const subscriptionId = window.eventBus.subscribe((event) => {
          if (event.type === 'workspace.created') {
            begin();
            write({
              type: knownKeys.has(event.workspace.userId) ? 'update' : 'insert',
              value: event.workspace,
            });
            knownKeys.add(event.workspace.userId);
            commit();
          } else if (event.type === 'workspace.updated') {
            begin();
            write({
              type: knownKeys.has(event.workspace.userId) ? 'update' : 'insert',
              value: event.workspace,
            });
            knownKeys.add(event.workspace.userId);
            commit();
          } else if (event.type === 'workspace.deleted') {
            if (!knownKeys.has(event.workspace.userId)) {
              return;
            }
            begin();
            write({ type: 'delete', value: event.workspace });
            knownKeys.delete(event.workspace.userId);
            commit();
          }
        });

        return {
          cleanup: () => {
            window.eventBus.unsubscribe(subscriptionId);
          },
        };
      },
    },
  });
};
