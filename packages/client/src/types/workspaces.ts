import { WorkspaceRole, WorkspaceStatus } from '@colanode/core';

export type Workspace = {
  userId: string;
  workspaceId: string;
  name: string;
  description?: string | null;
  avatar?: string | null;
  accountId: string;
  role: WorkspaceRole;
  maxFileSize?: string | null;
  status: WorkspaceStatus;
};

export type SidebarMenuType = 'chats' | 'spaces' | 'settings';

export type WorkspaceSyncStatus = {
  pendingMutationsCount: number;
  failedMutationsCount: number;
  oldestMutationAt: string | null;
  pendingUploadsCount: number;
  uploadingUploadsCount: number;
  failedUploadsCount: number;
  activeUploadProgress: number | null;
  oldestPendingUploadAt: string | null;
  lastUploadProgressAt: string | null;
  lastSyncError: string | null;
  isSyncingMutations: boolean;
  isServerAvailable: boolean;
  lastSyncedAt: string | null;
};
