import {
  BasicIndex,
  createCollection,
  parseLoadSubsetOptions,
} from '@tanstack/react-db';

import { NodeReaction } from '@colanode/client/types';
import {
  applyNodeReactionTransaction,
  buildNodeReactionKey,
} from '@colanode/ui/lib/nodes';

export const createNodeReactionsCollection = (userId: string) => {
  const loadedNodeIds = new Set<string>();
  return createCollection<NodeReaction, string>({
    syncMode: 'on-demand',
    defaultIndexType: BasicIndex,
    autoIndex: 'eager',
    getKey(item) {
      return buildNodeReactionKey(
        item.nodeId,
        item.collaboratorId,
        item.reaction
      );
    },
    sync: {
      sync({ begin, write, commit }) {
        const knownKeys = new Set<string>();

        const getReactionKey = (nodeReaction: NodeReaction) =>
          buildNodeReactionKey(
            nodeReaction.nodeId,
            nodeReaction.collaboratorId,
            nodeReaction.reaction
          );

        const upsertReaction = (nodeReaction: NodeReaction) => {
          const key = getReactionKey(nodeReaction);
          write({
            type: knownKeys.has(key) ? 'update' : 'insert',
            value: nodeReaction,
          });
          knownKeys.add(key);
        };

        const subscriptionId = window.eventBus.subscribe((event) => {
          if (
            event.type === 'node.reaction.created' &&
            event.workspace.userId === userId &&
            loadedNodeIds.has(event.nodeReaction.nodeId)
          ) {
            begin();
            upsertReaction(event.nodeReaction);
            commit();
          } else if (
            event.type === 'node.reaction.deleted' &&
            event.workspace.userId === userId &&
            loadedNodeIds.has(event.nodeReaction.nodeId)
          ) {
            const key = getReactionKey(event.nodeReaction);
            if (!knownKeys.has(key)) {
              return;
            }
            begin();
            write({ type: 'delete', value: event.nodeReaction });
            knownKeys.delete(key);
            commit();
          }
        });

        return {
          cleanup: () => window.eventBus.unsubscribe(subscriptionId),
          loadSubset: (options) => {
            const parsedOptions = parseLoadSubsetOptions(options);
            const nodeId = parsedOptions.filters.find(
              (filter) => filter.field.join('.') === 'nodeId'
            )?.value;

            if (!nodeId) {
              return true;
            }

            if (loadedNodeIds.has(nodeId)) {
              return true;
            }

            loadedNodeIds.add(nodeId);

            const promise = new Promise<void>((resolve) => {
              window.colanode
                .executeQuery({
                  type: 'node.reaction.list',
                  userId,
                  nodeId,
                })
                .then((nodeReactions) => {
                  begin();
                  for (const nodeReaction of nodeReactions) {
                    upsertReaction(nodeReaction);
                  }
                  commit();
                  resolve();
                });
            });

            return promise;
          },
        };
      },
    },
    onInsert: async ({ transaction }) => {
      await applyNodeReactionTransaction(userId, transaction);
    },
    onUpdate: async ({ transaction }) => {
      await applyNodeReactionTransaction(userId, transaction);
    },
    onDelete: async ({ transaction }) => {
      await applyNodeReactionTransaction(userId, transaction);
    },
  });
};
