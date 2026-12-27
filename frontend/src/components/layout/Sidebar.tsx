'use client';

import { recordOldBurgieclanClick } from '@/actions/analytics';
import { logOut } from '@/actions/auth';
import LanguageSwitcher from '@/components/header/LanguageSwitcher';
import { useCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import { openFeedback, openSearch, openSettings } from '@/components/layout/navEvents';
import CourseTile from '@/components/ui/CourseTile';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import Tooltip from '@/components/ui/Tooltip';
import { useUser } from '@/components/UserContext';
import { useFeature } from '@/components/FeaturesContext';
import { useNotifications } from '@/hooks/useNotifications';
import { useShortcutKey } from '@/hooks/useShortcutLabel';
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
    ExternalLink,
    FolderDown,
    GraduationCap,
    House,
    LogOut,
    MessageSquareText,
    PanelLeftClose,
    PanelLeftOpen,
    Search,
    Settings,
    Shield,
    UserRound,
    Vote,
} from 'lucide-react';
import Link from '@/components/ui/Link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const OLD_BURGIECLAN = 'https://burgieclan-backup.vtk.be';

function stripLocale(pathname: string) {
    return pathname.replace(/^\/(?:en|nl)(?=\/|$)/, '') || '/';
}

interface NavItemProps {
    href: string;
    icon: ReactNode;
    label: string;
    active?: boolean;
    onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
    /** How many things wait there: open polls, unread notifications. */
    count?: number;
    countLabel?: string;
    /** Only the icon, with the label beside it on hover. */
    rail: boolean;
}

function NavItem({ href, icon, label, active, onNavigate, count = 0, countLabel, rail }: NavItemProps) {
    const link = (
        <Link
            href={href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            aria-label={rail ? (count > 0 ? `${label} (${countLabel})` : label) : undefined}
            className={cn(
                'relative flex items-center rounded-control text-small font-medium text-fg-nav',
                rail ? 'size-10 justify-center [&_svg]:size-5' : 'h-8 gap-2.5 px-2.5 [&_svg]:size-4',
                // No colour transition: the highlight moves from one row to the next in a single
                // frame. Faded, both rows sat half-highlighted in between.
                '[&_svg]:shrink-0',
                // Where you are: the primary colour, with the icon in the theme's accent.
                active
                    ? 'bg-nav-active text-on-nav-active [&_svg]:text-brand'
                    : '[&_svg]:text-icon-strong hover:bg-sidebar-hover',
            )}
        >
            {icon}
            {!rail && <span className="min-w-0 flex-1 truncate">{label}</span>}
            {count > 0 && (
                <span
                    className={cn(
                        'flex h-[18px] min-w-[18px] animate-[nav-count-in_180ms_var(--ease-out)] items-center justify-center rounded-full bg-vtk-yellow px-1 text-caption font-semibold text-neutral-950 tabular motion-reduce:animate-none',
                        rail && 'absolute -top-0.5 -right-0.5 h-4 min-w-4 text-micro',
                    )}
                    aria-label={rail ? undefined : countLabel}
                    aria-hidden={rail}
                >
                    {count > 99 ? '99+' : count}
                </span>
            )}
        </Link>
    );

    return rail ? <Tooltip content={label} side="right">{link}</Tooltip> : link;
}

function initials(name?: string) {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function SidebarBrand({ rail = false }: { rail?: boolean }) {
    const { i18n } = useTranslation();
    return (
        <Link
            href={`/${i18n.language === 'nl' ? '' : i18n.language}`}
            aria-label={rail ? 'Burgieclan' : undefined}
            className="flex h-11 min-w-0 items-center gap-2.5 rounded-control px-1"
        >
            {/* The cloud as a mask, so it takes the colour of the theme. */}
            <span
                aria-hidden="true"
                className="h-[26px] w-[46px] shrink-0 bg-page-title [mask:url(/images/logos/burgieclan-cloud-navy.svg)_center/contain_no-repeat]"
            />
            {!rail && <span className="truncate text-[20px] leading-7 font-semibold tracking-[-0.02em] text-page-title">Burgieclan</span>}
        </Link>
    );
}

/**
 * Opens a window from the account menu once that menu (and on a phone the drawer around it) has
 * closed and given focus back; otherwise the closing menu takes focus out of the new window.
 */
const afterMenu = (open: () => void) => {
    const start = Date.now();
    const check = () => {
        const closing = document.querySelector('[data-radix-menu-content], [data-nav-drawer]');
        if (closing && Date.now() - start < 1000) setTimeout(check, 50);
        // One more beat: focus returns just after the closed window leaves the page.
        else setTimeout(open, 100);
    };
    setTimeout(check, 50);
};

/**
 * The app's navigation, sitting directly on the canvas next to the white panel. Top to bottom:
 * brand, search, the few places there are and the reader's own courses. What concerns the reader
 * or the site itself (account, settings, feedback, the old site, logging out) sits in the one menu
 * at the bottom, so it does not take a line of the screen on every page.
 *
 * As a rail it keeps every destination as an icon: a course is its coloured tile.
 */
export default function Sidebar({ onNavigate, onCollapse, onExpand, rail = false }: {
    onNavigate?: () => void;
    /** Folds the desktop sidebar to icons; the mobile drawer closes by other means. */
    onCollapse?: () => void;
    onExpand?: () => void;
    rail?: boolean;
}) {
    const { t, i18n } = useTranslation();
    const { user, isAdmin } = useUser();
    const exchangeOn = useFeature('exchange');
    const toledoOn = useFeature('toledo');
    const blokkenOn = useBlokkenAvailable();
    const router = useRouter();
    const shortcut = useShortcutKey();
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
    const adminUrl = `${process.env.NEXT_PUBLIC_BACKEND_URL}/admin`;
    const firstName = user?.fullName?.trim().split(/\s+/)[0] || user?.username;

    const handleLogout = async () => {
        await logOut();
        router.push('/login');
    };

    const item = (href: string, icon: ReactNode, label: string, extra?: Partial<NavItemProps>) => (
        <NavItem
            key={href}
            href={href}
            icon={icon}
            label={label}
            active={shownActive(href, isActive(href))}
            onNavigate={follow(href)}
            rail={rail}
            {...extra}
        />
    );

    const searchButton = user && (
        <button
            type="button"
            onClick={() => {
                onNavigate?.();
                openSearch();
            }}
            aria-label={rail ? t('search.short') : undefined}
            className={cn(
                'flex items-center rounded-control text-left text-small transition-colors',
                rail
                    ? 'size-10 justify-center text-icon-strong hover:bg-sidebar-hover'
                    : 'mt-2 h-9 w-full gap-2 border border-border-field bg-surface px-2.5 text-fg-placeholder shadow-xs hover:border-fg-placeholder dark:border-transparent dark:bg-surface-raised dark:shadow-none dark:hover:border-transparent dark:hover:bg-surface-hover',
            )}
        >
            <Search className={rail ? 'size-5' : 'size-4 text-icon'} aria-hidden="true" />
            {!rail && (
                <>
                    <span className="flex-1 truncate">{t('search.short')}</span>
                    <span className="flex items-center gap-0.5" aria-hidden="true">
                        <kbd className="vtk-kbd">{shortcut}</kbd>
                        <kbd className="vtk-kbd">K</kbd>
                    </span>
                </>
            )}
        </button>
    );

    return (
        <nav aria-label="Burgieclan" className={cn('flex h-full flex-col pt-3 pb-3', rail ? 'items-center px-2' : 'px-3')}>
            {rail ? (
                <div className="flex flex-col items-center gap-0.5">
                    <SidebarBrand rail />
                    {onExpand && (
                        <Tooltip content={t('shell.show_sidebar')} side="right">
                            <button
                                type="button"
                                onClick={onExpand}
                                className="grid size-10 place-items-center rounded-control text-icon-strong hover:bg-sidebar-hover"
                                aria-label={t('shell.show_sidebar')}
                            >
                                <PanelLeftOpen className="size-5" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    )}
                    {searchButton && <Tooltip content={`${t('search.short')} (${shortcut} K)`} side="right">{searchButton}</Tooltip>}
                </div>
            ) : (
                <>
                    <div className="flex items-center gap-1">
                        <div className="flex min-w-0 flex-1">
                            <SidebarBrand />
                        </div>
                        {onCollapse && (
                            <button
                                type="button"
                                onClick={onCollapse}
                                className="vtk-icon-button"
                                aria-label={t('shell.hide_sidebar')}
                                title={t('shell.hide_sidebar')}
                            >
                                <PanelLeftClose className="size-[18px]" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                    {searchButton}
                </>
            )}

            <div className={cn('flex flex-col gap-0.5', rail ? 'mt-0.5 items-center' : 'mt-3')}>
                {item('/', <House />, t('home.title'))}
                {item('/courses', <GraduationCap />, t('courses'), {
                    active: shownActive('/courses', inCurriculum && !courses.some((c) => c.id === activeCourseId)),
                })}
                {user && toledoOn && item('/toledo', <FolderDown />, t('toledo.nav'))}
                {user && item('/planner', <CalendarDays />, t('study_planner.nav'))}
                {user && blokkenOn && item('/blokken', <Building2 />, t('blokken.nav'))}
                {user && exchangeOn && item('/exchange', <Earth />, t('exchange.nav'))}
                {user && item('/notifications', <Bell />, t('notifications.nav'), {
                    count: unreadNotifications,
                    countLabel: t('notifications.unread', { count: unreadNotifications }),
                })}
                {polls.length > 0 && item('/polls', <Vote />, t('polls.nav'), {
                    count: unansweredPolls,
                    countLabel: t('polls.unanswered', { count: unansweredPolls }),
                })}
                {/* Signed in, the questions sit with the rest of the help in the menu below. */}
                {!user && item('/faq', <CircleHelp />, t('FAQ'))}
            </div>

            {/* Scrolls on its own, so the account menu always stays at the bottom. */}
            <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-thin', rail ? 'mt-2 w-full items-center gap-1 border-t border-border pt-2 [scrollbar-width:none]' : '-mx-1 px-1')}>
                {user && !rail && (
                    <div className="mt-4 mb-1 flex h-6 items-center px-2.5 text-caption font-semibold text-fg-muted">
                        {t('shell.my_courses')}
                    </div>
                )}
                {user && !rail && courses.length === 0 && (
                    <p className="m-0 px-2.5 py-1.5 text-small text-fg-muted">{t('shell.no_courses')}</p>
                )}
                {user && courses.map((course) => {
                    const name = courseTitle(course) || course.code || '';
                    const href = `/course/${course.id}`;
                    const active = shownActive(href, activeCourseId === course.id && inCurriculum);
                    if (rail) {
                        return (
                            <Tooltip key={course.id} content={name} side="right">
                                <Link
                                    href={href}
                                    onClick={follow(href)}
                                    aria-label={name}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn('grid size-10 place-items-center rounded-control', active ? 'bg-nav-active' : 'hover:bg-sidebar-hover')}
                                >
                                    <CourseTile course={course} />
                                </Link>
                            </Tooltip>
                        );
                    }
                    // The whole name, over more lines if it needs them. The star takes the course off
                    // the list; a sibling laid over the row, as a link may not hold a button.
                    return (
                        <div key={course.id} className="group/course relative mb-0.5">
                            <Link
                                href={href}
                                onClick={follow(href)}
                                aria-current={active ? 'page' : undefined}
                                title={name}
                                className={cn(
                                    'flex min-h-9 items-center gap-2.5 rounded-control py-1.5 pr-8 pl-1.5 text-small leading-[17px] font-medium',
                                    active ? 'bg-nav-active text-on-nav-active' : 'text-fg-nav hover:bg-sidebar-hover',
                                )}
                            >
                                <CourseTile course={course} size="sm" />
                                <span className="line-clamp-3 min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
                            </Link>
                            <FavoriteButton
                                itemId={course.id}
                                itemType="course"
                                size={14}
                                className={cn(
                                    'absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-[6px]! p-0!',
                                    active ? 'is-nav-active hover:bg-white/15!' : 'hover:bg-black/[0.07]!',
                                )}
                            />
                        </div>
                    );
                })}
            </div>

            <div className={cn('mt-2 border-t border-border pt-2', rail && 'flex w-full justify-center')}>
                {user ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type="button"
                                className={cn(
                                    'flex items-center rounded-control text-left transition-colors hover:bg-sidebar-hover data-[state=open]:bg-sidebar-hover',
                                    rail ? 'size-10 justify-center' : 'h-10 w-full gap-2.5 px-1.5',
                                )}
                                aria-label={t('account.menu')}
                                title={rail ? t('account.menu') : undefined}
                            >
                                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-micro font-semibold text-on-primary">
                                    {initials(user.fullName)}
                                </span>
                                {!rail && (
                                    <>
                                        <span className="min-w-0 flex-1 truncate text-small font-medium text-fg">{firstName}</span>
                                        <ChevronsUpDown className="size-4 shrink-0 text-icon" aria-hidden="true" />
                                    </>
                                )}
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="top" align="start" className="w-64">
                            <DropdownMenuLabel className="truncate">{user.fullName ?? user.username}</DropdownMenuLabel>
                            <DropdownMenuItem onSelect={() => { onNavigate?.(); router.push('/account'); }}>
                                <UserRound />
                                {t('shell.my_account')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => { onNavigate?.(); afterMenu(openSettings); }}>
                                <Settings />
                                {t('settings.title')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => { onNavigate?.(); afterMenu(openFeedback); }}>
                                <MessageSquareText />
                                {t('shell.feedback')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => { onNavigate?.(); router.push('/faq'); }}>
                                <CircleHelp />
                                {t('shell.faq')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem asChild>
                                <a href={OLD_BURGIECLAN} target="_blank" rel="noopener noreferrer" onClick={() => { void recordOldBurgieclanClick(); }}>
                                    <ArrowUpRight />
                                    <span className="flex-1">{t('header.old_burgieclan')}</span>
                                    <ExternalLink className="size-3.5!" />
                                </a>
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild>
                                <a href="https://vtk.be/account/" target="_blank" rel="noopener noreferrer">
                                    <ArrowUpRight />
                                    <span className="flex-1">{t('header.my_vtk')}</span>
                                    <ExternalLink className="size-3.5!" />
                                </a>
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
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={handleLogout} className="text-danger-text focus:text-danger-text [&_svg]:text-danger-text!">
                                <LogOut />
                                {t('logout')}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : rail ? (
                    item('/login', <UserRound />, t('login'))
                ) : (
                    <div className="flex items-center gap-2">
                        <Link href="/login" onClick={onNavigate} className="vtk-button vtk-button-primary flex-1">
                            {t('login')}
                        </Link>
                        <button type="button" onClick={() => { onNavigate?.(); afterMenu(openSettings); }} className="vtk-icon-button" aria-label={t('settings.title')} title={t('settings.title')}>
                            <Settings className="size-[18px]" aria-hidden="true" />
                        </button>
                        <Suspense fallback={null}>
                            <LanguageSwitcher />
                        </Suspense>
                    </div>
                )}
            </div>
        </nav>
    );
}
