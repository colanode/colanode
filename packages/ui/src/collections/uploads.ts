import { BasicIndex, createCollection } from '@tanstack/react-db';

import { Upload } from '@colanode/client/types';

export const createUploadsCollection = (userId: string) => {
  return createCollection<Upload, string>({
    getKey(item) {
      return item.fileId;
    },
    defaultIndexType: BasicIndex,
    autoIndex: 'eager',
    sync: {
      sync({ begin, write, commit, markReady }) {
        const knownKeys = new Set<string>();

        const upsertUpload = (upload: Upload) => {
          write({
            type: knownKeys.has(upload.fileId) ? 'update' : 'insert',
            value: upload,
          });
          knownKeys.add(upload.fileId);
        };

        window.colanode
          .executeQuery({
            type: 'upload.list',
            userId,
          })
          .then((uploads) => {
            begin();

            for (const upload of uploads) {
              upsertUpload(upload);
            }

            commit();
            markReady();
          });

        const subscriptionId = window.eventBus.subscribe((event) => {
          if (
            event.type === 'upload.created' &&
            event.workspace.userId === userId
          ) {
            begin();
            upsertUpload(event.upload);
            commit();
          } else if (
            event.type === 'upload.updated' &&
            event.workspace.userId === userId
          ) {
            begin();
            upsertUpload(event.upload);
            commit();
          } else if (
            event.type === 'upload.deleted' &&
            event.workspace.userId === userId
          ) {
            if (!knownKeys.has(event.upload.fileId)) {
              return;
            }
            begin();
            write({ type: 'delete', value: event.upload });
            knownKeys.delete(event.upload.fileId);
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
