import { BasicIndex, createCollection } from '@tanstack/react-db';

import { Account } from '@colanode/client/types';

export const createAccountsCollection = () => {
  return createCollection<Account, string>({
    getKey(item) {
      return item.id;
    },
    defaultIndexType: BasicIndex,
    autoIndex: 'eager',
    sync: {
      sync({ begin, write, commit, markReady }) {
        const knownKeys = new Set<string>();

        window.colanode
          .executeQuery({
            type: 'account.list',
          })
          .then((accounts) => {
            begin();

            for (const account of accounts) {
              write({
                type: knownKeys.has(account.id) ? 'update' : 'insert',
                value: account,
              });
              knownKeys.add(account.id);
            }

            commit();
            markReady();
          });

        const subscriptionId = window.eventBus.subscribe((event) => {
          if (event.type === 'account.created') {
            begin();
            write({
              type: knownKeys.has(event.account.id) ? 'update' : 'insert',
              value: event.account,
            });
            knownKeys.add(event.account.id);
            commit();
          } else if (event.type === 'account.updated') {
            begin();
            write({
              type: knownKeys.has(event.account.id) ? 'update' : 'insert',
              value: event.account,
            });
            knownKeys.add(event.account.id);
            commit();
          } else if (event.type === 'account.deleted') {
            if (!knownKeys.has(event.account.id)) {
              return;
            }
            begin();
            write({ type: 'delete', value: event.account });
            knownKeys.delete(event.account.id);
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
