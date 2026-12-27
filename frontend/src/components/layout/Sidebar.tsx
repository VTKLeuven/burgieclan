'use client';

import { recordOldBurgieclanClick } from '@/actions/analytics';
import { logOut } from '@/actions/auth';
import LanguageSwitcher from '@/components/header/LanguageSwitcher';
import { useCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import { openFeedback, openSearch } from '@/components/layout/navEvents';
import AccountPreferences from '@/components/layout/AccountPreferences';
import SettingsMenu, { SIDEBAR_ROW_HEIGHT } from '@/components/layout/SettingsMenu';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useUser } from '@/components/UserContext';
import { useFeature } from '@/components/FeaturesContext';
import { loadCourseIndex } from '@/hooks/useCourseSearch';
import { useIsMac } from '@/hooks/useIsMac';
import { useNotifications } from '@/hooks/useNotifications';
import { useVtkPolls } from '@/hooks/useVtkPolls';
import { useBlokkenAvailable } from '@/components/blokken/useAvailable';
import FavoriteButton from '@/components/ui/FavoriteButton';
import { cn } from '@/lib/utils';
import { courseTitle, sortCoursesByName } from '@/utils/courseName';
import {
    ArrowUpRight,
    Bell,
    Building2,
    CalendarDays,
    ChevronsUpDown,
    CircleHelp,
    Earth,
    Ellipsis,
    ExternalLink,
    FolderDown,
    GraduationCap,
    History,
    House,
    LogOut,
    MessageSquareText,
    PanelLeftClose,
    Search,
    Shield,
    UserRound,
    Vote,
} from 'lucide-react';
import Image from 'next/image';
import Link from '@/components/ui/Link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const OLD_BURGIECLAN = 'https://burgieclan-backup.vtk.be';

function stripLocale(pathname: string) {
    return pathname.replace(/^\/(?:en|nl)(?=\/|$)/, '') || '/';
}

function NavItem({
    href,
    icon,
    label,
    active,
    onNavigate,
    trailing,
    external,
    title,
    onClick,
}: {
    href: string;
    icon: ReactNode;
    label: string;
    active?: boolean;
    onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
    trailing?: ReactNode;
    external?: boolean;
    title?: string;
    onClick?: () => void;
}) {
    return (
        <Link
            href={href}
            onClick={(event) => {
                onClick?.();
                onNavigate?.(event);
            }}
            target={external ? '_blank' : undefined}
            rel={external ? 'noopener noreferrer' : undefined}
            aria-current={active ? 'page' : undefined}
            data-sidebar-row=""
            title={title}
            className={cn(
                'group flex items-center gap-2.5 rounded-control px-2.5 text-body font-medium text-fg-nav',
                SIDEBAR_ROW_HEIGHT,
                // No colour transition: the highlight moves from one row to the next in a single
                // frame. Faded, both rows sat half-highlighted in between.
                '[&_svg]:size-4.5 [&_svg]:shrink-0',
                // Navy marks where you are, the same navy as the primary button; in dark mode a
                // raised grey, since a near-white row would shout on every page. The icon takes VTK's yellow.
                active
                    ? 'bg-nav-active text-on-nav-active [&_svg]:text-vtk-yellow'
                    : '[&_svg]:text-icon-strong hover:bg-sidebar-hover',
            )}
        >
            {icon}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {trailing}
        </Link>
    );
}

/** The amber count at the end of a row: open polls, unread notifications. Pops in rather than appearing. */
function NavCount({ label, children }: { label: string; children: ReactNode }) {
    return (
        <span
            className="flex h-[18px] min-w-[18px] animate-[nav-count-in_180ms_var(--ease-out)] items-center motion-reduce:animate-none justify-center rounded-full bg-vtk-yellow px-1 text-caption font-semibold text-neutral-950 tabular"
            aria-label={label}
        >
            {children}
        </span>
    );
}

function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
    return (
        <div className="mt-4 mb-0.5 flex h-6 items-center justify-between px-2.5">
            <span className="text-caption font-medium text-fg-muted">{children}</span>
            {action}
        </div>
    );
}

/** The heading above the courses, with the space around it. */
const COURSES_HEADING = 42;
/** Rows are this far apart (`gap-0.5`). */
const ROW_GAP = 2;

/**
 * How many sidebar rows fit under the courses heading in the height the element gets. Every row
 * until it has been measured, which happens before the browser paints: the server cannot know the
 * window, and what does not fit is clipped in the meantime.
 */
function useFittingRows() {
    const ref = useRef<HTMLDivElement>(null);
    const [fitting, setFitting] = useState(Infinity);

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => {
            // A closed sidebar has no height to divide; it is measured again when it opens.
            if (element.offsetParent === null) return;
            const row = element.parentElement?.querySelector<HTMLElement>('[data-sidebar-row]')?.offsetHeight ?? 32;
            setFitting(Math.max(0, Math.floor((element.clientHeight - COURSES_HEADING + ROW_GAP) / (row + ROW_GAP))));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return { ref, fitting };
}

function initials(name?: string) {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function SidebarBrand() {
    const { i18n } = useTranslation();
    return (
        <Link
            href={`/${i18n.language === 'nl' ? '' : i18n.language}`}
            className="flex h-11 min-w-0 items-center gap-2.5 rounded-control px-1"
        >
            <Image
                src="/images/logos/burgieclan-cloud-navy.svg"
                alt=""
                aria-hidden="true"
                width={52}
                height={29}
                className="h-[26px] w-auto shrink-0 dark:hidden"
                priority
            />
            <Image
                src="/images/logos/burgieclan-cloud-white.svg"
                alt=""
                aria-hidden="true"
                width={52}
                height={29}
                className="hidden h-[26px] w-auto shrink-0 dark:block"
                priority
            />
            <span className="truncate text-[20px] leading-7 font-semibold tracking-[-0.02em] text-fg">Burgieclan</span>
        </Link>
    );
}

/**
 * The app's navigation, sitting directly on the grey canvas next to the white panel (Dopl's
 * shell). Top to bottom: brand, search, the few places there are, the reader's own courses, and the
 * account menu. Everything that used to live in the navy header and the
 * footer is in here now, so a page never has to say where else you can go.
 */
export default function Sidebar({ onNavigate, onCollapse }: {
    onNavigate?: () => void;
    /** Hides the desktop sidebar; the mobile drawer closes by other means and leaves it out. */
    onCollapse?: () => void;
}) {
    const { t, i18n } = useTranslation();
    const { user, isAdmin } = useUser();
    const exchangeOn = useFeature('exchange');
    const toledoOn = useFeature('toledo');
    const blokkenOn = useBlokkenAvailable();
    const isMac = useIsMac();
    const router = useRouter();
    const path = stripLocale(usePathname());
    const { course: currentCourse } = useCurriculumLocation();
    // The tab only exists while vtk.be has a poll open for this member.
    const vtkPolls = useVtkPolls();
    const polls = vtkPolls?.polls ?? [];
    const unansweredPolls = polls.filter((poll) => !poll.answered).length;
    const unreadNotifications = useNotifications()?.unreadCount ?? 0;

    // The row just clicked, highlighted at once. A page now stays up until the next one is ready
    // to be drawn whole, and without this a click showed nothing at all for that moment. Cleared
    // as soon as the address changes, after which the real highlight below takes over.
    const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
    if (pending && pending.from !== path) {
        setPending(null);
    }
    const pendingHref = pending?.from === path ? pending.href : null;
    const follow = (href: string) => (event: MouseEvent<HTMLAnchorElement>) => {
        onNavigate?.();
        // A new tab, a download or a click on the page already open moves nothing here.
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (href === path) return;
        setPending({ href, from: path });
    };
    // A navigation that never lands (an error page, a cancelled click) must not leave a row lit.
    useEffect(() => {
        if (!pending) return;
        const timer = setTimeout(() => setPending(null), 8000);
        return () => clearTimeout(timer);
    }, [pending]);
    const shownActive = (href: string, actual: boolean) => (pendingHref !== null ? pendingHref === href : actual);

    const isActive = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
    const inCurriculum = ['/courses', '/course/', '/document/'].some((p) => path === p || path.startsWith(p));

    // The course being read. A course page says so in its URL, which changes the moment a link is
    // followed; the location the page publishes is cleared until the next page has loaded, and
    // keyed on that alone the highlight went from one course to "Vakken" and only then to the
    // next. A document's URL does not name its course, so there the last known one holds until
    // the next document has said which it belongs to.
    const urlCourseId = path.match(/^\/course\/(\d+)(?:\/|$)/)?.[1];
    const [lastCourseId, setLastCourseId] = useState(currentCourse?.id);
    if (currentCourse?.id !== undefined && currentCourse.id !== lastCourseId) {
        setLastCourseId(currentCourse.id);
    }
    const activeCourseId = urlCourseId !== undefined
        ? Number(urlCourseId)
        : path.startsWith('/document/')
            ? (currentCourse?.id ?? lastCourseId)
            : currentCourse?.id;

    // Alphabetical by the title shown, so a course is found where you expect it rather than
    // where it happened to be starred.
    const courses = useMemo(
        () => sortCoursesByName(user?.favoriteCourses ?? [], i18n.language),
        [user?.favoriteCourses, i18n.language],
    );
    const { ref: coursesRef, fitting } = useFittingRows();
    // Too many for this window: the last row says how many there are, and the course being read
    // keeps a place, as the row that shows where you are.
    const shownCourses = useMemo(() => {
        if (courses.length <= fitting) return courses;
        const first = courses.slice(0, Math.max(0, fitting - 1));
        const current = courses.find((course) => course.id === activeCourseId);
        return current && first.length > 0 && !first.includes(current) ? [...first.slice(0, -1), current] : first;
    }, [courses, fitting, activeCourseId]);
    const adminUrl = `${process.env.NEXT_PUBLIC_BACKEND_URL}/admin`;

    const handleLogout = async () => {
        await logOut();
        router.push('/login');
    };

    return (
        // Only a window too low for the links themselves (a phone on its side) still scrolls.
        <nav aria-label="Burgieclan" className="flex h-full flex-col px-3 pt-3 pb-3 [@media(max-height:540px)]:overflow-y-auto">
            <div className="flex items-center gap-1">
                <div className="flex min-w-0 flex-1">
                    <SidebarBrand />
                </div>
                {onCollapse && (
                    <button
                        type="button"
                        onClick={onCollapse}
                        className="vtk-icon-button size-7!"
                        aria-label={t('shell.hide_sidebar')}
                        title={t('shell.hide_sidebar')}
                    >
                        <PanelLeftClose className="size-4" aria-hidden="true" />
                    </button>
                )}
            </div>

            {user && (
                <button
                    type="button"
                    onClick={() => {
                        onNavigate?.();
                        openSearch();
                    }}
                    // The list it searches, on its way before the first letter is typed.
                    onPointerEnter={loadCourseIndex}
                    className="mt-3 flex h-9 w-full items-center gap-2.5 rounded-control border border-border-field bg-surface px-2.5 text-left text-body text-fg-placeholder shadow-xs transition-colors hover:border-fg-placeholder dark:border-transparent dark:bg-surface-raised dark:shadow-none dark:hover:border-transparent dark:hover:bg-surface-hover"
                >
                    <Search className="size-4.5 text-icon" aria-hidden="true" />
                    <span className="flex-1 truncate">{t('search.placeholder')}</span>
                    <span className="flex items-center gap-0.5" aria-hidden="true">
                        <kbd className="vtk-kbd">{isMac ? '⌘' : 'Ctrl'}</kbd>
                        <kbd className="vtk-kbd">K</kbd>
                    </span>
                </button>
            )}

            <div className="mt-3 flex flex-col gap-0.5">
                <NavItem href="/" icon={<House />} label={t('home.title')} active={shownActive('/', path === '/')} onNavigate={follow('/')} />
                <NavItem
                    href="/courses"
                    icon={<GraduationCap />}
                    label={t('courses')}
                    active={shownActive('/courses', inCurriculum && !courses.some((c) => c.id === activeCourseId))}
                    onNavigate={follow('/courses')}
                />
                {user && toledoOn && (
                    <NavItem
                        href="/toledo"
                        icon={<FolderDown />}
                        label={t('toledo.nav')}
                        active={shownActive('/toledo', isActive('/toledo'))}
                        onNavigate={follow('/toledo')}
                    />
                )}
                {user && (
                    <NavItem
                        href="/planner"
                        icon={<CalendarDays />}
                        label={t('study_planner.nav')}
                        active={shownActive('/planner', isActive('/planner'))}
                        onNavigate={follow('/planner')}
                    />
                )}
                {user && blokkenOn && (
                    <NavItem
                        href="/blokken"
                        icon={<Building2 />}
                        label={t('blokken.nav')}
                        active={shownActive('/blokken', isActive('/blokken'))}
                        onNavigate={follow('/blokken')}
                    />
                )}
                {user && exchangeOn && (
                    <NavItem
                        href="/exchange"
                        icon={<Earth />}
                        label={t('exchange.nav')}
                        active={shownActive('/exchange', isActive('/exchange'))}
                        onNavigate={follow('/exchange')}
                    />
                )}
                {user && (
                    <NavItem
                        href="/notifications"
                        icon={<Bell />}
                        label={t('notifications.nav')}
                        active={shownActive('/notifications', isActive('/notifications'))}
                        onNavigate={follow('/notifications')}
                        trailing={unreadNotifications > 0 ? (
                            <NavCount label={t('notifications.unread', { count: unreadNotifications })}>
                                {unreadNotifications > 99 ? '99+' : unreadNotifications}
                            </NavCount>
                        ) : undefined}
                    />
                )}
                {polls.length > 0 && (
                    <NavItem
                        href="/polls"
                        icon={<Vote />}
                        label={t('polls.nav')}
                        active={shownActive('/polls', isActive('/polls'))}
                        onNavigate={follow('/polls')}
                        trailing={unansweredPolls > 0 ? (
                            <NavCount label={t('polls.unanswered', { count: unansweredPolls })}>{unansweredPolls}</NavCount>
                        ) : undefined}
                    />
                )}
                <NavItem href="/faq" icon={<CircleHelp />} label={t('FAQ')} active={shownActive('/faq', isActive('/faq'))} onNavigate={follow('/faq')} />
            </div>

            {/* Never scrolls: it takes the height that is left and shows the courses that fit in it, so
                everything else in the sidebar always stays in view. */}
            <div ref={coursesRef} className="-mx-1 flex min-h-0 flex-1 flex-col overflow-hidden px-1">
                {user && fitting > 0 && (
                    <>
                        <SectionLabel
                            action={
                                <Link
                                    href="/courses"
                                    onClick={onNavigate}
                                    className="rounded-[6px] text-caption font-medium text-fg-muted hover:text-fg"
                                >
                                    {t('shell.browse')}
                                </Link>
                            }
                        >
                            {t('shell.my_courses')}
                        </SectionLabel>
                        <div className="flex flex-col gap-0.5">
                            {courses.length === 0 ? (
                                <p className="m-0 px-2.5 py-1.5 text-small text-fg-muted">{t('shell.no_courses')}</p>
                            ) : (
                                shownCourses.map((course) => {
                                    const name = courseTitle(course) ?? course.code ?? '';
                                    const active = shownActive(`/course/${course.id}`, activeCourseId === course.id && inCurriculum);
                                    // The star says why the course is listed here, and clicking it
                                    // takes it off the list. A sibling laid over the icon slot rather
                                    // than inside the link, which may not hold a button.
                                    return (
                                        <div key={course.id} className="relative">
                                            <NavItem
                                                href={`/course/${course.id}`}
                                                icon={<span className="size-4.5 shrink-0" aria-hidden="true" />}
                                                label={name}
                                                // The code only here: beside the name it took room
                                                // from names that did not fit already.
                                                title={course.code && course.code !== name ? `${name} (${course.code})` : name}
                                                active={active}
                                                onNavigate={follow(`/course/${course.id}`)}
                                            />
                                            <FavoriteButton
                                                itemId={course.id}
                                                itemType="course"
                                                size={16}
                                                // A light wash on the navy active row: the grey one that suits the
                                                // canvas reads as a hole punched in it.
                                                className={`absolute top-1/2 left-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-[6px]! p-0! ${active ? 'hover:bg-white/15!' : 'hover:bg-black/[0.07]!'}`}
                                            />
                                        </div>
                                    );
                                })
                            )}
                            {shownCourses.length < courses.length && (
                                <NavItem
                                    href="/account"
                                    icon={<Ellipsis />}
                                    label={t('shell.show_all', { count: courses.length })}
                                    onNavigate={follow('/account')}
                                />
                            )}
                        </div>

                    </>
                )}
            </div>

            <div className="mt-2 flex flex-col gap-0.5 border-t border-border pt-2">
                {user && (
                    <button
                        type="button"
                        onClick={() => {
                            onNavigate?.();
                            openFeedback();
                        }}
                        className={cn('flex items-center gap-2.5 rounded-control px-2.5 text-left text-body font-medium text-fg-nav transition-colors hover:bg-sidebar-hover [&_svg]:size-4.5 [&_svg]:text-icon-strong', SIDEBAR_ROW_HEIGHT)}
                    >
                        <MessageSquareText aria-hidden="true" />
                        <span className="truncate">{t('shell.feedback')}</span>
                    </button>
                )}
                {/* Signed in, these two are in the account menu below. */}
                {!user && (
                    <>
                        <NavItem
                            href={OLD_BURGIECLAN}
                            icon={<ArrowUpRight />}
                            label={t('header.old_burgieclan')}
                            external
                            onClick={() => { void recordOldBurgieclanClick(); }}
                            onNavigate={onNavigate}
                        />
                        <SettingsMenu />
                    </>
                )}
            </div>

            {user ? (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button
                            type="button"
                            className="mt-1 flex h-11 w-full items-center gap-2.5 rounded-control px-2 text-left transition-colors hover:bg-sidebar-hover data-[state=open]:bg-sidebar-hover"
                            aria-label={t('account.menu')}
                        >
                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-caption font-semibold text-on-primary">
                                {initials(user.fullName)}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-body font-medium text-fg">{user.fullName}</span>
                                <span className="block truncate text-caption text-fg-muted">{user.username}</span>
                            </span>
                            <ChevronsUpDown className="size-4 shrink-0 text-icon" aria-hidden="true" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56">
                        <DropdownMenuLabel className="truncate">{user.email ?? user.username}</DropdownMenuLabel>
                        <DropdownMenuItem
                            onSelect={() => {
                                onNavigate?.();
                                router.push('/account');
                            }}
                        >
                            <UserRound />
                            {t('shell.my_account')}
                        </DropdownMenuItem>
                        {isAdmin && (
                            <DropdownMenuItem asChild>
                                <a href={adminUrl} target="_blank" rel="noopener noreferrer">
                                    <Shield />
                                    <span className="flex-1">{t('header.admin')}</span>
                                    <ExternalLink className="size-3.5!" />
                                </a>
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem asChild>
                            <a href="https://vtk.be/account/" target="_blank" rel="noopener noreferrer">
                                <ArrowUpRight />
                                <span className="flex-1">{t('header.my_vtk')}</span>
                                <ExternalLink className="size-3.5!" />
                            </a>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild onSelect={() => { void recordOldBurgieclanClick(); }}>
                            <a href={OLD_BURGIECLAN} target="_blank" rel="noopener noreferrer">
                                <History />
                                <span className="flex-1">{t('header.old_burgieclan')}</span>
                                <ExternalLink className="size-3.5!" />
                            </a>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <AccountPreferences />
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={handleLogout} className="text-danger-text focus:text-danger-text [&_svg]:text-danger-text!">
                            <LogOut />
                            {t('logout')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            ) : (
                <div className="mt-2 flex items-center gap-2">
                    <Link href="/login" onClick={onNavigate} className="vtk-button vtk-button-primary flex-1">
                        {t('login')}
                    </Link>
                    <Suspense fallback={null}>
                        <LanguageSwitcher />
                    </Suspense>
                </div>
            )}
        </nav>
    );
}
