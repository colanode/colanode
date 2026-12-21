import { BasicIndex, createCollection } from '@tanstack/react-db';

import { User } from '@colanode/client/types';

export const createUsersCollection = (userId: string) => {
  return createCollection<User, string>({
    getKey(item) {
      return item.id;
    },
    defaultIndexType: BasicIndex,
    autoIndex: 'eager',
    sync: {
      sync({ begin, write, commit, markReady }) {
        const knownKeys = new Set<string>();

        const upsertUser = (user: User) => {
          write({
            type: knownKeys.has(user.id) ? 'update' : 'insert',
            value: user,
          });
          knownKeys.add(user.id);
        };

        window.colanode
          .executeQuery({
            type: 'user.list',
            userId,
          })
          .then((users) => {
            begin();

            for (const user of users) {
              upsertUser(user);
            }

            commit();
            markReady();
          });

        const subscriptionId = window.eventBus.subscribe((event) => {
          if (
            event.type === 'user.created' &&
            event.workspace.userId === userId
          ) {
            begin();
            upsertUser(event.user);
            commit();
          } else if (
            event.type === 'user.updated' &&
            event.workspace.userId === userId
          ) {
            begin();
            upsertUser(event.user);
            commit();
          } else if (
            event.type === 'user.deleted' &&
            event.workspace.userId === userId
          ) {
            if (!knownKeys.has(event.user.id)) {
              return;
            }
            begin();
            write({ type: 'delete', value: event.user });
            knownKeys.delete(event.user.id);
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
