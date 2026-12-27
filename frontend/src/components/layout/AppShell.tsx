'use client';

import CurriculumPanel from '@/components/curriculum/CurriculumPanel';
import FeedbackDialog from '@/components/header/FeedbackDialog';
import GlobalSearch from '@/components/layout/GlobalSearch';
import MobileNav from '@/components/layout/MobileNav';
import NavigationProgress from '@/components/layout/NavigationProgress';
import ResizeHandle from '@/components/layout/ResizeHandle';
import SettingsDialog from '@/components/layout/SettingsDialog';
import { useSidebarPanel } from '@/components/layout/ShellPanels';
import Sidebar from '@/components/layout/Sidebar';
import { Suspense, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** Room for a 40px icon button with 8px on either side. */
const RAIL_WIDTH = 56;

/**
 * The app shell, in Dopl's layout: the sidebar sits on the grey canvas, every page lives in one
 * white panel inset from the window edge, and only that panel scrolls. Each page draws its own
 * PageHeader (breadcrumb and actions) as the panel's sticky top bar.
 *
 * From md the sidebar can be dragged wider or narrower, or folded to a rail of icons.
 */
export default function AppShell({ children }: { children: ReactNode }) {
    const { t } = useTranslation();
    const sidebar = useSidebarPanel();
    const sidebarRef = useRef<HTMLElement>(null);

    return (
        <div className="flex h-dvh bg-canvas print:block print:h-auto print:bg-white">
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-4 focus:py-2 focus:text-body focus:font-medium focus:text-on-primary print:hidden"
            >
                {t('skip_to_content')}
            </a>
            {/* Folded, it keeps its icons: every place stays one click away. */}
            <aside
                ref={sidebarRef}
                style={{ width: sidebar.open ? sidebar.width : RAIL_WIDTH }}
                className="relative hidden shrink-0 transition-[width] duration-200 ease-[var(--ease-out)] data-resizing:transition-none motion-reduce:transition-none md:block print:hidden!"
            >
                <div className="h-full overflow-hidden">
                    <Sidebar
                        rail={!sidebar.open}
                        onCollapse={() => sidebar.setOpen(false)}
                        onExpand={() => sidebar.setOpen(true)}
                    />
                </div>
                {sidebar.open && <ResizeHandle panel={sidebar} targetRef={sidebarRef} label={t('shell.resize_sidebar')} />}
            </aside>
            {/* The white panel. On curriculum pages it opens with the folder tree in a column of
                its own; only the page beside it is the scroll root. */}
            <div
                className="relative flex min-w-0 flex-1 overflow-hidden bg-surface md:my-[var(--panel-inset)] md:mr-[var(--panel-inset)] md:rounded-panel md:border md:border-border print:m-0 print:block print:overflow-visible print:rounded-none print:border-0 print:bg-white"
            >
                <Suspense fallback={null}>
                    <NavigationProgress />
                </Suspense>
                <CurriculumPanel />
                <main
                    id="main-content"
                    tabIndex={-1}
                    data-scroll-root
                    // Never sideways: anything wider than the panel scrolls within itself (tables,
                    // the PDF viewer) rather than dragging the whole page along.
                    className="relative flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto focus:outline-hidden print:block print:overflow-visible"
                >
                    {children}
                </main>
            </div>
            <MobileNav />
            <GlobalSearch />
            <SettingsDialog />
            <FeedbackDialog />
        </div>
    );
}
