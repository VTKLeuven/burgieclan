'use client';

import { useToast } from '@/components/ui/Toast';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { buyStudyFreeDay, setStudyGoal } from './api';
import { Card, Choices, Coins, Hint, ProgressBar, Sheet } from './Art';
import { shopErrorText } from './groups';
import { addDays, formatSpan, shortDay, t, todayInLeuven } from './lib/lang';
import { STUDY_FREE_DAY_PRICE, type AppStudyOverview } from './lib/vtkContract';

/** How far your goals are, at the top of Statistics, with your streak and the sheet to change them. Ported from `DoelenKaart.tsx` in vtk-app. */
export function GoalsCard({ overview, onChange }: { overview: AppStudyOverview; onChange: (next: AppStudyOverview) => void }) {
    const [open, setOpen] = useState(false);
    const { streak } = overview;
    return (
        <Card>
            <div className="grid gap-3 md:grid-cols-2 md:gap-6">
                <Goal label={t('Doel vandaag', 'Goal today')} seconds={overview.todaySeconds} minutes={overview.dailyGoalMinutes} />
                {overview.weeklyGoalMinutes ? <Goal label={t('Doel deze week', 'Goal this week')} seconds={overview.weekSeconds} minutes={overview.weeklyGoalMinutes} /> : null}
            </div>
            <button type="button" onClick={() => setOpen(true)} className="mt-2 -mb-2 flex min-h-12 w-full items-center gap-2 text-left">
                <span className="flex-1 text-body font-semibold text-fg">{t('Doelen en vrije dagen', 'Goals and days off')}</span>
                {streak > 0 ? <span className="text-small text-fg-muted">{streak === 1 ? t('1 dag op rij', '1 day streak') : t(`${streak} dagen op rij`, `${streak} day streak`)}</span> : null}
                <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
            </button>
            <Goals open={open} overview={overview} onChange={onChange} onClose={() => setOpen(false)} />
        </Card>
    );
}

function Goal({ label, seconds, minutes }: { label: string; seconds: number; minutes: number }) {
    const goal = formatSpan(minutes * 60);
    return (
        <div className="grid gap-1.5">
            <div className="flex justify-between gap-3">
                <span className="text-small font-semibold text-fg">{label}</span>
                <span className="text-small text-fg-muted">{seconds >= minutes * 60 ? t('Gehaald', 'Reached') : t(`${formatSpan(seconds)} van ${goal}`, `${formatSpan(seconds)} of ${goal}`)}</span>
            </div>
            <ProgressBar share={seconds / (minutes * 60)} />
        </div>
    );
}

const DAILY = [30, 60, 120, 180, 240, 360, 480];
const WEEKLY = [null, 300, 600, 900, 1200, 1500, 1800, 2400];

/** Your daily goal, your weekly goal, and a day off so your streak stays. */
function Goals({ open, overview, onChange, onClose }: { open: boolean; overview: AppStudyOverview; onChange: (next: AppStudyOverview) => void; onClose: () => void }) {
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const today = todayInLeuven();
    const free = overview.freeDays ?? [];
    const days = [-1, 0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(today, offset)).filter((day) => !free.includes(day));
    const [day, setDay] = useState<string | null>(null);

    const run = async (action: () => Promise<AppStudyOverview>) => {
        setBusy(true);
        try {
            onChange(await action());
            return true;
        } catch (error) {
            showToast(shopErrorText(error), 'error');
            return false;
        } finally {
            setBusy(false);
        }
    };

    return (
        <Sheet open={open} title={t('Je doelen', 'Your goals')} onClose={onClose}>
            <p className="vtk-label m-0">{t('Per dag', 'Per day')}</p>
            <Choices
                value={overview.dailyGoalMinutes}
                options={DAILY.map((minutes) => ({ value: minutes, label: formatSpan(minutes * 60) }))}
                disabled={busy}
                onChange={(dailyGoalMinutes) => void run(() => setStudyGoal({ dailyGoalMinutes }))}
            />
            <Hint>{t('Elke dag dat je dit haalt, telt voor je reeks.', 'Every day you reach this counts towards your streak.')}</Hint>

            {overview.weeklyGoalMinutes === undefined ? null : (
                <>
                    <p className="vtk-label m-0 mt-2">{t('Per week', 'Per week')}</p>
                    <Choices
                        value={overview.weeklyGoalMinutes}
                        options={WEEKLY.map((minutes) => ({ value: minutes, label: minutes === null ? t('Geen', 'None') : formatSpan(minutes * 60) }))}
                        disabled={busy}
                        onChange={(weeklyGoalMinutes) => void run(() => setStudyGoal({ weeklyGoalMinutes }))}
                    />
                </>
            )}

            {overview.coins === undefined ? null : (
                <>
                    <div className="mt-2 flex items-center justify-between">
                        <p className="vtk-label m-0">{t('Vrije dag', 'Day off')}</p>
                        <Coins amount={overview.coins} />
                    </div>
                    <Hint>
                        {t(
                            `Een vrije dag breekt je reeks niet. Ze kost ${STUDY_FREE_DAY_PRICE} bakstenen, en je kan er één per week nemen.`,
                            `A day off does not break your streak. It costs ${STUDY_FREE_DAY_PRICE} bricks, and you can take one per week.`,
                        )}
                        {free.length > 0 ? t(` Al genomen: ${free.map(shortDay).join(', ')}.`, ` Already taken: ${free.map(shortDay).join(', ')}.`) : ''}
                    </Hint>
                    <Choices<string | null>
                        value={day}
                        options={days.map((item) => ({
                            value: item,
                            label: item === today ? t('Vandaag', 'Today') : item < today ? t('Gisteren', 'Yesterday') : shortDay(item),
                        }))}
                        disabled={busy}
                        onChange={setDay}
                    />
                    <div className="flex justify-end">
                        <button
                            type="button"
                            className="vtk-button vtk-button-primary"
                            disabled={busy || !day || overview.coins < STUDY_FREE_DAY_PRICE}
                            onClick={() => day && void run(() => buyStudyFreeDay(day)).then((ok) => ok && setDay(null))}
                        >
                            {overview.coins < STUDY_FREE_DAY_PRICE
                                ? t(`Nog ${STUDY_FREE_DAY_PRICE - overview.coins} bakstenen te gaan`, `${STUDY_FREE_DAY_PRICE - overview.coins} bricks to go`)
                                : t(`Nemen voor ${STUDY_FREE_DAY_PRICE} bakstenen`, `Take for ${STUDY_FREE_DAY_PRICE} bricks`)}
                        </button>
                    </div>
                </>
            )}
        </Sheet>
    );
}
