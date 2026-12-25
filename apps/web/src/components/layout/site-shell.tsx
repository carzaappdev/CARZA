import { Suspense, type ReactNode } from 'react';
import { AgreeToTerms } from '@/components/legal/agree-to-terms';
import { InstallPrompt } from '@/components/pwa/install-prompt';
import { getDealerDoor } from '@/lib/dealer-door';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { getViewer } from '@/lib/viewer';
import { cn } from '@/lib/utils';
import { CommunityLook } from './community-look';
import { MarketplaceTabs } from './section-tabs';
import { Header } from './header';
import { MobileTabBar } from './mobile-tab-bar';
import { HideOnReelPlayer } from './reel-player-chrome';

/** App shell: sticky header (tabs on desktop; hidden on phones in the reel player), the page, and bottom tabs on phones. */
export async function SiteShell({ children }: { children: ReactNode }) {
  const [viewer, dealer] = await Promise.all([getViewer(), getDealerDoor()]);
  return (
    <div
      className={cn(
        'flex min-h-dvh flex-col md:pb-0',
        FULL_EXPERIENCE
          ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]'
          : 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]',
      )}
    >
      <a
        data-under-welcome
        href="#main"
        className="bg-background focus-visible:ring-ring/50 sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus-visible:ring-[3px]"
      >
        Skip to content
      </a>
      {/* Steps aside while the Marketplace's search screen, which has a top bar of its own, is open. */}
      <div data-app-chrome className="contents">
        <HideOnReelPlayer>
          <Header />
        </HideOnReelPlayer>
        <MarketplaceTabs />
      </div>
      <main id="main" className="flex flex-1 flex-col">
        {children}
      </main>
      {/* Right after the page, so it is read before the tabs. */}
      {FULL_EXPERIENCE && viewer === null ? (
        <Suspense fallback={null}>
          <CommunityLook />
        </Suspense>
      ) : null}
      <MobileTabBar
        username={viewer?.username ?? null}
        business={dealer}
        visitor={viewer === null}
      />
      <InstallPrompt />
      {viewer?.agreed === false ? <AgreeToTerms userId={viewer.id} /> : null}
    </div>
  );
}
