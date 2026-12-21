import { DownloadIcon, RefreshCw } from 'lucide-react';
import type { MouseEvent } from 'react';

import { Button } from '@colanode/ui/components/ui/button';
import { Spinner } from '@colanode/ui/components/ui/spinner';

interface FileDownloadProgressProps {
  progress: number;
  errorMessage?: string | null;
  onRetry?: (event: MouseEvent) => void;
  isRetrying?: boolean;
}

export const FileDownloadProgress = ({
  progress,
  errorMessage,
  onRetry,
  isRetrying,
}: FileDownloadProgressProps) => {
  const showProgress = progress > 0;

  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <div className="relative">
          <Spinner className="size-16 text-muted-foreground stroke-1" />
          <div className="absolute inset-0 flex items-center justify-center">
            <DownloadIcon className="size-5 animate-pulse" />
          </div>
        </div>
        <div className="text-center">
          <p className="text-sm font-medium text-muted-foreground">
            Downloading file
          </p>
          {showProgress && (
            <p className="mt-1 text-xs text-muted-foreground">
              {Math.round(progress)}%
            </p>
          )}
          {errorMessage && (
            <p className="mt-1 max-w-xs text-xs text-amber-600 dark:text-amber-400">
              {errorMessage}
            </p>
          )}
        </div>
        {onRetry && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs gap-1.5"
            onClick={onRetry}
            disabled={isRetrying}
          >
            <RefreshCw className="size-3" />
            重新載入
          </Button>
        )}
      </div>
    </div>
  );
};
