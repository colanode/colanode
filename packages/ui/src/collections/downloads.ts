import { BasicIndex, createCollection } from '@tanstack/react-db';

import { Download } from '@colanode/client/types';

export const createDownloadsCollection = (userId: string) => {
  return createCollection<Download, string>({
    getKey(item) {
      return item.id;
    },
    defaultIndexType: BasicIndex,
    autoIndex: 'eager',
    sync: {
      sync({ begin, write, commit, markReady }) {
        const knownKeys = new Set<string>();

        const upsertDownload = (download: Download) => {
          write({
            type: knownKeys.has(download.id) ? 'update' : 'insert',
            value: download,
          });
          knownKeys.add(download.id);
        };

        window.colanode
          .executeQuery({
            type: 'download.list',
            userId,
          })
          .then((downloads) => {
            begin();

            for (const download of downloads) {
              upsertDownload(download);
            }

            commit();
            markReady();
          });

        const subscriptionId = window.eventBus.subscribe((event) => {
          if (
            event.type === 'download.created' &&
            event.workspace.userId === userId
          ) {
            begin();
            upsertDownload(event.download);
            commit();
          } else if (
            event.type === 'download.updated' &&
            event.workspace.userId === userId
          ) {
            begin();
            upsertDownload(event.download);
            commit();
          } else if (
            event.type === 'download.deleted' &&
            event.workspace.userId === userId
          ) {
            if (!knownKeys.has(event.download.id)) {
              return;
            }
            begin();
            write({ type: 'delete', value: event.download });
            knownKeys.delete(event.download.id);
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
