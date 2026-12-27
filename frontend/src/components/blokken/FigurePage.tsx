'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { Check, RotateCw } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { fetchStudyShop, messageFor, updateStudyShop, useBlokResource } from './api';
import { Card, Coins, Hint, Pixel, Segments } from './Art';
import { useBlokken } from './BlokkenShell';
import { shopErrorText } from './groups';
import { EXTRA_PLACE, LABELS, choicesOf, cleanLook, owns, priceOf, toBuy, toggleExtra, type LookPrice } from './lib/avatar/catalog';
import { lookKey, useFigureImage } from './lib/avatar/render';
import { EYES, HAIR, SKINS, type FigurePart } from './lib/avatar/voxel';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { STUDY_AVATAR_FIGURE, STUDY_LOOK_DEFAULT, studyLookBase, studyLookVariants, type AppStudyLook, type AppStudyLookPart, type AppStudyShop } from './lib/vtkContract';

type Tab = 'lichaam' | 'gezicht' | 'haar' | 'kleren' | 'hoofd' | 'extra';
const TABS = (): { value: Tab; label: string }[] => [
    { value: 'lichaam', label: t('Lichaam', 'Body') },
    { value: 'gezicht', label: t('Gezicht', 'Face') },
    { value: 'haar', label: t('Haar', 'Hair') },
    { value: 'kleren', label: t('Kleren', 'Clothes') },
    { value: 'hoofd', label: t('Hoofd', 'Head') },
    { value: 'extra', label: t("Extra's", 'Extras') },
];

/** What a tile of each part shows: the head straight from the front, or a piece of the slanted figure. */
const PREVIEW: Record<AppStudyLookPart, FigurePart> = {
    hair: 'hoofd',
    hairColor: 'hoofd',
    eyes: 'hoofd',
    beard: 'hoofd',
    glasses: 'hoofd',
    head: 'hoofd',
    top: 'boven',
    bottom: 'onder',
    shoes: 'voeten',
    extras: 'figuur',
};

/**
 * Which extras stand together, by their place (`EXTRA_PLACE`). What sits in the face stands under Face and
 * shows the head from the front; the rest stands under Extras (December 2026, when more than a hundred were
 * added). A place that is not listed here comes under "More", so no extra ever falls out of the picker.
 */
const at =
    (...places: string[]) =>
    (name: string) =>
        places.includes(EXTRA_PLACE[name] ?? '');
const ON_EYES = at('ogen');
const ON_EARS = at('oren', 'oorvorm');
const ON_NOSE = at('neus', 'neusvorm');
const ON_MOUTH = at('mond');
const ON_FACE = at('gezicht');
const IN_HANDS = at('rechts', 'links');
const ON_NECK = at('hals', 'lint');
const ON_BACK = at('rug', 'schouder');
const GROUPED = ['ogen', 'oren', 'oorvorm', 'neus', 'neusvorm', 'mond', 'gezicht', 'rechts', 'links', 'hals', 'lint', 'rug', 'schouder'];
const ELSEWHERE = (name: string) => !GROUPED.includes(EXTRA_PLACE[name] ?? '');

/**
 * Making your figure: yourself as a block figure, in the style of the city. Body and face are free; what
 * stands out you buy with bricks. You see everything on at once, also what you do not have yet, and only
 * on saving you pay what is new. The figure replaces your photo on the leaderboard if you choose so, and
 * always stands in the group photo of your groups. Drawn in the browser by the same code as in the app.
 * Ported from `figuur.tsx` in vtk-app.
 */
export default function FigurePage() {
    const { reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const resource = useBlokResource('winkel', fetchStudyShop);
    const shop = resource.data;
    const [draft, setDraft] = useState<AppStudyLook | null>(null);
    const [tab, setTab] = useState<Tab>('lichaam');
    const [busy, setBusy] = useState(false);

    if (!shop) {
        return (
            <Card>
                {resource.error ? (
                    <div className="grid justify-items-center gap-3 py-4">
                        <p className="m-0 text-body text-fg-muted">{messageFor(resource.error)}</p>
                        <button type="button" className="vtk-button" onClick={() => void resource.reload()}>
                            {t('Opnieuw proberen', 'Try again')}
                        </button>
                    </div>
                ) : (
                    <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Je figuur ophalen...', 'Loading your figure...')}</p>
                )}
            </Card>
        );
    }

    const labels = LABELS();
    const saved = shop.look ? cleanLook(shop.look) : null;
    const look = draft ?? saved ?? STUDY_LOOK_DEFAULT;
    const changed = !saved || lookKey(look) !== lookKey(saved);
    const { items, total } = toBuy(shop, look);
    const short = total - shop.coins;
    const wearing = shop.avatar === STUDY_AVATAR_FIGURE;
    const set = (change: Partial<AppStudyLook>) => setDraft({ ...look, ...change });

    const save = async () => {
        setBusy(true);
        try {
            if (items.length > 0) resource.set(await updateStudyShop({ buy: items }));
            const next = await updateStudyShop({ look });
            // Whoever saves a figure for the first time wears it at once; after that you choose.
            resource.set(!saved && next.avatar === null ? await updateStudyShop({ avatar: STUDY_AVATAR_FIGURE }) : next);
            setDraft(null);
            void reloadOverview();
        } catch (error) {
            showToast(shopErrorText(error), 'error');
        } finally {
            setBusy(false);
        }
    };
    const wear = async (on: boolean) => {
        setBusy(true);
        try {
            resource.set(await updateStudyShop({ avatar: on ? STUDY_AVATAR_FIGURE : null }));
            void reloadOverview();
        } catch (error) {
            showToast(shopErrorText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const tiles = (part: AppStudyLookPart, current: string | null, pick: (name: string | null) => void, none?: string) => (
        <Tiles part={part} look={look} shop={shop} current={current} onPick={pick} none={none} />
    );
    const extraChoices = choicesOf('extras', shop);
    const setExtra = (extra: string | null) => {
        if (extra) set({ extras: toggleExtra(look.extras, extra) });
    };
    /** The extras in one place; `face` shows them on the head from the front instead of the whole figure. */
    const extras = (only: (name: string) => boolean, face = false) => (
        <Tiles part="extras" look={look} shop={shop} current={null} selected={look.extras} onPick={setExtra} only={only} preview={face ? 'hoofd' : undefined} />
    );
    /** A group of extras, or nothing when there is nothing to choose in that place. */
    const extraGroup = (title: string, only: (name: string) => boolean, face = false, hint?: string) =>
        extraChoices.some(only) ? (
            <Group title={title} hint={hint}>
                {extras(only, face)}
            </Group>
        ) : null;

    return (
        <div className="grid gap-5 pb-24 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start">
            <div className="grid gap-3 md:sticky md:top-4">
                <div className="flex items-center justify-between gap-3">
                    <h1 className="vtk-page-title m-0">{t('Je figuur', 'Your figure')}</h1>
                    <Coins amount={shop.coins} size={28} />
                </div>
                <Stage look={look} />
                {saved ? (
                    <div className="flex items-center gap-3">
                        <p className="m-0 flex-1 text-body text-fg">
                            {wearing
                                ? t('Je figuur staat in de ranglijst in de plaats van je foto.', 'Your figure replaces your photo on the leaderboard.')
                                : t('In de ranglijst staat nu je foto of je avatar.', 'The leaderboard now shows your photo or avatar.')}
                        </p>
                        <button type="button" className="vtk-button shrink-0" disabled={busy} onClick={() => void wear(!wearing)}>
                            {wearing ? t('Toon mijn foto', 'Show my photo') : t('Gebruik figuur', 'Use figure')}
                        </button>
                    </div>
                ) : null}
                <Hint>{t('Je figuur staat ook op de groepsfoto van elke groep waar je in zit.', 'Your figure is also in the group photo of every group you are in.')}</Hint>
            </div>

            <div className="grid gap-5">
                <div role="tablist" aria-label={t('Onderdelen', 'Parts')} className="flex gap-1.5 overflow-x-auto pb-1">
                    {TABS().map((option) => {
                        const on = option.value === tab;
                        return (
                            <button
                                key={option.value}
                                type="button"
                                role="tab"
                                aria-selected={on}
                                onClick={() => setTab(option.value)}
                                className={cn('h-10 shrink-0 rounded-full px-4 text-small font-semibold', on ? 'bg-primary text-on-primary' : 'bg-surface-muted text-fg-secondary hover:bg-surface-hover')}
                            >
                                {option.label}
                            </button>
                        );
                    })}
                </div>

                {tab === 'lichaam' ? (
                    <>
                        <Group title={t('Lichaam', 'Body')}>
                            <Segments
                                value={look.body}
                                options={[
                                    { value: 'man', label: t('Man', 'Man') },
                                    { value: 'vrouw', label: t('Vrouw', 'Woman') },
                                    { value: 'neutraal', label: t('Neutraal', 'Neutral') },
                                ]}
                                onChange={(body) => set({ body })}
                            />
                        </Group>
                        <Group title={t('Huidskleur', 'Skin tone')}>
                            <Swatches
                                colors={SKINS.map((color, index) => ({ key: String(index), color, label: t(`Huidskleur ${index + 1}`, `Skin tone ${index + 1}`) }))}
                                current={String(look.skin)}
                                onPick={(key) => set({ skin: Number(key) })}
                            />
                        </Group>
                        <Group title={t('Lengte', 'Height')}>
                            <Steps value={look.height} labels={[t('Klein', 'Short'), t('Gemiddeld', 'Average'), t('Groot', 'Tall'), t('Heel groot', 'Very tall')]} onChange={(height) => set({ height })} />
                        </Group>
                        <Group title={t('Postuur', 'Build')}>
                            <Steps value={look.build} labels={[t('Tenger', 'Slim'), t('Gewoon', 'Regular'), t('Stevig', 'Sturdy'), t('Fors', 'Broad')]} onChange={(build) => set({ build })} />
                        </Group>
                        <Group title={t('Spieren', 'Muscles')}>
                            <Steps value={look.muscles} labels={[t('Gewoon', 'Regular'), t('Sportief', 'Athletic'), t('Gespierd', 'Muscular')]} onChange={(muscles) => set({ muscles })} />
                        </Group>
                    </>
                ) : null}

                {tab === 'gezicht' ? (
                    <>
                        <Group title={t('Ogen', 'Eyes')}>
                            <Swatches colors={choicesOf('eyes', shop).map((key) => ({ key, color: EYES[key], label: labels.eyes[key].name }))} current={look.eyes} onPick={(eyes) => set({ eyes })} />
                            {extras(ON_EYES, true)}
                        </Group>
                        <Group title={t('Wenkbrauwen', 'Eyebrows')}>
                            <Steps value={look.brows} labels={[t('Dun', 'Thin'), t('Gewoon', 'Regular'), t('Dik', 'Thick')]} onChange={(brows) => set({ brows })} />
                        </Group>
                        <Group title={t('Neus', 'Nose')}>
                            <Steps value={look.nose} labels={[t('Klein', 'Small'), t('Gewoon', 'Regular'), t('Groot', 'Large')]} onChange={(nose) => set({ nose })} />
                            {extras(ON_NOSE, true)}
                        </Group>
                        <Group title={t('Mond', 'Mouth')}>
                            <Steps value={look.mouth} labels={[t('Neutraal', 'Neutral'), t('Glimlach', 'Smile'), t('Lach', 'Grin')]} onChange={(mouth) => set({ mouth })} />
                            {extras(ON_MOUTH, true)}
                        </Group>
                        <Group title={t('Kin', 'Chin')}>
                            <Steps value={look.jaw} labels={[t('Smal', 'Narrow'), t('Gewoon', 'Regular'), t('Hoekig', 'Square')]} onChange={(jaw) => set({ jaw })} />
                        </Group>
                        <Group title={t('Sproeten', 'Freckles')}>
                            <Steps value={look.freckles} labels={[t('Geen', 'None'), t('Wat', 'Some'), t('Veel', 'Lots')]} onChange={(freckles) => set({ freckles })} />
                        </Group>
                        {extraGroup(t('Oren', 'Ears'), ON_EARS, true)}
                        {extraGroup(t('Gezichtsverf', 'Face paint'), ON_FACE, true)}
                        <Group title={t('Bril', 'Glasses')}>{tiles('glasses', look.glasses, (glasses) => set({ glasses }), t('Geen bril', 'No glasses'))}</Group>
                        <Group title={t('Baard', 'Beard')}>{tiles('beard', look.beard, (beard) => set({ beard }), t('Geen baard', 'No beard'))}</Group>
                    </>
                ) : null}

                {tab === 'haar' ? (
                    <>
                        <Group title={t('Haarkleur', 'Hair colour')}>
                            <Swatches
                                colors={choicesOf('hairColor', shop).map((key) => ({
                                    key,
                                    color: HAIR[key],
                                    label: labels.hairColor[key].name,
                                    price: owns(shop, 'hairColor', key) ? undefined : (priceOf('hairColor', key) as number),
                                }))}
                                current={look.hairColor}
                                onPick={(hairColor) => set({ hairColor })}
                            />
                        </Group>
                        <Group title={t('Kapsel', 'Hairstyle')}>{tiles('hair', look.hair, (hair) => set({ hair: hair ?? 'kort' }))}</Group>
                    </>
                ) : null}

                {tab === 'kleren' ? (
                    <>
                        <Group title={t('Bovenstuk', 'Top')}>{tiles('top', look.top, (top) => set({ top: top ?? 'tshirt_wit' }))}</Group>
                        <Group title={t('Broek', 'Trousers')}>{tiles('bottom', look.bottom, (bottom) => set({ bottom: bottom ?? 'jeans' }))}</Group>
                        <Group title={t('Schoenen', 'Shoes')}>{tiles('shoes', look.shoes, (shoes) => set({ shoes: shoes ?? 'wit' }))}</Group>
                    </>
                ) : null}

                {tab === 'hoofd' ? <Group title={t('Op je hoofd', 'On your head')}>{tiles('head', look.head, (headwear) => set({ head: headwear }), t('Niets', 'Nothing'))}</Group> : null}

                {tab === 'extra' ? (
                    <>
                        {extraGroup(t('In je handen', 'In your hands'), IN_HANDS, false, t('Eén ding per hand.', 'One thing per hand.'))}
                        {extraGroup(t('Om je hals', 'Around your neck'), ON_NECK, false, t('Eén ding tegelijk.', 'One at a time.'))}
                        {extraGroup(t('Op je rug en schouder', 'On your back and shoulder'), ON_BACK)}
                        {extraGroup(t('Nog meer', 'More'), ELSEWHERE)}
                    </>
                ) : null}
            </div>

            {changed ? (
                <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
                    <div className="vtk-panel flex w-full max-w-xl items-center gap-4 py-3 pr-3 pl-5 shadow-dialog">
                        <div className="grid min-w-0 flex-1">
                            {total > 0 ? <Coins amount={total} size={24} /> : <span className="text-body font-semibold text-fg">{t('Alles is van jou', 'You own all of it')}</span>}
                            {short > 0 ? (
                                <Hint>{t(`Nog ${short} bakstenen te gaan`, `${short} bricks to go`)}</Hint>
                            ) : draft ? (
                                <button type="button" className="justify-self-start text-small font-semibold text-page-title underline" onClick={() => setDraft(null)}>
                                    {t('Terugzetten', 'Reset')}
                                </button>
                            ) : null}
                        </div>
                        <button type="button" className="vtk-button vtk-button-primary min-w-36" disabled={busy || short > 0} onClick={() => void save()}>
                            {total > 0 ? t('Kopen en bewaren', 'Buy and save') : t('Bewaren', 'Save')}
                        </button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

/** The figure large, slanted or straight from the front, and to turn around. */
function Stage({ look }: { look: AppStudyLook }) {
    const [view, setView] = useState<'figuur' | 'portret'>('figuur');
    const [turns, setTurns] = useState(0);
    const image = useFigureImage(look, view, 4, view === 'figuur' ? turns : 0, true);
    const box = 380;
    const tall = box * 0.86;
    let size = { width: 0, height: 0 };
    if (image) {
        const fit = Math.min((box - 48) / image.w, (tall - 24) / image.h);
        size = { width: image.w * fit, height: image.h * fit };
    }
    return (
        <div className="vtk-panel grid gap-2 p-3">
            <div className="flex items-center justify-center rounded-xl" style={{ height: tall, background: PIXEL.tiles.sky }}>
                {image ? <Pixel src={image.uri} alt={t('Je figuur', 'Your figure')} style={size} /> : null}
            </div>
            <div className="flex items-center gap-2">
                <Segments
                    label={t('Weergave', 'View')}
                    value={view}
                    options={[
                        { value: 'figuur', label: t('Figuur', 'Figure') },
                        { value: 'portret', label: t('Portret', 'Portrait') },
                    ]}
                    onChange={setView}
                    className="flex-1"
                />
                {view === 'figuur' ? (
                    <button type="button" aria-label={t('Draaien', 'Turn around')} title={t('Draaien', 'Turn around')} onClick={() => setTurns((n) => (n + 1) % 4)} className="vtk-icon-button size-11!">
                        <RotateCw className="size-5" />
                    </button>
                ) : null}
            </div>
        </div>
    );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
    return (
        <section className="grid gap-2">
            <h2 className="vtk-label m-0">{title}</h2>
            {hint ? <Hint>{hint}</Hint> : null}
            {children}
        </section>
    );
}

function Steps({ value, labels, onChange }: { value: number; labels: string[]; onChange: (next: number) => void }) {
    return <Segments value={String(value)} options={labels.map((label, index) => ({ value: String(index), label }))} onChange={(next) => onChange(Number(next))} />;
}

function Swatches({ colors, current, onPick }: { colors: { key: string; color: string; label: string; price?: number }[]; current: string; onPick: (key: string) => void }) {
    return (
        <div className="flex flex-wrap gap-2">
            {colors.map((entry) => {
                const on = entry.key === current;
                return (
                    <button
                        key={entry.key}
                        type="button"
                        aria-label={entry.price ? `${entry.label}, ${entry.price} ${t('bakstenen', 'bricks')}` : entry.label}
                        aria-pressed={on}
                        title={entry.label}
                        onClick={() => onPick(entry.key)}
                        className={cn('relative flex size-[46px] items-center rounded-full border-2 p-[3px]', on ? 'border-page-title' : 'border-transparent')}
                    >
                        <span className="block size-full rounded-full border border-border" style={{ background: entry.color }} />
                        {entry.price ? <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-md bg-surface px-1 text-[10px] font-semibold text-fg">{entry.price}</span> : null}
                    </button>
                );
            })}
        </div>
    );
}

/** Tiles with each piece of a part on your figure; what you do not have shows its price. */
function Tiles({
    part,
    look,
    shop,
    current,
    selected,
    onPick,
    none,
    only,
    preview = PREVIEW[part],
}: {
    part: AppStudyLookPart;
    look: AppStudyLook;
    shop: AppStudyShop;
    current: string | null;
    /** For the extras: everything that is on. */
    selected?: string[];
    onPick: (name: string | null) => void;
    /** A tile to leave this part empty, with this name. */
    none?: string;
    /** Only these pieces. */
    only?: (name: string) => boolean;
    /** Which piece of the figure a tile shows, when not the one of the part. */
    preview?: FigurePart;
}) {
    const labels = LABELS();
    const names = choicesOf(part, shop).filter((name) => !only || only(name));
    if (names.length === 0 && !none) return null;
    // When you wear a piece with more versions, those stand under the row of its tile.
    const worn = current === null ? null : studyLookBase(part, current);
    const versions = worn === null ? [] : studyLookVariants(part, worn);
    return (
        <div className="grid grid-flow-row-dense grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
            {none ? <Tile part={part} look={look} name={null} label={none} on={current === null} preview={preview} onClick={() => onPick(null)} /> : null}
            {names.map((name) => {
                const on = selected ? selected.includes(name) : worn === name;
                // The tile of what you wear shows the version you chose.
                const shown = on && current !== null ? current : name;
                return (
                    <Fragment key={name}>
                        <Tile
                            part={part}
                            look={look}
                            name={shown}
                            label={labels[part][name].name}
                            hint={labels[part][name].hint}
                            price={owns(shop, part, name) ? undefined : priceOf(part, name)}
                            on={on}
                            preview={studyLookVariants(part, name).length > 1 ? 'figuur' : preview}
                            onClick={() => onPick(shown)}
                        />
                        {worn === name && current !== null && versions.length > 1 ? <Versions part={part} look={look} names={versions} current={current} onPick={onPick} /> : null}
                    </Fragment>
                );
            })}
        </div>
    );
}

/** The versions of a piece you wear (`STUDY_LOOK_VARIANTS`), like the panda in the shop. */
function Versions({ part, look, names, current, onPick }: { part: AppStudyLookPart; look: AppStudyLook; names: string[]; current: string; onPick: (name: string) => void }) {
    return (
        <div className="col-span-full grid gap-2 rounded-2xl border border-border bg-surface p-3">
            <Hint>{t(`${names.length} versies in één: je kiest zelf welke je draagt.`, `${names.length} versions in one: you choose which one you wear.`)}</Hint>
            <div role="radiogroup" className="grid grid-cols-3 gap-2">
                {names.map((name) => (
                    <Version key={name} part={part} look={look} name={name} on={name === current} onClick={() => onPick(name)} />
                ))}
            </div>
        </div>
    );
}

function Version({ part, look, name, on, onClick }: { part: AppStudyLookPart; look: AppStudyLook; name: string; on: boolean; onClick: () => void }) {
    const image = useFigureImage({ ...look, [part]: name }, 'figuur', 3);
    const labels = LABELS()[part][name];
    const height = 104;
    const fit = image ? Math.min(92 / image.w, (height - 12) / image.h) : 0;
    return (
        <button
            type="button"
            role="radio"
            aria-checked={on}
            onClick={onClick}
            className={cn('flex flex-col items-center gap-1 rounded-2xl border-2 bg-surface p-1.5 transition-colors', on ? 'border-page-title' : 'border-border hover:border-border-strong')}
        >
            <span className="flex w-full items-center justify-center rounded-lg" style={{ height, background: PIXEL.tiles.sky }}>
                {image ? <Pixel src={image.uri} style={{ width: image.w * fit, height: image.h * fit }} /> : null}
            </span>
            <span className="line-clamp-2 text-center text-caption font-semibold text-fg">{labels?.version ?? labels?.name ?? name}</span>
        </button>
    );
}

function Tile({
    part,
    look,
    name,
    label,
    hint,
    price,
    on,
    preview,
    onClick,
}: {
    part: AppStudyLookPart;
    look: AppStudyLook;
    name: string | null;
    label: string;
    hint?: string;
    price?: LookPrice;
    on: boolean;
    preview: FigurePart;
    onClick: () => void;
}) {
    // The tile shows you with this piece on. With a hairstyle without a hat, or you do not see it.
    const variant: AppStudyLook =
        part === 'extras'
            ? { ...look, extras: name ? toggleExtra(look.extras.includes(name) ? look.extras.filter((extra) => extra !== name) : look.extras, name) : look.extras }
            : { ...look, [part]: name, ...(part === 'hair' ? { head: null } : {}) };
    const image = useFigureImage(variant, preview, 3);
    const inner = 96;
    let imageSize = { width: 0, height: 0 };
    if (image) {
        const fit = Math.min(inner / image.w, (inner * 0.86) / image.h);
        imageSize = { width: image.w * fit, height: image.h * fit };
    }
    return (
        <button
            type="button"
            aria-label={[label, hint, typeof price === 'number' ? `${price} ${t('bakstenen', 'bricks')}` : null].filter(Boolean).join(', ')}
            aria-pressed={on}
            onClick={onClick}
            className={cn('flex flex-col items-center gap-1 rounded-2xl border-2 bg-surface p-2 transition-colors', on ? 'border-page-title' : 'border-border hover:border-border-strong')}
        >
            <span className="relative flex w-full items-center justify-center rounded-lg" style={{ height: inner * 0.9, background: PIXEL.tiles.sky }}>
                {name !== null && image ? <Pixel src={image.uri} style={imageSize} /> : null}
                {on ? (
                    <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-on-primary">
                        <Check className="size-3" strokeWidth={3} />
                    </span>
                ) : null}
            </span>
            <span className="line-clamp-2 text-center text-caption font-semibold text-fg">{label}</span>
            {hint ? <span className="w-full truncate text-center text-[11px] text-fg-muted">{hint}</span> : null}
            {price === 'praesidium' ? (
                <span className="text-[11px] text-fg-muted">{t('Praesidium', 'Praesidium')}</span>
            ) : typeof price === 'number' && price > 0 ? (
                <Coins amount={price} size={16} />
            ) : null}
        </button>
    );
}
