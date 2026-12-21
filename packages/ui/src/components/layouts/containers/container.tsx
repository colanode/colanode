import { Fullscreen } from 'lucide-react';
import { useRef } from 'react';

import { SidebarMobile } from '@colanode/ui/components/layouts/sidebars/sidebar-mobile';
import { WorkspaceSyncStatus } from '@colanode/ui/components/workspaces/workspace-sync-status';
import {
  ScrollArea,
  ScrollBar,
  ScrollViewport,
} from '@colanode/ui/components/ui/scroll-area';
import { useApp } from '@colanode/ui/contexts/app';
import {
  ContainerContext,
  ContainerType,
} from '@colanode/ui/contexts/container';
import { useIsMobile } from '@colanode/ui/hooks/use-is-mobile';
import { cn } from '@colanode/ui/lib/utils';

interface ContainerProps {
  type: ContainerType;
  children: React.ReactNode;
  breadcrumb?: React.ReactNode;
  actions?: React.ReactNode;
  onFullscreen?: () => void;
}

export const Container = ({
  type,
  children,
  breadcrumb,
  actions,
  onFullscreen,
}: ContainerProps) => {
  const app = useApp();
  const isMobile = useIsMobile();

  const scrollAreaRef = useRef<HTMLDivElement>(null!);
  const scrollViewportRef = useRef<HTMLDivElement>(null!);

  return (
    <ContainerContext.Provider
      value={{
        type,
        scrollAreaRef,
        scrollViewportRef,
      }}
    >
      <div className="flex h-full flex-col print:block print:h-auto">
        <div
          className={cn(
            'sticky top-0 z-20 flex flex-row w-full items-center gap-2 p-3 h-10 mb-2 shrink-0 bg-background/80 backdrop-blur print:hidden',
            app.type === 'mobile' && 'p-0 pr-2'
          )}
        >
          {isMobile && type === 'full' && <SidebarMobile />}
          {type === 'modal' && onFullscreen && (
            <Fullscreen
              className="size-4 cursor-pointer text-muted-foreground hover:text-foreground"
              onClick={onFullscreen}
            />
          )}
          <div className="flex-1 flex justify-between items-center gap-2 min-w-0">
            <div className="min-w-0">{type === 'full' ? breadcrumb : null}</div>
            <div className="flex items-center gap-2 shrink-0">
              {type === 'full' && <WorkspaceSyncStatus />}
              {actions}
            </div>
          </div>
        </div>
        <ScrollArea
          ref={scrollAreaRef}
          className="overflow-hidden h-full print:h-auto print:overflow-visible"
        >
          <ScrollViewport
            ref={scrollViewportRef}
            className="h-full print:h-auto print:overflow-visible"
          >
            <div className="lg:px-10 px-4 min-h-0 flex-1 h-full print:h-auto print:px-0">
              {children}
            </div>
          </ScrollViewport>
          <ScrollBar orientation="horizontal" className="print:hidden" />
          <ScrollBar orientation="vertical" className="print:hidden" />
        </ScrollArea>
      </div>
    </ContainerContext.Provider>
  );
};
