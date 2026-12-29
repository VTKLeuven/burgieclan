"use client";

import Link from "@/components/ui/Link";
import { useToast } from "@/components/ui/Toast";
import { isErrorResponse } from "@/hooks/useApi";
import { cn } from "@/lib/utils";
import { convertToStudyPlanner } from "@/utils/convertToEntity";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  PencilLine,
  Plus,
  Search,
  UserRound,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
  Sheet,
} from "./Art";
import { InfoButton } from "./Birds";
import { Clover } from "./Clover";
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
import { withShortNames, type NamedMember } from "./groups";
import { fullNameOf, WhoRow } from "./WhoRow";

/**
 * Exams in Samen blokken (December 2026), the port of `BlokExamens.tsx` and `src/exams.ts` in the
 * app: an exam calendar per group, with a round clover to wish luck in one click or a message of your
 * own at every exam (a navy balloon explains the two once), the exams of one person in either
 * calendar, and your next exam on Blokken. What may (who, until when, how often) is decided by vtk.be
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
  /** In minutes; vtk.be asks for your questions an hour after the end. */
  duration: number | null;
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

const postsOf = (member: AppStudyMemberState | undefined) =>
  member?.post ? member.post.split(" · ") : [];
const nameOf = (member: NamedMember | undefined) =>
  !member
    ? t("Iemand", "Someone")
    : member.isYou
      ? t("Jij", "You")
      : member.short;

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
          ({ id, subject, subjectLabel, date, time, duration }) => ({
            id,
            subject,
            subjectLabel,
            date,
            time,
            duration: duration ?? null,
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
  // Only the exams of one person (December 15, 2026), in both calendars.
  const [person, setPersonState] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const setPerson = (next: string | null) => {
    setPersonState(next);
    setSelected(null);
    setMonth(null);
    setSheetDay(null);
  };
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
    () =>
      new Map(
        withShortNames(group.members).map((member) => [member.userId, member]),
      ),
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
    if (person) return all.filter((exam) => exam.userId === person);
    if (!praesidium || scope === "all") return all;
    // My post: whoever shares a post with you, and yourself.
    return all.filter((exam) => {
      const member = memberOf.get(exam.userId);
      return (
        member?.isYou || postsOf(member).some((post) => myPosts.includes(post))
      );
    });
  }, [data, memberOf, praesidium, scope, myPosts, wished, person]);
  const examCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const exam of data?.exams ?? [])
      if (memberOf.has(exam.userId))
        map.set(exam.userId, (map.get(exam.userId) ?? 0) + 1);
    return map;
  }, [data, memberOf]);
  const chosen = person ? memberOf.get(person) : undefined;
  // One person in the praesidium: their lines and the day below, as in a normal group.
  const counts = praesidium && !person;

  const heading = (
    <div className="flex items-center justify-between gap-2">
      <InfoButton
        title={t("Examens in de groep", "Exams in the group")}
        text={t(
          "Je examens vul je in in de planner, onder Blok. Je vrienden en je groepen zien er het vak, de dag en het uur van, je taken niet. Een examendag telt niet mee voor je dagdoel en breekt je reeks niet. Wie examen heeft, kan je één keer succes wensen, tot het examen begint: met één klik, of met een eigen berichtje.",
          "You add your exams in the planner, under Exams. Your friends and groups see the course, the day and the time, not your tasks. An exam day does not count towards your daily goal and does not break your streak. You can wish someone luck once per exam until it starts: with one click, or with a message of your own.",
        )}
      />
      <span className="flex-1" />
      <button
        type="button"
        aria-label={t("Examens van één persoon", "Exams of one person")}
        title={t("Examens van één persoon", "Exams of one person")}
        aria-pressed={person !== null}
        onClick={() => setPicking(true)}
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full",
          person !== null
            ? "bg-primary text-on-primary"
            : "border border-border bg-surface-raised text-page-title hover:bg-surface-hover",
        )}
      >
        <UserRound className="size-4" aria-hidden="true" />
      </button>
      <Link
        href={PLANNER_BLOCK}
        aria-label={t("Je eigen examens", "Your own exams")}
        title={t("Je eigen examens", "Your own exams")}
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-raised text-page-title hover:bg-surface-hover"
      >
        <PencilLine className="size-4" aria-hidden="true" />
      </Link>
      {praesidium ? (
        <ViewToggle
          value={person ? null : scope}
          options={[
            { value: "all", label: t("Iedereen", "Everyone") },
            { value: "post", label: t("Mijn post", "My post") },
          ]}
          onChange={(next) => {
            setScope(next);
            if (person) setPerson(null);
          }}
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

  const dayExams = byDay.get(day) ?? [];
  return (
    <>
      {heading}
      <PersonSheet
        open={picking}
        members={group.members.filter((member) => examCount.has(member.userId))}
        counts={examCount}
        colorOf={colorOf}
        praesidium={praesidium}
        chosen={person}
        onPick={(next) => {
          setPerson(next);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
      {chosen ? (
        <div className="flex w-fit max-w-full items-center gap-2 rounded-full border border-border bg-surface-raised py-1 pr-2 pl-1">
          <MemberAvatar member={chosen} size={26} ring={false} />
          <span className="truncate text-small font-semibold text-fg">
            {chosen.isYou
              ? t("Enkel jouw examens", "Only your exams")
              : t(
                  `Enkel de examens van ${chosen.name}`,
                  `Only ${chosen.name}'s exams`,
                )}
          </span>
          <button
            type="button"
            aria-label={t("Iedereen tonen", "Show everyone")}
            onClick={() => setPerson(null)}
            className="flex size-6 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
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
      ) : counts ? (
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
      ) : view === "week" && !praesidium ? (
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
            onPerson={(userId) => setPerson(person === userId ? null : userId)}
          />
          <Card className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>{dayLabel(day, today)}</CardTitle>
              {dayExams.length > 0 ? (
                <span className="text-small text-fg-muted">
                  {countLabel(dayExams.length)}
                </span>
              ) : null}
            </div>
            {dayExams.length === 0 ? (
              <Hint>
                {t(
                  "Niemand heeft die dag examen.",
                  "Nobody has an exam that day.",
                )}
              </Hint>
            ) : null}
            <WishHint
              exams={dayExams}
              today={today}
              memberOf={memberOf}
              side="left"
            />
            {dayExams.map((exam) => (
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
          className="size-4 accent-primary"
        />
        <span className="text-small text-fg-secondary">
          {t(
            "Mijn vrienden en groepen zien mijn examens (vak, dag en uur)",
            "My friends and groups see my exams (course, day and time)",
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
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <span className="flex rounded-full border border-border bg-surface-raised p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-7 rounded-full px-2.5 text-small font-semibold",
            option.value === value
              ? "bg-primary text-on-primary"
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
export function examPeriodMonth(exams: AppStudyExam[], today: string): string {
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
  memberOf: Map<string, NamedMember>,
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
    ? "bg-tile-navy text-tile-navy-mark"
    : count >= 2
      ? "bg-tile-yellow text-on-tile-yellow"
      : "bg-vtk-yellow/30 text-page-title";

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
  onPerson,
}: {
  month: string;
  first: string;
  last: string;
  today: string;
  selected: string | null;
  byDay: Map<string, AppStudyExam[]>;
  counts: boolean;
  memberOf: Map<string, NamedMember>;
  colorOf: Map<string, string>;
  onMonth: (month: string) => void;
  onSelect: (day: string) => void;
  /** A click on a name in the legend: only those exams, or everyone again. */
  onPerson?: (userId: string) => void;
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
  // The same calendar as your own block in the planner (`study-planner/block/BlockCalendar.tsx`):
  // bordered days, today in the info colour, the chosen day with a primary border. Under a day a
  // bar per exam, split per group member; in the praesidium the count instead.
  return (
    <Card className="grid gap-1.5 p-3!">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t("Vorige maand", "Previous month")}
            disabled={!canPrev}
            onClick={() => onMonth(addMonths(month, -1))}
            className="vtk-icon-button disabled:opacity-30"
          >
            <ChevronLeft className="size-[18px]" aria-hidden="true" />
          </button>
          <h3 className="m-0 min-w-36 text-center text-title font-semibold text-fg first-letter:uppercase">
            {monthTitle(month)}
          </h3>
          <button
            type="button"
            aria-label={t("Volgende maand", "Next month")}
            disabled={!canNext}
            onClick={() => onMonth(addMonths(month, 1))}
            className="vtk-icon-button disabled:opacity-30"
          >
            <ChevronRight className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
        {counts ? (
          <span className="text-small text-fg-muted">{countLabel(total)}</span>
        ) : null}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {weeks[0].map((date) => (
          <div
            key={date}
            className="px-1.5 text-caption font-medium text-fg-muted"
          >
            {weekdayShort(date)}
          </div>
        ))}
        {weeks.flat().map((date) => {
          const list = byDay.get(date) ?? [];
          const outside = date < month || date > end;
          const isSelected = date === selected;
          const isToday = date === today;
          const label = `${dayLabel(date, today)}, ${dayList(list, memberOf)}`;
          return (
            <button
              key={date}
              type="button"
              aria-label={label}
              aria-pressed={isSelected}
              title={label}
              onClick={() => onSelect(date)}
              className={cn(
                "flex min-h-16 min-w-0 flex-col gap-1.5 rounded-control border border-border bg-surface p-1.5 text-left transition-colors hover:border-border-strong",
                isSelected && "border-2 border-primary",
                !isSelected && isToday && "border-2 border-focus bg-info-bg",
                outside && "opacity-50",
              )}
            >
              <span
                className={cn(
                  "px-0.5 text-caption tabular",
                  isToday
                    ? "font-bold text-info-text"
                    : "font-medium text-fg-secondary",
                )}
              >
                {Number(date.slice(8, 10))}
              </span>
              {list.length === 0 ? null : counts ? (
                <span
                  className={cn(
                    "flex h-5 w-fit min-w-6 items-center justify-center rounded-full px-1.5 text-caption font-bold",
                    heatClass(list.length),
                  )}
                >
                  {list.length}
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-[5px] gap-0.5 px-0.5"
                >
                  {list.slice(0, 4).map((exam) => (
                    <span
                      key={exam.id}
                      className="h-[5px] flex-1 rounded-full"
                      style={{ background: colorOf.get(exam.userId) }}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!counts && people.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-2">
          {people.map((userId) => (
            <button
              key={userId}
              type="button"
              disabled={!onPerson}
              title={t(
                "Enkel de examens van deze persoon, of weer iedereen",
                "Only this person's exams, or everyone again",
              )}
              onClick={() => onPerson?.(userId)}
              className="flex items-center gap-1.5 text-small text-fg-secondary hover:text-fg"
            >
              <span
                className="h-[5px] w-3.5 rounded-full"
                style={{ background: colorOf.get(userId) }}
              />
              {nameOf(memberOf.get(userId))}
            </button>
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
  member: NamedMember | undefined;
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
        <WhoRow
          people={[{ name: nameOf(member), fullName: fullNameOf(member), member }]}
          containerClassName="flex-1 basis-40"
          className="gap-2"
        >
          <span className="grid min-w-0 flex-1">
            <span className="text-body font-semibold text-fg">
              {exam.subject}
            </span>
            <span className="truncate text-small text-fg-muted">
              {nameOf(member)}
            </span>
          </span>
        </WhoRow>
        <ExamStatus
          exam={exam}
          member={member}
          today={today}
          wide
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
  memberOf: Map<string, NamedMember>;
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
    "flex size-8 items-center justify-center rounded-full border border-border bg-surface text-page-title hover:bg-surface-muted disabled:opacity-30";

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
                          isSelected && "border-0 bg-tile-navy text-tile-navy-mark",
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
        <WishHint
          exams={parts.flatMap((part) => part.list)}
          today={today}
          memberOf={memberOf}
          side="left"
        />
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
  memberOf: Map<string, NamedMember>;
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
      <WishHint exams={exams} today={today} memberOf={memberOf} />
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
  member: NamedMember | undefined;
  today: string;
  onWished: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <WhoRow
        people={[{ name: nameOf(member), fullName: fullNameOf(member) }]}
        containerClassName="flex-1"
        className="gap-3"
        inset={48}
      >
        {member ? (
          <MemberAvatar member={member} size={36} ring={false} />
        ) : (
          <span className="size-9" />
        )}
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-body font-semibold text-fg">
            {nameOf(member)}
          </span>
          {/* A long course name wraps instead of being cut off (the app scrolls it). */}
          <span className="text-small break-words text-fg-muted">
            {examLine(exam)}
          </span>
        </span>
      </WhoRow>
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
  wide = false,
  onWished,
}: {
  exam: AppStudyExam;
  member: NamedMember | undefined;
  today: string;
  /** In the calendar there is room: "You already wished Bram luck!" in full (December 15, 2026). */
  wide?: boolean;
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
        <Check className="size-3.5 shrink-0" aria-hidden="true" />
        {wide
          ? t(
              `Je hebt ${nameOf(member)} al succes gewenst!`,
              `You already wished ${nameOf(member)} luck!`,
            )
          : t("Gewenst", "Wished")}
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

/** A round clover to wish luck in one click, and next to it a round button for a message of your own. */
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
        dismissWishHint();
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
        title={t("Succes wensen", "Wish luck")}
        onClick={() => send(null)}
        className="flex size-9 items-center justify-center rounded-full bg-tile-navy hover:opacity-90 disabled:opacity-50"
      >
        <Clover size={22} />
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
          {t("Stuur", "Send")}
        </button>
      </Sheet>
    </div>
  );
}

// -----------------------------------------------------------------------------
// The explanation of the two buttons, once
// -----------------------------------------------------------------------------

/**
 * Since the clover no longer has "Succes" next to it (December 15, 2026), a navy balloon says once
 * what the two buttons do, above the first list where you can wish someone luck. Gone after "Got
 * it" or after your first wish, everywhere at once.
 */
const WISH_HINT_KEY = "blokken:wens-uitleg-gezien";
let wishHintSeen: boolean | null = null;
const wishHintListeners = new Set<() => void>();

function isWishHintSeen(): boolean {
  if (wishHintSeen === null)
    wishHintSeen = window.localStorage.getItem(WISH_HINT_KEY) !== null;
  return wishHintSeen;
}

function subscribeWishHint(listener: () => void): () => void {
  wishHintListeners.add(listener);
  return () => wishHintListeners.delete(listener);
}

function dismissWishHint(): void {
  if (isWishHintSeen()) return;
  wishHintSeen = true;
  window.localStorage.setItem(WISH_HINT_KEY, "1");
  wishHintListeners.forEach((listener) => listener());
}

/** Whether you can wish luck for this exam now: not yours, not wished yet, not started. */
const canWish = (exam: AppStudyExam, today: string) =>
  exam.wishes === undefined && !exam.wished && !examStarted(exam, today);

function WishHint({
  exams,
  today,
  memberOf,
  side = "right",
}: {
  exams: AppStudyExam[];
  today: string;
  memberOf: Map<string, NamedMember>;
  side?: "left" | "right";
}) {
  // On the server nothing is known yet: count it as seen, so the page does not jump.
  const seen = useSyncExternalStore(
    subscribeWishHint,
    isWishHintSeen,
    () => true,
  );
  // The title names whoever has the first buttons below.
  const first = exams.find((exam) => canWish(exam, today));
  if (seen || !first) return null;
  const name = nameOf(memberOf.get(first.userId));
  return (
    <div className="relative mb-2 grid gap-3 rounded-[18px] bg-tile-navy p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-tile-yellow">
          <Clover size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-body font-semibold text-tile-navy-mark">
            {t(`Wens ${name} succes!`, `Wish ${name} luck!`)}
          </div>
          <p className="m-0 mt-0.5 text-small text-on-tile-navy">
            {t(
              "Het klavertje 4 stuurt een melding naar de persoon dat je hem succes wenst. Je kan ook op het message icoontje klikken om een eigen succes tekstje te sturen. Je kan dit 1 keer doen per examen.",
              "The four-leaf clover sends the person a notification that you wish them luck. You can also click the message icon to send your own good-luck message. You can do this once per exam.",
            )}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={dismissWishHint}
        className="justify-self-end rounded-full bg-tile-yellow px-4 py-2 text-small font-semibold text-on-tile-yellow hover:opacity-90"
      >
        {t("Begrepen", "Got it")}
      </button>
      <span
        aria-hidden="true"
        className={cn(
          "absolute -bottom-1.5 size-3.5 rotate-45 bg-tile-navy",
          side === "left" ? "left-16" : "right-12",
        )}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// One person
// -----------------------------------------------------------------------------

/** Whose exams you see: everyone, or one person among those with exams. */
function PersonSheet({
  open,
  members,
  counts,
  colorOf,
  praesidium,
  chosen,
  onPick,
  onClose,
}: {
  open: boolean;
  members: AppStudyMemberState[];
  counts: Map<string, number>;
  colorOf: Map<string, string>;
  praesidium: boolean;
  chosen: string | null;
  onPick: (userId: string | null) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const list = members
    .filter(
      (member) =>
        !needle ||
        member.name.toLowerCase().includes(needle) ||
        (member.post ?? "").toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        Number(b.isYou) - Number(a.isYou) || a.name.localeCompare(b.name, "nl"),
    );
  const rowClass =
    "flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left hover:bg-surface-hover";
  return (
    <Sheet
      open={open}
      title={t("Wiens examens?", "Whose exams?")}
      onClose={onClose}
      size="sm"
    >
      {/* A search field only where the list is long: the praesidium has eighty. */}
      {members.length > 10 ? (
        <label className="flex items-center gap-2 rounded-full border border-border px-3">
          <Search className="size-4 text-fg-muted" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              praesidium
                ? t("Zoek een naam of post", "Search a name or post")
                : t("Zoek een naam", "Search a name")
            }
            aria-label={t("Zoek een naam", "Search a name")}
            className="min-w-0 flex-1 bg-transparent py-2 text-body outline-none"
          />
        </label>
      ) : null}
      <div className="grid max-h-[60vh] gap-0.5 overflow-y-auto">
        {needle ? null : (
          <button
            type="button"
            aria-pressed={chosen === null}
            onClick={() => onPick(null)}
            className={rowClass}
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-surface-muted text-page-title">
              <UserRound className="size-4" aria-hidden="true" />
            </span>
            <span className="flex-1 text-body font-semibold text-fg">
              {t("Iedereen", "Everyone")}
            </span>
            {chosen === null ? (
              <Check className="size-4 text-page-title" aria-hidden="true" />
            ) : null}
          </button>
        )}
        {list.map((member) => {
          const amount = countLabel(counts.get(member.userId) ?? 0);
          return (
            <button
              key={member.userId}
              type="button"
              aria-pressed={chosen === member.userId}
              onClick={() => onPick(member.userId)}
              className={rowClass}
            >
              <span className="relative">
                <MemberAvatar member={member} size={36} ring={false} />
                {praesidium ? null : (
                  <span
                    className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface"
                    style={{ background: colorOf.get(member.userId) }}
                  />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold text-fg">
                  {member.isYou
                    ? t(`${member.name} (jij)`, `${member.name} (you)`)
                    : member.name}
                </span>
                <span className="block truncate text-small text-fg-muted">
                  {praesidium && member.post
                    ? `${member.post}, ${amount}`
                    : amount}
                </span>
              </span>
              {chosen === member.userId ? (
                <Check className="size-4 text-page-title" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
        {list.length === 0 ? (
          <Hint>
            {t("Niemand gevonden met examens.", "Nobody with exams found.")}
          </Hint>
        ) : null}
      </div>
    </Sheet>
  );
}

// -----------------------------------------------------------------------------
// The exams of a group member, on their numbers
// -----------------------------------------------------------------------------

/**
 * The exams of one group member (December 15, 2026), at the top of their numbers: what the group
 * also sees in the calendar, with the clover. Nothing when they share none.
 *
 * In the same shape as your own exams in the app (`CourseTimeline` in `BlokView.tsx`): closed by
 * default, and open a timeline with the day large on the left and a line in a colour per course, with
 * the clover and the message on the right.
 */
export function MemberExams({
  group,
  userId,
}: {
  group: AppStudyGroup;
  userId: string;
}) {
  const resource = useBlokResource(`groep-examens:${group.id}`, () =>
    fetchStudyGroupExams(group.id),
  );
  const [wished, setWished] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const member = withShortNames(group.members).find(
    (entry) => entry.userId === userId,
  );
  const data = resource.data;
  if (!data || !member) return null;
  const today = data.today;
  const exams = data.exams
    .filter((exam) => exam.userId === userId)
    .map((exam) => (wished.has(exam.id) ? { ...exam, wished: true } : exam))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.time ?? "99").localeCompare(b.time ?? "99"),
    );
  if (exams.length === 0) return null;
  const upcoming = exams.filter((exam) => exam.date >= today).length;
  const onWished = (id: string) =>
    setWished((previous) => new Set(previous).add(id));
  // A colour per course, as in your own block; the same course twice keeps its colour.
  const subjects = [...new Set(exams.map((exam) => exam.subject))];
  const colorOf = (subject: string) =>
    PERSON_COLORS[subjects.indexOf(subject) % PERSON_COLORS.length];
  const month = (date: string) =>
    new Intl.DateTimeFormat(intlLocale(), { timeZone: "UTC", month: "short" })
      .format(new Date(`${date}T12:00:00Z`))
      .replace(/\./g, "");
  return (
    <Card className="grid gap-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-8 w-full items-center gap-2 text-left"
      >
        {/* A heading cannot sit in a button; the same look as `CardTitle`. */}
        <span className="flex-1 text-body font-semibold text-fg">
          {t("Examens", "Exams")}
        </span>
        <span className="text-small text-fg-muted">
          {upcoming === 0
            ? t("Allemaal voorbij", "All done")
            : upcoming === 1
              ? t("Nog 1", "1 to go")
              : t(`Nog ${upcoming}`, `${upcoming} to go`)}
        </span>
        <ChevronDown
          className={cn(
            "size-5 text-fg-muted transition-transform",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div className="grid pt-4">
          <WishHint
            exams={exams}
            today={today}
            memberOf={new Map([[member.userId, member]])}
          />
          {exams.map((exam, index) => {
            const past = exam.date < today;
            const last = index === exams.length - 1;
            const days = daysBetween(today, exam.date);
            const distance =
              days === 0
                ? t("vandaag", "today")
                : days === 1
                  ? t("morgen", "tomorrow")
                  : t(`over ${days} dagen`, `in ${days} days`);
            const meta = [
              past ? shortDay(exam.date) : distance,
              exam.time ? shortTime(exam.time) : null,
            ]
              .filter(Boolean)
              .join(", ");
            return (
              <div key={exam.id} className="flex min-h-[50px] gap-3">
                <div className="w-[38px] shrink-0 pt-px text-right">
                  <div
                    className={cn(
                      "text-[17px] leading-5 font-semibold tabular-nums",
                      past ? "text-fg-muted" : "text-fg",
                    )}
                  >
                    {Number(exam.date.slice(8, 10))}
                  </div>
                  <div className="text-[11px] leading-[14px] text-fg-muted">
                    {`${weekdayShort(exam.date)} ${month(exam.date)}`}
                  </div>
                </div>
                <div className="flex w-3 shrink-0 flex-col items-center">
                  <span
                    className={cn(
                      "mt-1 size-3 rounded-full",
                      past && "opacity-50",
                    )}
                    style={{ background: colorOf(exam.subject) }}
                  />
                  {last ? null : (
                    <span className="mt-0.5 w-0.5 flex-1 bg-border" />
                  )}
                </div>
                <div className="min-w-0 flex-1 pb-3">
                  <div
                    className={cn(
                      "text-body leading-5 font-semibold break-words",
                      past ? "text-fg-muted" : "text-fg",
                    )}
                  >
                    {exam.subject}
                  </div>
                  <div className="text-small text-fg-muted">{meta}</div>
                </div>
                <div className="shrink-0 pb-3">
                  <ExamStatus
                    exam={exam}
                    member={member}
                    today={today}
                    onWished={onWished}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}
