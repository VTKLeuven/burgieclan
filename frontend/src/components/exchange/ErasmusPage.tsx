'use client';

import {
    applicationRound,
    countryName,
    EXCHANGE_EMAIL,
    EXCHANGE_PROGRAMS,
    LINKS,
    offersProgram,
    readSavedProgram,
    saveProgram,
    shortYear,
    TOPIC_ICONS,
} from '@/components/exchange/exchangeData';
import ExchangeShell from '@/components/exchange/ExchangeShell';
import { Fold, FoldGroup, ToggleChip, useOpenedGroups } from '@/components/exchange/Folds';
import { RowsSkeleton } from '@/components/loading/LoadingPage';
import Collapse from '@/components/ui/Collapse';
import Link from '@/components/ui/Link';
import SectionHeader from '@/components/ui/SectionHeader';
import Select from '@/components/ui/Select';
import { useExchangeOverview } from '@/hooks/useExchange';
import { cn } from '@/lib/utils';
import type { ExchangeDestination, ExchangeRecent } from '@/types/entities';
import { Check, ChevronRight, ExternalLink, MapPin, MessageSquareQuote, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function SchemeBadge({ scheme }: { scheme: ExchangeDestination['scheme'] }) {
    const { t } = useTranslation();
    // Erasmus+ is the rule, and "België" under the heading België says nothing.
    if (scheme === 'erasmus' || scheme === 'belgium') return null;
    const tone = scheme === 'semp'
        ? 'border-tag-amber-border bg-tag-amber-bg text-tag-amber-text'
        : scheme === 'bilateral'
            ? 'border-tag-purple-border bg-tag-purple-bg text-tag-purple-text'
            : 'vtk-badge-muted';
    return (
        <span className={cn('vtk-badge h-[22px]! text-caption!', tone)} title={t(`exchange.scheme_hint.${scheme}`)}>
            {t(`exchange.scheme.${scheme}`)}
        </span>
    );
}

export function ProgramChip({ code, highlight = false }: { code: string; highlight?: boolean }) {
    const { t } = useTranslation();
    return (
        <span
            title={t(`exchange.programs.${code}`)}
            className={cn(
                'inline-flex h-[22px] items-center rounded-[6px] border px-1.5 text-caption font-medium whitespace-nowrap',
                highlight ? 'border-sky-300 bg-surface-selected text-link' : 'border-tag-grey-border bg-tag-grey-bg text-tag-grey-text',
            )}
        >
            {code}
        </span>
    );
}

function DestinationRow({ destination, program }: { destination: ExchangeDestination; program: string | null }) {
    const { t } = useTranslation();
    // Which programmes a destination is for is on its own page; here only what is out of the ordinary.
    const meta = [
        destination.city,
        !destination.approved && t('exchange.overview.pending'),
        !program && !destination.allPrograms && destination.programs.length === 0 && t('exchange.overview.unknown_programs'),
    ].filter(Boolean);

    return (
        <li>
            <Link href={`/exchange/${destination.id}`} className="vtk-list-row group min-h-14!">
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body font-medium text-fg">{destination.name}</span>
                    <span className="truncate text-caption text-fg-muted">{meta.join(' · ')}</span>
                </span>
                {/* "No experiences yet" on every other row is only noise; the empty space says the same. */}
                {destination.reportCount > 0 && (
                    <span
                        className="shrink-0 rounded-chip bg-tile-yellow px-2 py-0.5 text-caption font-medium whitespace-nowrap text-on-tile-yellow tabular"
                        title={destination.lastYear ? t('exchange.overview.last', { year: shortYear(destination.lastYear) }) : undefined}
                    >
                        {t('exchange.overview.reports', { count: destination.reportCount })}
                    </span>
                )}
                <ChevronRight className="hidden size-4 shrink-0 text-fg-placeholder transition-colors group-hover:text-icon sm:block" aria-hidden="true" />
            </Link>
        </li>
    );
}

/** The steps of an application with their dates; the text of a step opens under it, at first that of the step of now. */
function ApplicationRound() {
    const { t } = useTranslation();
    const { deadlineYear, step } = useMemo(() => applicationRound(), []);
    const [openStep, setOpenStep] = useState<number | null>(step);
    const steps = [
        { key: 'info', year: deadlineYear - 1 },
        { key: 'choose' },
        { key: 'apply', year: deadlineYear },
        { key: 'decision', year: deadlineYear },
        { key: 'host' },
        { key: 'agreement' },
        { key: 'leave', year: deadlineYear, next: deadlineYear + 1 },
    ];

    return (
        <section className="rounded-card bg-tile-soft p-4 text-on-tile-soft" aria-labelledby="exchange-round">
            <h2 id="exchange-round" className="m-0 text-title font-semibold text-inherit">
                {t('exchange.round.title', { from: deadlineYear, to: deadlineYear + 1 })}
            </h2>
            <p className="m-0 mt-1 text-small text-tile-soft-muted">{t('exchange.round.intro')}</p>

            <ol className="m-0 mt-4 flex list-none flex-col p-0">
                {steps.map(({ key, year, next }, index) => {
                    const now = index === step;
                    return (
                        <li key={key} className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 pb-3.5 last:pb-0">
                            {index < steps.length - 1 && <span className={cn('absolute top-5 bottom-0 left-[9px] w-0.5', index < step ? 'bg-tile-navy' : 'bg-tile-soft-mark')} aria-hidden="true" />}
                            <span
                                className={cn(
                                    'relative grid size-5 place-items-center rounded-full border text-micro font-semibold tabular',
                                    now
                                        ? 'border-tile-yellow bg-tile-yellow text-on-tile-yellow ring-3 ring-tile-yellow/40'
                                        : index < step ? 'border-tile-navy bg-tile-navy text-tile-navy-mark' : 'border-tile-soft-mark bg-panel text-tile-soft-muted',
                                )}
                            >
                                {index < step ? <Check className="size-3" strokeWidth={3.5} aria-hidden="true" /> : index + 1}
                            </span>
                            <div className="min-w-0">
                                <button
                                    type="button"
                                    className="flex w-full items-baseline justify-between gap-2 text-left hover:underline"
                                    aria-expanded={openStep === index}
                                    aria-controls={`exchange-step-${key}`}
                                    onClick={() => setOpenStep((before) => (before === index ? null : index))}
                                >
                                    <strong className="text-body font-medium text-inherit">{t(`exchange.round.steps.${key}.title`)}</strong>
                                    <span className="shrink-0 text-caption text-tile-soft-muted tabular">
                                        {now && <span className="mr-1.5 rounded-[5px] bg-tile-yellow px-1.5 py-px font-semibold text-on-tile-yellow">{t('exchange.round.now')}</span>}
                                        {t(`exchange.round.steps.${key}.when`, { year, next })}
                                    </span>
                                </button>
                                <Collapse open={openStep === index} id={`exchange-step-${key}`}>
                                    <p className="m-0 text-small text-tile-soft-muted">{t(`exchange.round.steps.${key}.text`)}</p>
                                </Collapse>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

/** What it takes, and where to read more. */
function MoreInfo() {
    const { t } = useTranslation();
    const links: [string, string][] = [
        ['procedure', LINKS.procedure],
        ['application', LINKS.application],
        ['preferred', LINKS.preferred],
        ['outside', LINKS.outsideEurope],
        ['contacts', LINKS.contacts],
        ['erasmus_grant', LINKS.erasmusGrant],
        ['exchange_grants', LINKS.exchangeGrants],
        ['go_global', LINKS.goGlobal],
        ['global_e3', LINKS.globalE3],
        ['double_degree', LINKS.doubleDegree],
        ['discord', LINKS.discord],
    ];

    return (
        <div>
            <Fold id="exchange-requirements" title={t('exchange.round.requirements')}>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-small text-fg-secondary marker:text-fg-placeholder">
                    {(['req_master', 'req_bachelor', 'req_grade', 'req_priority'] as const).map((key) => <li key={key}>{t(`exchange.round.${key}`)}</li>)}
                </ul>
            </Fold>
            <Fold id="exchange-links" title={t('exchange.round.links')}>
                <ul className="m-0 flex list-none flex-col gap-2 p-0 text-small">
                    {links.map(([key, href]) => (
                        <li key={key}>
                            <a href={href} target="_blank" rel="noopener noreferrer" className="vtk-link inline-flex items-center gap-1.5">
                                {t(`exchange.round.link.${key}`)}
                                <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                            </a>
                        </li>
                    ))}
                </ul>
                <p className="m-0 mt-3 text-small text-fg-muted">
                    {t('exchange.round.contact')} <span className="font-medium text-fg select-all">{EXCHANGE_EMAIL}</span>
                </p>
            </Fold>
        </div>
    );
}

function RecentReports({ recent }: { recent: ExchangeRecent[] }) {
    const { t } = useTranslation();
    if (recent.length === 0) return null;

    return (
        <section className="mt-12" aria-labelledby="exchange-recent">
            <SectionHeader id="exchange-recent" icon={<MessageSquareQuote />} title={t('exchange.overview.recent')} description={t('exchange.overview.recent_hint')} />
            <div className="grid gap-3 md:grid-cols-3">
                {recent.map((item) => {
                    const Icon = TOPIC_ICONS[item.topic];
                    return (
                        <Link
                            key={item.reportId}
                            href={`/exchange/${item.destination.id}#topic-${item.topic}`}
                            className="flex flex-col gap-2.5 rounded-card border border-border bg-surface px-4 py-3.5 transition-colors hover:border-border-strong hover:bg-surface-hover"
                        >
                            <span className="flex items-center gap-2 text-small text-fg-muted">
                                <Icon className="size-4 text-icon" aria-hidden="true" />
                                {t(`exchange.topics.${item.topic}.name`)}
                            </span>
                            <p className="m-0 line-clamp-4 text-body text-fg-secondary">{item.excerpt}</p>
                            <span className="mt-auto flex items-center justify-between gap-2">
                                <strong className="truncate text-small font-semibold text-fg">{item.destination.name}</strong>
                                <span className="flex shrink-0 gap-1">
                                    <span className="vtk-badge vtk-badge-muted h-[22px]! text-caption! tabular">{shortYear(item.academicYear)}</span>
                                    <ProgramChip code={item.program} />
                                </span>
                            </span>
                        </Link>
                    );
                })}
            </div>
        </section>
    );
}

/** /exchange: the destinations by country, filtered by programme, with the faculty's procedure beside them. */
export default function ErasmusPage() {
    const { t, i18n } = useTranslation();
    const locale = i18n.language;
    const { overview, failed } = useExchangeOverview();
    const [program, setProgram] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [onlyReports, setOnlyReports] = useState(false);
    const [opened, toggle] = useOpenedGroups('erasmus');
    // Someone who searches or filters wants the destinations; otherwise the countries come first, folded.
    const narrowed = query.trim() !== '' || onlyReports;

    // Remembered in this browser; read after the first render so the server's HTML matches.
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setProgram(readSavedProgram());
    }, []);

    const chooseProgram = (code: string | null) => {
        setProgram(code);
        saveProgram(code);
    };

    const groups = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase(locale);
        const shown = (overview?.destinations ?? []).filter((destination) =>
            (!program || offersProgram(destination, program))
            && (!onlyReports || destination.reportCount > 0)
            && (!needle || [destination.name, destination.city, countryName(destination.country, locale)].some((text) => text.toLocaleLowerCase(locale).includes(needle))));

        const byCountry = new Map<string, ExchangeDestination[]>();
        for (const destination of shown) {
            byCountry.set(destination.country, [...(byCountry.get(destination.country) ?? []), destination]);
        }
        const countries = [...byCountry.entries()]
            .map(([code, list]) => ({ code, name: countryName(code, locale), list }))
            .sort((a, b) => a.name.localeCompare(b.name, locale));
        // Europe first; the faculty's own agreements further away get a section of their own.
        const regions = (['europe', 'outside'] as const)
            .map((region) => {
                const list = countries.filter((country) => (country.list[0].scheme === 'bilateral') === (region === 'outside'));
                return { region, countries: list, count: list.reduce((sum, country) => sum + country.list.length, 0) };
            })
            .filter((region) => region.count > 0);
        return { count: shown.length, regions };
    }, [overview, program, onlyReports, query, locale]);

    return (
        <ExchangeShell tab="erasmus" intro={t('exchange.overview.intro')}>
            <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
                <section aria-labelledby="exchange-destinations" className="min-w-0">
                    <SectionHeader
                        id="exchange-destinations"
                        icon={<MapPin />}
                        title={t('exchange.overview.destinations')}
                        description={program
                            ? t('exchange.overview.program_hint', { program: t(`exchange.programs.${program}`) })
                            : t('exchange.overview.choose_program')}
                        action={overview && <span className="text-small text-fg-muted tabular">{t('exchange.overview.count', { count: groups.count })}</span>}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                        <label className="relative flex min-w-0 flex-[2_1_14rem]">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" aria-hidden="true" />
                            <input
                                type="search"
                                className="vtk-input h-8! pl-8! text-small!"
                                placeholder={t('exchange.overview.search')}
                                aria-label={t('exchange.overview.search')}
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                            />
                        </label>
                        <div className="min-w-0 flex-[1_1_10rem]">
                            <Select
                                value={program ?? ''}
                                onChange={(value) => chooseProgram(value || null)}
                                aria-label={t('exchange.overview.program')}
                                placeholder={t('exchange.overview.all_programs')}
                                inputClassName="h-8! text-small!"
                                options={[
                                    { value: '', label: t('exchange.overview.all_programs') },
                                    ...EXCHANGE_PROGRAMS.map((code) => ({ value: code, label: t(`exchange.programs.${code}`), keywords: code })),
                                ]}
                            />
                        </div>
                        <ToggleChip active={onlyReports} onClick={() => setOnlyReports((on) => !on)}>
                            <MessageSquareQuote className={cn('size-3.5', !onlyReports && 'text-icon')} aria-hidden="true" />
                            {t('exchange.overview.only_reports')}
                        </ToggleChip>
                    </div>

                    {failed ? (
                        <p role="alert" className="vtk-empty m-0 mt-5 rounded-card border border-border">{t('exchange.overview.load_failed')}</p>
                    ) : !overview ? (
                        <RowsSkeleton rows={8} className="mt-5" />
                    ) : groups.count === 0 ? (
                        <div className="mt-5 flex flex-col items-center gap-3 rounded-card border border-dashed border-border-strong px-5 py-10 text-center text-body text-fg-muted">
                            {t('exchange.overview.empty')}
                            <button type="button" className="vtk-button vtk-button-sm" onClick={() => { chooseProgram(null); setQuery(''); setOnlyReports(false); }}>
                                {t('exchange.overview.clear')}
                            </button>
                        </div>
                    ) : (
                        <div className="mt-5 flex flex-col gap-7">
                            {groups.regions.map(({ region, countries, count }) => (
                                <section key={region} aria-labelledby={`exchange-region-${region}`}>
                                    <div className="mb-2 flex items-baseline gap-2">
                                        <h3 id={`exchange-region-${region}`} className="m-0 text-body font-semibold text-fg">{t(`exchange.overview.region.${region}`)}</h3>
                                        <span className="text-small text-fg-muted tabular">{count}</span>
                                    </div>
                                    {region === 'outside' && <p className="m-0 mb-2.5 max-w-[68ch] text-small text-fg-muted">{t('exchange.scheme_hint.bilateral')}</p>}
                                    <div className="vtk-list">
                                        {countries.map((country) => {
                                            const open = narrowed || opened.has(country.code);
                                            return (
                                                <FoldGroup
                                                    key={country.code}
                                                    id={`exchange-country-${country.code}`}
                                                    level={4}
                                                    title={country.name}
                                                    // Many countries have one or two, so the names save opening them.
                                                    detail={open ? undefined : country.list.map((destination) => destination.name).join(', ')}
                                                    count={country.list.length}
                                                    open={open}
                                                    onToggle={narrowed ? undefined : () => toggle(country.code)}
                                                >
                                                    {country.list[0].scheme === 'semp' && (
                                                        <p className="m-0 border-b border-border px-4 py-2.5 text-small text-fg-muted">{t('exchange.scheme_hint.semp')}</p>
                                                    )}
                                                    <ul className="m-0 list-none p-0">
                                                        {country.list.map((destination) => <DestinationRow key={destination.id} destination={destination} program={program} />)}
                                                    </ul>
                                                </FoldGroup>
                                            );
                                        })}
                                    </div>
                                </section>
                            ))}
                        </div>
                    )}
                </section>

                <aside className="flex flex-col gap-3 lg:sticky lg:top-[72px]">
                    <ApplicationRound />
                    <MoreInfo />
                </aside>
            </div>

            {overview && <RecentReports recent={overview.recent} />}
        </ExchangeShell>
    );
}
