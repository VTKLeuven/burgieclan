"use client";

import Link from "@/components/ui/Link";
import { useToast } from "@/components/ui/Toast";
import { isErrorResponse } from "@/hooks/useApi";
import { cn } from "@/lib/utils";
import { convertToStudyPlanner } from "@/utils/convertToEntity";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  PencilLine,
  Plus,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BlokError,
  copyExams,
  fetchStudyGroupExams,
  messageFor,
  setShareExams,
  useBlokResource,
  wishExamLuck,
} from "./api";
import {
  Card,
  CardTitle,
  Hint,
  MemberAvatar,
  SectionHeading,
  Sheet,
} from "./Art";
import { InfoButton } from "./Birds";
import { fetchPlannerOnce } from "./Subjects";
import {
  addDays,
  brusselsInstant,
  intlLocale,
  shortDay,
  t,
  todayInLeuven,
} from "./lib/lang";
import {
  STUDY_EXAM_MESSAGE_MAX,
  type AppStudyExam,
  type AppStudyGroup,
  type AppStudyMemberState,
} from "./lib/vtkContract";

/**
 * Exams in Samen blokken (December 2026), the port of `BlokExamens.tsx` and `src/exams.ts` in the
 * app: an exam calendar per group, with "Succes 🍀" in one click or a message of your own at every
 * exam, and your next exam on Blokken. What may (who, until when, how often) is decided by vtk.be
 * (`lib/app-api/studyExams.ts`).
 *
 * As a real calendar (designs 1, 11 and 13 on https://claude.ai/artifact/3kkSJ9QvqDKwiKHxFRUU77):
 * a normal group has Month (the month as in a phone calendar, a dot per exam in the colour of who,
 * and the chosen day below) or Week (a week strip with the whole week below as an agenda), chosen in
 * the heading and kept in the browser. The praesidium group has only the month, with how many exams
 * per day, Everyone (by default) or My post in the heading; a click opens that day per post, your own first.
 *
 * The clover is the only emoji in Blokken, asked for explicitly.
 */

/** The block view of the study planner, where you fill in your exams. */
const PLANNER_BLOCK = "/planner?view=block";
/** The colours of the courses in the app's block calendar (`COURSE_COLORS`), one per person. */
const PERSON_COLORS = [
  "#2477c9",
  "#129278",
  "#6b5fd6",
  "#b98900",
  "#0e8fb3",
  "#3e9a45",
  "#33478f",
  "#9b4fb0",
];

type PlannerExam = {
  id: string;
  subject: string;
  subjectLabel: string;
  date: string;
  time: string | null;
};

// -----------------------------------------------------------------------------
// Small helpers, as in `src/exams.ts` of the app
// -----------------------------------------------------------------------------

function examStarted(
  exam: { date: string; time: string | null },
  today: string,
  now = new Date(),
): boolean {
  if (exam.date !== today) return exam.date < today;
  if (!exam.time) return false;
  const [hour, minute] = exam.time.split(":").map(Number);
  return (
    now.getTime() >= brusselsInstant(exam.date, hour * 60 + minute).getTime()
  );
}

const shortTime = (time: string) => time.replace(/^0(\d)/, "$1");

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) /
      86_400_000,
  );
}

function mondayOf(date: string): string {
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -weekday);
}

function dayLabel(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return t("Vandaag", "Today");
  if (days === 1) return t("Morgen", "Tomorrow");
  if (days === -1) return t("Gisteren", "Yesterday");
  return shortDay(date);
}

const examLine = (exam: { subject: string; time: string | null }) =>
  exam.time ? `${exam.subject}, ${shortTime(exam.time)}` : exam.subject;

function examWhen(
  exam: { date: string; time: string | null },
  today: string,
): string {
  const day = dayLabel(exam.date, today).toLowerCase();
  return exam.time
    ? t(
        `${day} om ${shortTime(exam.time)}`,
        `${day} at ${shortTime(exam.time)}`,
      )
    : day;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const postsOf = (member: AppStudyMemberState | undefined) =>
  member?.post ? member.post.split(" · ") : [];
const nameOf = (member: AppStudyMemberState | undefined) =>
  !member
    ? t("Iemand", "Someone")
    : member.isYou
      ? t("Jij", "You")
      : firstName(member.name);

function wishProblem(error: unknown): string {
  const code = error instanceof BlokError ? error.code : null;
  if (code === "EXAM_OVER")
    return t("Dat examen is al begonnen.", "That exam has already started.");
  if (code === "ALREADY_WISHED")
    return t(
      "Je wenste al succes voor dit examen.",
      "You already wished luck for this exam.",
    );
  if (code === "NOT_FOUND")
    return t(
      "Dat examen staat niet meer in de groep.",
      "That exam is no longer in the group.",
    );
  return messageFor(error);
}

const SUGGESTIONS = () => [
  t("Succes! 🍀", "Good luck! 🍀"),
  t("Je kan dit", "You got this"),
  t("Smijt ze plat", "Crush it"),
  t("Achteraf een pint?", "A drink afterwards?"),
];

// -----------------------------------------------------------------------------
// Blokken: your next exam
// -----------------------------------------------------------------------------

/**
 * Your exams from the block planner, and passed on to vtk.be so your group sees them: in the app
 * the planning goes through vtk.be, here it does not. `null` while loading or without a planner.
 */
export function useMyExams(): PlannerExam[] | null {
  const [exams, setExams] = useState<PlannerExam[] | null>(null);
  useEffect(() => {
    let live = true;
    fetchPlannerOnce().then(
      (result: unknown) => {
        if (!live || !result || isErrorResponse(result)) return;
        const list = convertToStudyPlanner(result).block.exams.map(
          ({ id, subject, subjectLabel, date, time }) => ({
            id,
            subject,
            subjectLabel,
            date,
            time,
          }),
        );
        setExams(list);
        // Best effort: without it the group sees them at the next visit of the app.
        copyExams(list).catch(() => {});
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return exams;
}

/** Under the tiles on Blokken, above your landmark: your next exam, or the question to fill them in. */
export function NextExamCard({ exams }: { exams: PlannerExam[] }) {
  const today = todayInLeuven();
  const next = exams
    .filter((exam) => !examStarted(exam, today))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.time ?? "99").localeCompare(b.time ?? "99"),
    )[0];
  const days = next ? daysBetween(today, next.date) : 0;
  const title = next
    ? `${next.subjectLabel}, ${examWhen(next, today)}`
    : t("Vul je examens in", "Add your exams");
  return (
    <Link
      href={PLANNER_BLOCK}
      className="vtk-panel flex items-center gap-3 p-4 no-underline hover:bg-surface-hover"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-vtk-yellow/30 text-page-title">
        {next ? (
          <PencilLine className="size-5" aria-hidden="true" />
        ) : (
          <Plus className="size-5" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        {next ? (
          <span className="vtk-label block">
            {t("Volgend examen", "Next exam")}
          </span>
        ) : null}
        <span className="block truncate text-body font-semibold text-fg">
          {title}
        </span>
        {next ? null : (
          <span className="block text-small text-fg-muted">
            {t(
              "Dan ziet je groep wanneer je examen hebt, en telt die dag niet mee voor je dagdoel.",
              "Your group then sees when you have an exam, and that day does not count towards your daily goal.",
            )}
          </span>
        )}
      </span>
      {next && days > 0 ? (
        <span className="shrink-0 rounded-full bg-vtk-yellow/30 px-2.5 py-1 text-small font-semibold text-page-title">
          {days === 1
            ? t("morgen", "tomorrow")
            : t(`over ${days} dagen`, `in ${days} days`)}
        </span>
      ) : (
        <ChevronRight
          className="size-4 shrink-0 text-fg-muted"
          aria-hidden="true"
        />
      )}
    </Link>
  );
}

// -----------------------------------------------------------------------------
// The group
// -----------------------------------------------------------------------------

type ExamView = "maand" | "week";
type Scope = "post" | "all";
const VIEW_KEY = "blokken:examens-weergave";

export function GroupExams({ group }: { group: AppStudyGroup }) {
  const resource = useBlokResource(`groep-examens:${group.id}`, () =>
    fetchStudyGroupExams(group.id),
  );
  const data = resource.data;
  const praesidium = group.kind === "praesidium";
  const [scope, setScope] = useState<Scope>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [sheetDay, setSheetDay] = useState<string | null>(null);
  const [wished, setWished] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState<boolean | null>(null);
  // Read on the first render: this card only mounts in the browser, after the group loaded.
  const [view, setViewState] = useState<ExamView>(() =>
    typeof window !== "undefined" &&
    window.localStorage.getItem(VIEW_KEY) === "week"
      ? "week"
      : "maand",
  );
  const setView = (next: ExamView) => {
    setViewState(next);
    window.localStorage.setItem(VIEW_KEY, next);
  };

  const memberOf = useMemo(
    () => new Map(group.members.map((member) => [member.userId, member])),
    [group.members],
  );
  const colorOf = useMemo(
    () =>
      new Map(
        group.members.map((member, index) => [
          member.userId,
          PERSON_COLORS[index % PERSON_COLORS.length],
        ]),
      ),
    [group.members],
  );
  const myPosts = useMemo(
    () => postsOf(group.members.find((member) => member.isYou)),
    [group.members],
  );
  const exams = useMemo(() => {
    const all = (data?.exams ?? [])
      .filter((exam) => memberOf.has(exam.userId))
      .map((exam) => (wished.has(exam.id) ? { ...exam, wished: true } : exam))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          (a.time ?? "99").localeCompare(b.time ?? "99"),
      );
    if (!praesidium || scope === "all") return all;
    // My post: whoever shares a post with you, and yourself.
    return all.filter((exam) => {
      const member = memberOf.get(exam.userId);
      return (
        member?.isYou || postsOf(member).some((post) => myPosts.includes(post))
      );
    });
  }, [data, memberOf, praesidium, scope, myPosts, wished]);

  const heading = (
    <div className="flex items-center justify-between gap-2">
      <SectionHeading>{t("Examens", "Exams")}</SectionHeading>
      <span className="flex-1" />
      <Link
        href={PLANNER_BLOCK}
        aria-label={t("Je eigen examens", "Your own exams")}
        title={t("Je eigen examens", "Your own exams")}
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-page-title shadow-sm hover:bg-surface-hover"
      >
        <PencilLine className="size-4" aria-hidden="true" />
      </Link>
      {praesidium ? (
        <ViewToggle
          value={scope}
          options={[
            {
              value: "all",
              label: t(
                `Iedereen (${group.members.length})`,
                `Everyone (${group.members.length})`,
              ),
            },
            { value: "post", label: t("Mijn post", "My post") },
          ]}
          onChange={setScope}
        />
      ) : (
        <ViewToggle
          value={view}
          options={[
            { value: "maand", label: t("Maand", "Month") },
            { value: "week", label: t("Week", "Week") },
          ]}
          onChange={setView}
        />
      )}
      <InfoButton
        title={t("Examens in de groep", "Exams in the group")}
        text={t(
          "Je examens vul je in in de planner, onder Blok. Je groepen zien er het vak, de dag en het uur van, je taken niet. Een examendag telt niet mee voor je dagdoel en breekt je reeks niet. Wie examen heeft, kan je één keer succes wensen, tot het examen begint: met één klik, of met een eigen berichtje.",
          "You add your exams in the planner, under Exams. Your groups see the course, the day and the time, not your tasks. An exam day does not count towards your daily goal and does not break your streak. You can wish someone luck once per exam until it starts: with one click, or with a message of your own.",
        )}
      />
    </div>
  );
  if (!data) {
    return (
      <>
        {heading}
        <Hint>
          {resource.error
            ? t(
                "De examens konden niet geladen worden.",
                "The exams could not be loaded.",
              )
            : t("Laden...", "Loading...")}
        </Hint>
      </>
    );
  }
  const today = data.today;
  const share = sharing ?? data.shareExams;
  const markWished = (id: string) =>
    setWished((previous) => new Set(previous).add(id));
  const byDay = byDayOf(exams);
  // Without a choice: the month of the exam period, and in it the next day with an exam.
  const startMonth = examPeriodMonth(exams, today);
  const upcoming =
    exams.find(
      (exam) => exam.date >= today && monthOf(exam.date) === startMonth,
    )?.date ??
    exams.find((exam) => exam.date >= today)?.date ??
    today;
  const day = selected ?? upcoming;
  const firstDay =
    exams.length > 0 && exams[0].date < today ? exams[0].date : today;
  const lastDay =
    exams.length > 0 && exams[exams.length - 1].date > today
      ? exams[exams.length - 1].date
      : today;
  const shownMonth = month ?? (selected ? monthOf(selected) : startMonth);
  const pick = (date: string) => {
    setSelected(date);
    setMonth(monthOf(date));
  };

  return (
    <>
      {heading}
      {exams.length === 0 ? (
        <Card className="grid gap-2">
          <CardTitle>{t("Nog geen examens", "No exams yet")}</CardTitle>
          <Hint>
            {t(
              "Wie zijn examens invult in de planner, staat hier met zijn kleur in de kalender.",
              "Anyone who adds their exams in the planner shows up here in their colour.",
            )}
          </Hint>
          <Link href={PLANNER_BLOCK} className="vtk-button w-fit">
            {t("Naar je examens", "Go to your exams")}
          </Link>
        </Card>
      ) : praesidium ? (
        <>
          <MonthCalendar
            month={shownMonth}
            first={firstDay}
            last={lastDay}
            today={today}
            selected={sheetDay}
            byDay={byDay}
            counts
            memberOf={memberOf}
            colorOf={colorOf}
            onMonth={setMonth}
            onSelect={setSheetDay}
          />
          <DaySheet
            open={sheetDay !== null}
            exams={sheetDay ? (byDay.get(sheetDay) ?? []) : []}
            day={sheetDay ?? today}
            today={today}
            memberOf={memberOf}
            myPosts={myPosts}
            onWished={markWished}
            onClose={() => setSheetDay(null)}
          />
        </>
      ) : view === "week" ? (
        <WeekAgenda
          key={mondayOf(day)}
          first={firstDay}
          last={lastDay}
          today={today}
          selected={day}
          byDay={byDay}
          memberOf={memberOf}
          colorOf={colorOf}
          onSelect={setSelected}
          onWished={markWished}
        />
      ) : (
        <>
          <MonthCalendar
            month={shownMonth}
            first={firstDay}
            last={lastDay}
            today={today}
            selected={day}
            byDay={byDay}
            counts={false}
            memberOf={memberOf}
            colorOf={colorOf}
            onMonth={setMonth}
            onSelect={pick}
          />
          <Card className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>{dayLabel(day, today)}</CardTitle>
              {(byDay.get(day) ?? []).length > 0 ? (
                <span className="text-small text-fg-muted">
                  {countLabel((byDay.get(day) ?? []).length)}
                </span>
              ) : null}
            </div>
            {(byDay.get(day) ?? []).length === 0 ? (
              <Hint>
                {t(
                  "Niemand heeft die dag examen.",
                  "Nobody has an exam that day.",
                )}
              </Hint>
            ) : null}
            {(byDay.get(day) ?? []).map((exam) => (
              <EventRow
                key={exam.id}
                exam={exam}
                member={memberOf.get(exam.userId)}
                color={colorOf.get(exam.userId)}
                today={today}
                boxed
                onWished={markWished}
              />
            ))}
          </Card>
        </>
      )}
      <label className="flex items-center gap-3 px-1">
        <input
          type="checkbox"
          checked={share}
          onChange={(event) => {
            const next = event.target.checked;
            setSharing(next);
            setShareExams(next)
              .then(() => resource.reload())
              .catch(() => setSharing(null));
          }}
          className="size-4 accent-vtk-navy"
        />
        <span className="text-small text-fg-secondary">
          {t(
            "Mijn groepen zien mijn examens (vak, dag en uur)",
            "My groups see my exams (course, day and time)",
          )}
        </span>
      </label>
    </>
  );
}

function ViewToggle<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <span className="flex rounded-full bg-white p-0.5 shadow-sm">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-7 rounded-full px-2.5 text-small font-semibold",
            option.value === value
              ? "bg-vtk-navy text-white"
              : "text-fg-secondary hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </span>
  );
}

function byDayOf(exams: AppStudyExam[]): Map<string, AppStudyExam[]> {
  const map = new Map<string, AppStudyExam[]>();
  for (const exam of exams)
    map.set(exam.date, [...(map.get(exam.date) ?? []), exam]);
  return map;
}

const weekdayShort = (date: string) =>
  new Intl.DateTimeFormat(intlLocale(), { timeZone: "UTC", weekday: "short" })
    .format(new Date(`${date}T12:00:00Z`))
    .replace(/\./g, "");
const monthOf = (date: string) => `${date.slice(0, 7)}-01`;
/**
 * The month the calendar shows first: that of the exam period (January from October to January,
 * June from March to June), not the month of today, which usually holds a single exam. If nobody
 * has an exam then, or it is another time of the year, the busiest month from today on.
 */
function examPeriodMonth(exams: AppStudyExam[], today: string): string {
  const [year, number] = today.split("-").map(Number);
  const period =
    number >= 10
      ? `${year + 1}-01-01`
      : number === 1
        ? `${year}-01-01`
        : number >= 3 && number <= 6
          ? `${year}-06-01`
          : null;
  const ahead = exams.filter((exam) => exam.date >= today);
  if (period && ahead.some((exam) => monthOf(exam.date) === period))
    return period;
  const counts = new Map<string, number>();
  for (const exam of ahead)
    counts.set(monthOf(exam.date), (counts.get(monthOf(exam.date)) ?? 0) + 1);
  let best = monthOf(today);
  let most = 0;
  for (const [key, count] of counts) {
    if (count > most || (count === most && key < best)) {
      best = key;
      most = count;
    }
  }
  return best;
}

const addMonths = (month: string, count: number) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1, 12))
    .toISOString()
    .slice(0, 10);
};
const monthTitle = (date: string) =>
  new Intl.DateTimeFormat(intlLocale(), {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
const countLabel = (count: number) =>
  count === 1
    ? t("1 examen", "1 exam")
    : t(`${count} examens`, `${count} exams`);
const dayList = (
  list: AppStudyExam[],
  memberOf: Map<string, AppStudyMemberState>,
) =>
  list.length === 0
    ? t("geen examens", "no exams")
    : list
        .map(
          (exam) => `${nameOf(memberOf.get(exam.userId))}: ${examLine(exam)}`,
        )
        .join(", ");

/** How busy a day is in the praesidium group: light yellow, yellow, and navy from four. */
const heatClass = (count: number) =>
  count >= 4
    ? "bg-vtk-navy text-vtk-yellow"
    : count >= 2
      ? "bg-vtk-yellow text-vtk-navy"
      : "bg-vtk-yellow/30 text-vtk-navy";

// -----------------------------------------------------------------------------
// The month (designs 1 and 13 on https://claude.ai/artifact/3kkSJ9QvqDKwiKHxFRUU77)
// -----------------------------------------------------------------------------

/**
 * The month as in a calendar: Monday to Sunday, the days of the months around it dimmed. With
 * `counts` how many exams per day (the praesidium group), otherwise a dot per exam in the colour of
 * who. You page from the month of the first exam (or today) to that of the last.
 */
function MonthCalendar({
  month,
  first,
  last,
  today,
  selected,
  byDay,
  counts,
  memberOf,
  colorOf,
  onMonth,
  onSelect,
}: {
  month: string;
  first: string;
  last: string;
  today: string;
  selected: string | null;
  byDay: Map<string, AppStudyExam[]>;
  counts: boolean;
  memberOf: Map<string, AppStudyMemberState>;
  colorOf: Map<string, string>;
  onMonth: (month: string) => void;
  onSelect: (day: string) => void;
}) {
  const end = addDays(addMonths(month, 1), -1);
  const weeks: string[][] = [];
  for (let start = mondayOf(month); start <= end; start = addDays(start, 7))
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  const inMonth = [...byDay.entries()].filter(
    ([date]) => date >= month && date <= end,
  );
  const total = inMonth.reduce((sum, [, list]) => sum + list.length, 0);
  const people = [
    ...new Set(inMonth.flatMap(([, list]) => list.map((exam) => exam.userId))),
  ];
  const canPrev = month > monthOf(first);
  const canNext = month < monthOf(last);
  const arrow =
    "flex size-8 items-center justify-center rounded-full bg-surface-hover text-page-title disabled:opacity-30";

  return (
    <Card className="grid gap-1 p-3!">
      <div className="flex items-center gap-1.5 px-1 pb-2">
        <span className="flex-1 text-h4 font-bold text-fg">
          {monthTitle(month)}
        </span>
        {counts ? (
          <span className="mr-1 text-small text-fg-muted">
            {countLabel(total)}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={t("Vorige maand", "Previous month")}
          disabled={!canPrev}
          onClick={() => onMonth(addMonths(month, -1))}
          className={arrow}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={t("Volgende maand", "Next month")}
          disabled={!canNext}
          onClick={() => onMonth(addMonths(month, 1))}
          className={arrow}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {weeks[0].map((date) => (
          <div
            key={date}
            className="text-center text-caption font-semibold text-fg-muted uppercase"
          >
            {weekdayShort(date)}
          </div>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]} className="grid grid-cols-7 gap-1">
          {week.map((date) => {
            const list = byDay.get(date) ?? [];
            const outside = date < month || date > end;
            const isSelected = date === selected;
            const label = `${dayLabel(date, today)}, ${dayList(list, memberOf)}`;
            return counts ? (
              <button
                key={date}
                type="button"
                aria-label={label}
                aria-pressed={isSelected}
                title={label}
                onClick={() => onSelect(date)}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-1 rounded-lg hover:bg-surface-hover",
                  isSelected && "border-2 border-page-title bg-surface-hover",
                )}
              >
                <span
                  className={cn(
                    "text-caption",
                    outside ? "text-fg-muted opacity-60" : "text-fg-secondary",
                    date === today && "font-bold text-page-title underline",
                  )}
                >
                  {Number(date.slice(8, 10))}
                </span>
                {list.length > 0 ? (
                  <span
                    className={cn(
                      "flex h-5 min-w-6 items-center justify-center rounded-full px-1.5 text-caption font-bold",
                      heatClass(list.length),
                      outside && "opacity-45",
                    )}
                  >
                    {list.length}
                  </span>
                ) : (
                  <span className="h-5" />
                )}
              </button>
            ) : (
              <button
                key={date}
                type="button"
                aria-label={label}
                aria-pressed={isSelected}
                title={label}
                onClick={() => onSelect(date)}
                className="flex h-14 flex-col items-center gap-1 border-t border-border pt-1 hover:bg-surface-hover"
              >
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full text-body",
                    list.length > 0 && "font-bold",
                    outside && "text-fg-muted opacity-60",
                    date === today && "border-[1.5px] border-page-title",
                    isSelected &&
                      "border-0 bg-vtk-navy font-bold text-vtk-yellow opacity-100",
                  )}
                >
                  {Number(date.slice(8, 10))}
                </span>
                <span className="flex h-1.5 items-center gap-[3px]">
                  {list.slice(0, 3).map((exam) => (
                    <span
                      key={exam.id}
                      className={cn(
                        "size-1.5 rounded-full",
                        outside && "opacity-45",
                      )}
                      style={{ background: colorOf.get(exam.userId) }}
                    />
                  ))}
                  {list.length > 3 ? (
                    <span className="text-[9px] leading-none font-bold text-fg-muted">
                      +
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      {!counts && people.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-2">
          {people.map((userId) => (
            <span
              key={userId}
              className="flex items-center gap-1.5 text-small text-fg-secondary"
            >
              <span
                className="size-2 rounded-full"
                style={{ background: colorOf.get(userId) }}
              />
              {nameOf(memberOf.get(userId))}
            </span>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

/** An exam as an appointment: the time on the left, the course and who, and wishing luck. */
function EventRow({
  exam,
  member,
  color,
  today,
  boxed,
  onWished,
}: {
  exam: AppStudyExam;
  member: AppStudyMemberState | undefined;
  color: string | undefined;
  today: string;
  boxed: boolean;
  onWished: (id: string) => void;
}) {
  const tint = color ?? "#5C667F";
  return (
    <div className="flex items-stretch gap-2.5">
      <span className="w-10 shrink-0 pt-2.5 text-right text-small font-semibold text-fg-secondary">
        {exam.time ? shortTime(exam.time) : t("dag", "day")}
      </span>
      {boxed ? null : (
        <span
          className="my-1.5 w-1 shrink-0 rounded-full"
          style={{ background: tint }}
        />
      )}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2",
          boxed ? "rounded-2xl px-3 py-2.5" : "py-2",
        )}
        style={boxed ? { background: `${tint}1F` } : undefined}
      >
        <div className="min-w-0 flex-1 basis-40">
          <div className="text-body font-semibold text-fg">{exam.subject}</div>
          <div className="truncate text-small text-fg-muted">
            {nameOf(member)}
          </div>
        </div>
        <ExamStatus
          exam={exam}
          member={member}
          today={today}
          onWished={onWished}
        />
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// The week (design 11)
// -----------------------------------------------------------------------------

/** A week as a strip (with a dot per exam), and below it the whole week as an agenda. Empty days in a row become one line. */
function WeekAgenda({
  first,
  last,
  today,
  selected,
  byDay,
  memberOf,
  colorOf,
  onSelect,
  onWished,
}: {
  first: string;
  last: string;
  today: string;
  selected: string;
  byDay: Map<string, AppStudyExam[]>;
  memberOf: Map<string, AppStudyMemberState>;
  colorOf: Map<string, string>;
  onSelect: (day: string) => void;
  onWished: (id: string) => void;
}) {
  // Every week from the first exam to the last is a page in the strip: you scroll through them,
  // and the agenda below follows the week in view.
  const mondays = useMemo(() => {
    const list: string[] = [];
    for (
      let start = mondayOf(first);
      start <= mondayOf(last);
      start = addDays(start, 7)
    )
      list.push(start);
    return list;
  }, [first, last]);
  const [index, setIndex] = useState(() =>
    Math.max(0, mondays.indexOf(mondayOf(selected))),
  );
  const strip = useRef<HTMLDivElement>(null);
  const monday = mondays[Math.min(index, mondays.length - 1)];
  const week = Array.from({ length: 7 }, (_, day) => addDays(monday, day));
  const canPrev = index > 0;
  const canNext = index < mondays.length - 1;
  const go = (next: number) => {
    setIndex(next);
    const element = strip.current;
    if (element)
      element.scrollTo({
        left: next * element.clientWidth,
        behavior: "smooth",
      });
  };
  // Open on the chosen week, without an animation.
  useEffect(() => {
    const element = strip.current;
    if (element) element.scrollLeft = index * element.clientWidth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const parts: { from: string; to: string; list: AppStudyExam[] }[] = [];
  for (const date of week) {
    const list = byDay.get(date) ?? [];
    const previous = parts[parts.length - 1];
    if (list.length === 0 && previous && previous.list.length === 0)
      previous.to = date;
    else parts.push({ from: date, to: date, list });
  }
  const title =
    monthOf(week[0]) === monthOf(week[6])
      ? monthTitle(week[0])
      : `${shortDay(week[0])} - ${shortDay(week[6])}`;
  const arrow =
    "flex size-8 items-center justify-center rounded-full bg-white text-page-title disabled:opacity-30";

  return (
    <Card className="grid gap-0 overflow-hidden p-0!">
      <div className="grid gap-1 bg-surface-hover px-3 pt-3 pb-2">
        <div className="flex items-center gap-1.5 px-1 pb-2">
          <span className="flex-1 text-h4 font-bold text-fg">{title}</span>
          <button
            type="button"
            aria-label={t("Vorige week", "Previous week")}
            disabled={!canPrev}
            onClick={() => go(index - 1)}
            className={arrow}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t("Volgende week", "Next week")}
            disabled={!canNext}
            onClick={() => go(index + 1)}
            className={arrow}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div
          ref={strip}
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(event) => {
            const element = event.currentTarget;
            if (element.clientWidth === 0) return;
            const next = Math.round(element.scrollLeft / element.clientWidth);
            if (next !== index) setIndex(next);
          }}
        >
          {mondays.map((start) => (
            <div
              key={start}
              className="grid w-full shrink-0 snap-start grid-cols-7 gap-1"
            >
              {Array.from({ length: 7 }, (_, day) => addDays(start, day)).map(
                (date) => {
                  const list = byDay.get(date) ?? [];
                  const isSelected = date === selected;
                  return (
                    <button
                      key={date}
                      type="button"
                      aria-label={`${dayLabel(date, today)}, ${dayList(list, memberOf)}`}
                      aria-pressed={isSelected}
                      onClick={() => onSelect(date)}
                      className="flex flex-col items-center gap-1"
                    >
                      <span className="text-caption font-semibold text-fg-muted uppercase">
                        {weekdayShort(date)}
                      </span>
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-full text-body font-bold",
                          date === today && "border-[1.5px] border-page-title",
                          isSelected && "border-0 bg-vtk-navy text-vtk-yellow",
                        )}
                      >
                        {Number(date.slice(8, 10))}
                      </span>
                      <span className="flex h-1.5 gap-[3px]">
                        {list.slice(0, 3).map((exam) => (
                          <span
                            key={exam.id}
                            className="size-1.5 rounded-full"
                            style={{ background: colorOf.get(exam.userId) }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                },
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="grid px-4 pb-4">
        {parts.map((part) =>
          part.list.length === 0 ? (
            <div
              key={part.from}
              className="border-b border-border py-2.5 text-small text-fg-muted"
            >
              {part.from === part.to
                ? t(
                    `${shortDay(part.from)} · geen examens`,
                    `${shortDay(part.from)} · no exams`,
                  )
                : t(
                    `${weekdayShort(part.from)} ${Number(part.from.slice(8, 10))} tot ${shortDay(part.to)} · geen examens`,
                    `${weekdayShort(part.from)} ${Number(part.from.slice(8, 10))} to ${shortDay(part.to)} · no exams`,
                  )}
            </div>
          ) : (
            <div key={part.from} className="border-b border-border pt-2.5 pb-1">
              <div
                className={cn(
                  "text-small font-bold",
                  part.from === selected
                    ? "text-page-title underline"
                    : "text-fg-secondary",
                )}
              >
                {dayLabel(part.from, today)}
              </div>
              {part.list.map((exam) => (
                <EventRow
                  key={exam.id}
                  exam={exam}
                  member={memberOf.get(exam.userId)}
                  color={colorOf.get(exam.userId)}
                  today={today}
                  boxed={false}
                  onWished={onWished}
                />
              ))}
            </div>
          ),
        )}
      </div>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// The praesidium group: one day, per post, in a sheet (design 13)
// -----------------------------------------------------------------------------

function DaySheet({
  open,
  exams,
  day,
  today,
  memberOf,
  myPosts,
  onWished,
  onClose,
}: {
  open: boolean;
  exams: AppStudyExam[];
  day: string;
  today: string;
  memberOf: Map<string, AppStudyMemberState>;
  myPosts: string[];
  onWished: (id: string) => void;
  onClose: () => void;
}) {
  const groups = new Map<string, AppStudyExam[]>();
  for (const exam of exams) {
    const posts = postsOf(memberOf.get(exam.userId));
    const post =
      posts.find((name) => myPosts.includes(name)) ??
      posts[0] ??
      t("Zonder post", "No post");
    groups.set(post, [...(groups.get(post) ?? []), exam]);
  }
  // Your own post first, then the busiest.
  const sorted = [...groups.entries()].sort(
    ([a, x], [b, y]) =>
      Number(myPosts.includes(b)) - Number(myPosts.includes(a)) ||
      y.length - x.length ||
      a.localeCompare(b),
  );
  return (
    <Sheet open={open} title={dayLabel(day, today)} onClose={onClose}>
      <Hint>
        {exams.length === 0
          ? t("Niemand heeft die dag examen.", "Nobody has an exam that day.")
          : countLabel(exams.length)}
      </Hint>
      {sorted.map(([post, list]) => (
        <div key={post} className="border-t border-border pt-2">
          <div className="vtk-label">
            {myPosts.includes(post)
              ? t(`${post}, jouw post`, `${post}, your post`)
              : post}
          </div>
          {list.map((exam) => (
            <ExamRow
              key={exam.id}
              exam={exam}
              member={memberOf.get(exam.userId)}
              today={today}
              onWished={onWished}
            />
          ))}
        </div>
      ))}
    </Sheet>
  );
}

function ExamRow({
  exam,
  member,
  today,
  onWished,
}: {
  exam: AppStudyExam;
  member: AppStudyMemberState | undefined;
  today: string;
  onWished: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      {member ? (
        <MemberAvatar member={member} size={36} ring={false} />
      ) : (
        <span className="size-9" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-body font-semibold text-fg">
          {nameOf(member)}
        </div>
        {/* A long course name wraps instead of being cut off (the app scrolls it). */}
        <div className="text-small break-words text-fg-muted">
          {examLine(exam)}
        </div>
      </div>
      <ExamStatus
        exam={exam}
        member={member}
        today={today}
        onWished={onWished}
      />
    </div>
  );
}

/** On the right: "2 wishes" on your own exam, "Wished", or the buttons. */
function ExamStatus({
  exam,
  member,
  today,
  onWished,
}: {
  exam: AppStudyExam;
  member: AppStudyMemberState | undefined;
  today: string;
  onWished: (id: string) => void;
}) {
  if (exam.wishes !== undefined) {
    return exam.wishes > 0 ? (
      <span className="text-small font-semibold text-success-text">
        {exam.wishes === 1
          ? t("1 wens", "1 wish")
          : t(`${exam.wishes} wensen`, `${exam.wishes} wishes`)}
      </span>
    ) : null;
  }
  if (exam.wished) {
    return (
      <span className="flex items-center gap-1 text-small font-semibold text-success-text">
        <Check className="size-3.5" aria-hidden="true" />
        {t("Gewenst", "Wished")}
      </span>
    );
  }
  if (examStarted(exam, today)) return null;
  return (
    <WishButtons
      exam={exam}
      name={nameOf(member)}
      today={today}
      onWished={onWished}
    />
  );
}

/** "Succes 🍀" in one click, and next to it a round button for a message of your own. */
function WishButtons({
  exam,
  name,
  today,
  onWished,
}: {
  exam: AppStudyExam;
  name: string;
  today: string;
  onWished: (id: string) => void;
}) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const send = (message: string | null) => {
    setBusy(true);
    wishExamLuck(exam.id, message)
      .then(() => {
        setWriting(false);
        onWished(exam.id);
      })
      .catch((error: unknown) => showToast(wishProblem(error), "error"))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        disabled={busy}
        aria-label={t(`Wens ${name} succes`, `Wish ${name} good luck`)}
        onClick={() => send(null)}
        className="h-9 rounded-full bg-vtk-navy px-3.5 text-small font-semibold text-white hover:opacity-90 disabled:opacity-50"
      >
        {t("Succes 🍀", "Good luck 🍀")}
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={t(
          `Eigen berichtje aan ${name}`,
          `Your own message to ${name}`,
        )}
        title={t("Eigen berichtje", "Your own message")}
        onClick={() => setWriting(true)}
        className="flex size-9 items-center justify-center rounded-full border border-border text-page-title hover:bg-surface-hover"
      >
        <MessageCircle className="size-4" aria-hidden="true" />
      </button>
      <Sheet
        open={writing}
        title={t(`Bericht aan ${name}`, `Message to ${name}`)}
        onClose={() => setWriting(false)}
        size="sm"
      >
        <Hint>{`${exam.subject}, ${examWhen(exam, today)}`}</Hint>
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS().map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => setText(suggestion)}
              className="rounded-full border border-border px-3 py-1.5 text-small text-fg-secondary hover:bg-surface-hover"
            >
              {suggestion}
            </button>
          ))}
        </div>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={STUDY_EXAM_MESSAGE_MAX}
          rows={3}
          placeholder={t("Je berichtje", "Your message")}
          aria-label={t("Je berichtje", "Your message")}
          className="vtk-input"
        />
        <div className="flex justify-between gap-2 text-small text-fg-muted">
          <span>
            {t(
              `${name} krijgt het als melding, met het klavertje.`,
              `${name} gets it as a notification, with the clover.`,
            )}
          </span>
          <span>
            {text.length}/{STUDY_EXAM_MESSAGE_MAX}
          </span>
        </div>
        <button
          type="button"
          className="vtk-button vtk-button-primary"
          disabled={busy || text.trim().length === 0}
          onClick={() => send(text.trim())}
        >
          {t("Stuur 🍀", "Send 🍀")}
        </button>
      </Sheet>
    </div>
  );
}
