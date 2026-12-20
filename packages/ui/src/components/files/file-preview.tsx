import { AlertCircle, RefreshCw } from 'lucide-react';
import { type MouseEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { DownloadStatus, LocalFileNode } from '@colanode/client/types';
import { FileStatus } from '@colanode/core';
import { FileDownloadProgress } from '@colanode/ui/components/files/file-download-progress';
import { FileNoPreview } from '@colanode/ui/components/files/file-no-preview';
import { FileNotUploaded } from '@colanode/ui/components/files/file-not-uploaded';
import { FilePreviewAudio } from '@colanode/ui/components/files/previews/file-preview-audio';
import { FilePreviewImage } from '@colanode/ui/components/files/previews/file-preview-image';
import { FilePreviewVideo } from '@colanode/ui/components/files/previews/file-preview-video';
import { Button } from '@colanode/ui/components/ui/button';
import { useWorkspace } from '@colanode/ui/contexts/workspace';
import { useLiveQuery } from '@colanode/ui/hooks/use-live-query';
import { useMutation } from '@colanode/ui/hooks/use-mutation';

interface FilePreviewProps {
  file: LocalFileNode;
}

export const FilePreview = ({ file }: FilePreviewProps) => {
  const workspace = useWorkspace();
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const retryMutation = useMutation();

  const isReady = file.status === FileStatus.Ready;
  const localFileQuery = useLiveQuery({
    type: 'local.file.get',
    fileId: file.id,
    userId: workspace.userId,
    autoDownload: isReady,
  });

  const localFile = localFileQuery.data;

  useEffect(() => {
    setImageLoadFailed(false);
  }, [localFile?.url, file.id]);

  const handleRetry = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setImageLoadFailed(false);

    retryMutation.mutate({
      input: {
        type: 'local.file.retry',
        userId: workspace.userId,
        fileId: file.id,
      },
      onError(error) {
        toast.error(error.message || '重新載入檔案失敗');
      },
    });
  };

  if (localFileQuery.isPending) {
    return null;
  }

  if (!localFile) {
    if (!isReady) {
      return <FileNotUploaded mimeType={file.mimeType} />;
    }

    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <AlertCircle className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">無法取得本地檔案</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={handleRetry}
          disabled={retryMutation.isPending}
        >
          <RefreshCw className="size-3" />
          重新載入
        </Button>
      </div>
    );
  }

  if (localFile.downloadStatus === DownloadStatus.Failed) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <AlertCircle className="size-8 text-destructive" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">檔案下載失敗</p>
          {localFile.downloadErrorMessage && (
            <p className="max-w-xs text-xs text-muted-foreground">
              {localFile.downloadErrorMessage}
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={handleRetry}
          disabled={retryMutation.isPending}
        >
          <RefreshCw className="size-3" />
          重新載入
        </Button>
      </div>
    );
  }

  if (localFile.downloadStatus !== DownloadStatus.Completed) {
    return (
      <FileDownloadProgress
        progress={localFile.downloadProgress}
        errorMessage={localFile.downloadErrorMessage}
        onRetry={isReady ? handleRetry : undefined}
        isRetrying={retryMutation.isPending}
      />
    );
  }

  if (
    localFile.downloadStatus === DownloadStatus.Completed &&
    localFile.url &&
    !imageLoadFailed
  ) {
    if (file.subtype === 'image') {
      return (
        <FilePreviewImage
          url={localFile.url}
          name={file.name}
          onError={() => setImageLoadFailed(true)}
        />
      );
    }

    if (file.subtype === 'video') {
      return <FilePreviewVideo url={localFile.url} />;
    }

    if (file.subtype === 'audio') {
      return <FilePreviewAudio url={localFile.url} name={file.name} />;
    }
  }

  if (isReady && (imageLoadFailed || !localFile.url)) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <AlertCircle className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">無法載入預覽</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={handleRetry}
          disabled={retryMutation.isPending}
        >
          <RefreshCw className="size-3" />
          重新載入
        </Button>
      </div>
    );
  }

  return <FileNoPreview mimeType={file.mimeType} />;
};
