import {
    ATHENS_TOPICS,
    type AthensCourse,
    type AthensCourseDetail,
    type AthensOverview,
    type AthensRegisterInfo,
    type AthensReview,
    type AthensUniversity,
    type Announcement,
    type CommentCategory,
    type Course,
    type CourseComment,
    type CourseRatingSummary,
    type Document,
    type DocumentCategory,
    type DocumentComment,
    type DocumentView,
    type Exam,
    type ExamBundle,
    type ExamBundleImage,
    EXCHANGE_TOPICS,
    type ExchangeDestination,
    type ExchangeDestinationDetail,
    type ExchangeOverview,
    type ExchangeRecent,
    type ExchangeReport,
    type ExchangeScheme,
    type ExamQuestionComment,
    type ExamQuestionSearchHit,
    type ExamQuestionStats,
    type ExamSitting,
    type FaqItem,
    type CurriculumPath,
    type Module,
    type Page,
    type RatingScore,
    type Program,
    type QuickLink,
    type StudyPlanner,
    type StudyPlannerBlok,
    type VtkStudy,
    type StudyPlannerEvent,
    type StudyPlannerItem,
    type StudyPlannerMark,
    type StudyPlannerRule,
    type StudyPlannerVtkEvent,
    type StudyPlannerVtkOption,
    type StudyPlannerSubject,
    type Tag,
    type User,
    type VoteSummary,
    type OutdatedReason,
    type OutdatedSummary,
    OUTDATED_REASONS,
    type VtkPoll,
    type VtkPollAnswer,
    type VtkPollQuestionKind,
    type VtkPolls,
    type AppNotification,
    type AppNotificationType,
    type NotificationFeed,
    type ToledoCourse,
    type ToledoCourseCount,
    type ToledoCourseDetail
} from '@/types/entities';

type ApiRecord = Record<string, unknown>;

function toRecord(value: unknown, context: string): ApiRecord {
    const record = value !== null && typeof value === 'object' ? value as ApiRecord : null;
    if (!record) {
        throw new Error(`${context}: expected object`);
    }
    return record;
}

function asArray(value: unknown): unknown[] | null {
    return Array.isArray(value) ? value : null;
}

/**
 * A PHP `array<int, int>` keyed by category id. PHP serialises an empty one as `[]`, so an
 * empty list means "no documents anywhere" ({}), while a missing field stays undefined.
 */
function asCountMap(value: unknown): Record<number, number> | undefined {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<number, number>;
    }
    return Array.isArray(value) && value.length === 0 ? {} : undefined;
}

function parseDate(value: unknown): Date | undefined {
    if (typeof value === 'string' || typeof value === 'number') {
        return new Date(value);
    }
    return undefined;
}

export function convertToUser(user: unknown): User {
    if (typeof user === 'string' || typeof user === 'number') {
        return { id: parseId(user) };
    }
    const data = toRecord(user, 'User');
    return {
        id: parseId(data['@id']),
        fullName: typeof data.fullName === 'string' ? data.fullName : undefined,
        username: typeof data.username === 'string' ? data.username : undefined,
        email: typeof data.email === 'string' ? data.email : undefined,
        favoriteCourses: asArray(data.favoriteCourses)?.map(convertToCourse),
        favoriteModules: asArray(data.favoriteModules)?.map(convertToModule),
        favoritePrograms: asArray(data.favoritePrograms)?.map(convertToProgram),
        favoriteDocuments: asArray(data.favoriteDocuments)?.map(convertToDocument),
        defaultAnonymous: typeof data.defaultAnonymous === 'boolean' ? data.defaultAnonymous : undefined
    };
}

/**
 * One curriculum path as `{program, modules}` with IRI + name on each node - the shape both
 * `/api/courses/{id}/paths` and `/api/modules/{id}/path` answer in.
 */
function convertToCurriculumPath(path: unknown): CurriculumPath {
    const entry = toRecord(path, 'CurriculumPath');
    return {
        program: convertToProgram(entry.program),
        modules: (asArray(entry.modules) ?? []).map(convertToModule)
    };
}

/** The single path from `/api/modules/{id}/path`; null for a module no program reaches. */
export function convertToModulePath(response: unknown): CurriculumPath | null {
    const data = toRecord(response, 'ModulePath');
    return data.path ? convertToCurriculumPath(data.path) : null;
}

/** Every curriculum placement of a course, from `/api/courses/{id}/paths`. */
export function convertToCurriculumPaths(response: unknown): CurriculumPath[] {
    const data = toRecord(response, 'CurriculumPaths');
    return (asArray(data.paths) ?? []).map(convertToCurriculumPath);
}

export function convertToCourse(course: unknown): Course {
    if (typeof course === 'string' || typeof course === 'number') {
        return { id: parseId(course) };
    }
    const data = toRecord(course, 'Course');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
        nameNl: typeof data.nameNl === 'string' ? data.nameNl : undefined,
        nameEn: typeof data.nameEn === 'string' ? data.nameEn : undefined,
        language: typeof data.language === 'string' ? data.language : undefined,
        code: typeof data.code === 'string' ? data.code : undefined,
        professors: asArray(data.professors) as string[] | undefined,
        semesters: asArray(data.semesters) as string[] | undefined,
        parts: asArray(data.parts)?.filter((p): p is string => typeof p === 'string'),
        credits: typeof data.credits === 'number' ? data.credits : undefined,
        oldCourses: asArray(data.oldCourses)?.map(convertToCourse),
        newCourses: asArray(data.newCourses)?.map(convertToCourse),
        identicalCourses: asArray(data.identicalCourses)?.map(convertToCourse),
        modules: asArray(data.modules)?.map(convertToModule),
        courseComments: asArray(data.courseComments)?.map(convertToCourseComment),
        documentCounts: asCountMap(data.documentCounts),
        documentSizes: asCountMap(data.documentSizes),
        downloadSize: typeof data.downloadSize === 'number' ? data.downloadSize : undefined,
        relatedDocumentCounts: asCountMap(data.relatedDocumentCounts),
        documentCount: typeof data.documentCount === 'number' ? data.documentCount : undefined,
        commentCount: typeof data.commentCount === 'number' ? data.commentCount : undefined,
        examCount: typeof data.examCount === 'number' ? data.examCount : undefined
    };
}


export function convertToModule(module: unknown): Module {
    if (typeof module === 'string' || typeof module === 'number') {
        return { id: parseId(module) };
    }
    const data = toRecord(module, 'Module');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
        isElective: typeof data.isElective === 'boolean' ? data.isElective : undefined,
        courses: asArray(data.courses)?.map(convertToCourse),
        modules: asArray(data.modules)?.map(convertToModule),
        program: data.program ? convertToProgram(data.program) : undefined
    };
}

export function convertToProgram(program: unknown): Program {
    if (typeof program === 'string' || typeof program === 'number') {
        return { id: parseId(program) };
    }
    const data = toRecord(program, 'Program');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
        language: typeof data.language === 'string' ? data.language : undefined,
        downloadSize: typeof data.downloadSize === 'number' ? data.downloadSize : undefined,
        modules: asArray(data.modules)?.map(convertToModule)
    };
}

export function convertToDocument(doc: unknown): Document {
    if (typeof doc === 'string' || typeof doc === 'number') {
        return { id: parseId(doc) };
    }
    const data = toRecord(doc, 'Document');
    const contentUrl = typeof data.contentUrl === 'string' ? data.contentUrl : undefined;
    return {
        id: parseId(data['@id']),
        creator: data.creator ? convertToUser(data.creator) : undefined,
        createdAt: parseDate(data.createdAt),
        updatedAt: parseDate(data.updatedAt),
        name: typeof data.name === 'string' ? data.name : undefined,
        course: data.course ? convertToCourse(data.course) : undefined,
        category: data.category ? convertToDocumentCategory(data.category) : undefined,
        year: typeof data.year === 'string'
            ? data.year
            : typeof data.year === 'number'
                ? data.year.toString()
                : undefined,
        author: typeof data.author === 'string' ? data.author : undefined,
        underReview: typeof data['under_review'] === 'boolean'
            ? data['under_review']
            : undefined,
        anonymous: typeof data.anonymous === 'boolean' ? data.anonymous : undefined,
        canDelete: typeof data.canDelete === 'boolean' ? data.canDelete : undefined,
        contentUrl: contentUrl ? process.env.NEXT_PUBLIC_BACKEND_URL + contentUrl : undefined,
        seafileFileId: typeof data.seafileFileId === 'string' ? data.seafileFileId : undefined,
        mimetype: typeof data.mimetype === 'string' ? data.mimetype : undefined,
        filename: typeof data.filename === 'string' ? data.filename : undefined,
        fileSize: typeof data.fileSize === 'number' ? data.fileSize : undefined,
        downloadCount: typeof data.downloadCount === 'number' ? data.downloadCount : undefined,
        previewStatus: data.previewStatus === 'pending' || data.previewStatus === 'ready' || data.previewStatus === 'failed'
            ? data.previewStatus
            : undefined,
        tags: asArray(data.tags)?.map(convertToTag),
        parts: asArray(data.parts)?.filter((p): p is string => typeof p === 'string'),
        outdated: typeof data.outdated === 'boolean' ? data.outdated : undefined,
    };
}

function asOutdatedReason(value: unknown): OutdatedReason | undefined {
    return OUTDATED_REASONS.find((reason) => reason === value);
}

export function convertToOutdatedSummary(summary: unknown): OutdatedSummary {
    const data = toRecord(summary, 'OutdatedSummary');
    const mine = data.currentUserFlag && typeof data.currentUserFlag === 'object'
        ? data.currentUserFlag as ApiRecord
        : null;
    const myReason = mine ? asOutdatedReason(mine.reason) : undefined;

    return {
        count: typeof data.count === 'number' ? data.count : 0,
        threshold: typeof data.threshold === 'number' ? data.threshold : 0,
        outdated: data.outdated === true,
        reasons: (asArray(data.reasons) ?? []).flatMap((row) => {
            const record = row && typeof row === 'object' ? row as ApiRecord : {};
            const reason = asOutdatedReason(record.reason);
            return reason && typeof record.count === 'number' ? [{ reason, count: record.count }] : [];
        }),
        notes: (asArray(data.notes) ?? []).filter((note): note is string => typeof note === 'string'),
        currentUserFlag: myReason
            ? { reason: myReason, note: typeof mine?.note === 'string' ? mine.note : null }
            : null,
    };
}

export function convertToPage(page: unknown): Page {
    const data = toRecord(page, 'Page');

    return {
        id: -1,
        name: typeof data.name === 'string' ? data.name : undefined,
        content: typeof data.content === 'string' ? data.content : undefined,
        urlKey: typeof data.urlKey === 'string' ? data.urlKey : undefined,
        isPublic: typeof data.publicAvailable === 'boolean' ? data.publicAvailable : undefined
    };
}

function toScore(value: unknown): RatingScore {
    const data = (value && typeof value === 'object') ? value as Record<string, unknown> : {};
    return {
        // The backend withholds the average below its threshold, so null here is meaningful
        // rather than missing: it means "too few ratings to say".
        average: typeof data.average === 'number' ? data.average : null,
        count: typeof data.count === 'number' ? data.count : 0,
    };
}

export function convertToCourseRatingSummary(summary: unknown): CourseRatingSummary {
    const data = toRecord(summary, 'CourseRatingSummary');
    return {
        recentYears: asArray(data.recentYears)?.filter((y): y is string => typeof y === 'string') ?? [],
        sections: (asArray(data.sections) ?? []).map((raw) => {
            const section = toRecord(raw, 'SectionRating');
            return {
                categoryId: typeof section.categoryId === 'number' ? section.categoryId : 0,
                recent: toScore(section.recent),
                allTime: toScore(section.allTime),
                byYear: (asArray(section.byYear) ?? []).map((entry) => {
                    const row = toRecord(entry, 'SectionRatingYear');
                    return {
                        year: typeof row.year === 'string' ? row.year : '',
                        average: typeof row.average === 'number' ? row.average : 0,
                        count: typeof row.count === 'number' ? row.count : 0,
                    };
                }),
                currentUserRating: typeof section.currentUserRating === 'number'
                    ? section.currentUserRating
                    : null,
            };
        }),
    };
}

const EXAM_PERIODS = ['january', 'june', 'august'] as const;

function convertToExamSitting(sitting: unknown): ExamSitting | null {
    if (sitting === null || typeof sitting !== 'object') {
        return null;
    }
    const { id, label } = sitting as ApiRecord;
    return typeof id === 'string' && typeof label === 'string' ? { id, label } : null;
}

export function convertToExamQuestionComment(comment: unknown): ExamQuestionComment {
    const data = toRecord(comment, 'ExamQuestionComment');
    if (typeof data.questionUid !== 'string' || typeof data.content !== 'string' || typeof data.authorName !== 'string') {
        throw new Error('ExamQuestionComment: expected questionUid, content and authorName');
    }

    return {
        id: parseId(data['@id']),
        questionUid: data.questionUid,
        content: data.content,
        authorName: data.authorName,
        anonymous: data.anonymous === true,
        mine: data.mine === true,
        createdAt: parseDate(data.createdAt),
        updatedAt: parseDate(data.updatedAt),
    };
}

export function convertToExamQuestionSearchHit(hit: unknown): ExamQuestionSearchHit {
    const data = toRecord(hit, 'ExamQuestionSearchHit');
    const period = EXAM_PERIODS.find((candidate) => candidate === data.period);
    if (!period || typeof data.uid !== 'string' || typeof data.snippet !== 'string'
        || typeof data.examId !== 'number' || typeof data.academicYear !== 'string') {
        throw new Error('ExamQuestionSearchHit: expected uid, snippet, examId, academicYear and period');
    }

    return {
        uid: data.uid,
        snippet: data.snippet,
        examId: data.examId,
        academicYear: data.academicYear,
        period,
        course: convertToCourse(data.course),
    };
}

/** GET /api/exams/{id}/question_stats, by question uid. Malformed entries are skipped. */
export function convertToExamQuestionStats(stats: unknown): Record<string, ExamQuestionStats> {
    const byUid: Record<string, ExamQuestionStats> = {};
    for (const entry of asArray(toRecord(stats, 'ExamQuestionStats').questions) ?? []) {
        if (entry === null || typeof entry !== 'object') {
            continue;
        }
        const { uid, comments, confirmations, confirmed } = entry as ApiRecord;
        if (typeof uid === 'string' && typeof comments === 'number' && typeof confirmations === 'number') {
            byUid[uid] = { uid, comments, confirmations, confirmed: confirmed === true };
        }
    }

    return byUid;
}

/** Related resources arrive as an IRI string or as an object with an "@id". */
function relatedId(value: unknown): number | undefined {
    if (typeof value === 'string' || typeof value === 'number') {
        return parseId(value);
    }
    if (value !== null && typeof value === 'object' && '@id' in value) {
        return parseId((value as ApiRecord)['@id']);
    }
    return undefined;
}

function convertToCopiedFromSummary(value: unknown): Exam['copiedFrom'] {
    if (value === null || typeof value !== 'object') {
        return undefined;
    }
    const { id, academicYear, period: rawPeriod } = value as ApiRecord;
    const period = EXAM_PERIODS.find((candidate) => candidate === rawPeriod);
    if (typeof id !== 'number' || typeof academicYear !== 'string' || !period) {
        return undefined;
    }
    return { id, academicYear, period };
}

function resolveImageUrl(url: string): string {
    if (/^https?:\/\//i.test(url)) {
        return url;
    }
    const base = process.env.NEXT_PUBLIC_BACKEND_URL;
    if (!base) {
        return url;
    }
    try {
        return new URL(url, base).toString();
    } catch {
        return url;
    }
}

export function convertToExam(exam: unknown): Exam {
    const data = toRecord(exam, 'Exam');
    const period = EXAM_PERIODS.find((candidate) => candidate === data.period);
    if (!period || typeof data.academicYear !== 'string') {
        throw new Error('Exam: expected academicYear and period');
    }

    const id = parseId(data['@id'] ?? data.id);
    const documentName = typeof data.documentName === 'string' ? data.documentName : `exam-${id}`;
    const copiedFrom = convertToCopiedFromSummary(data.copiedFromSummary ?? data.copiedFrom);
    const courseId = typeof data.courseId === 'number' ? data.courseId : relatedId(data.course);
    const copiedFromId = typeof data.copiedFromId === 'number'
        ? data.copiedFromId
        : (relatedId(data.copiedFrom) ?? copiedFrom?.id);

    return {
        id,
        courseId,
        academicYear: data.academicYear,
        period,
        editableUntil: parseDate(data.editableUntil),
        editable: data.editable === true,
        documentName,
        questionCount: typeof data.questionCount === 'number' ? data.questionCount : 0,
        copiedFromId,
        copiedFrom,
        content: data.content !== null && typeof data.content === 'object' ? data.content as Exam['content'] : null,
        sittings: (asArray(data.sittings) ?? [])
            .map(convertToExamSitting)
            .filter((sitting): sitting is ExamSitting => sitting !== null),
        createdAt: parseDate(data.createdAt),
        updatedAt: parseDate(data.updatedAt),
    };
}

/** GET /api/courses/{id}/exams/bundle: all exams with full content + batch image links. */
export function convertToExamBundle(data: unknown): ExamBundle {
    const record = toRecord(data, 'ExamBundle');
    const exams = records(record.exams).map(convertToExam);
    const images: Record<string, ExamBundleImage> = {};

    const rawImages = record.images;
    if (rawImages && typeof rawImages === 'object' && !Array.isArray(rawImages)) {
        for (const [uuid, value] of Object.entries(rawImages as ApiRecord)) {
            if (!value || typeof value !== 'object') {
                continue;
            }
            const entry = value as ApiRecord;
            if (entry.removed === true) {
                images[uuid] = { removed: true };
            } else if (typeof entry.url === 'string') {
                images[uuid] = {
                    url: resolveImageUrl(entry.url),
                    ...(typeof entry.width === 'number' ? { width: entry.width } : {}),
                    ...(typeof entry.height === 'number' ? { height: entry.height } : {}),
                    removed: false,
                };
            }
        }
    }

    return { exams, images };
}

export function convertToCourseComment(comment: unknown): CourseComment {
    if (typeof comment === 'string' || typeof comment === 'number') {
        return { id: parseId(comment) };
    }
    const data = toRecord(comment, 'CourseComment');
    return {
        id: parseId(data['@id']),
        course: data.course ? convertToCourse(data.course) : undefined,
        commentCategory: data.category ? convertToCommentCategory(data.category) : undefined,
        content: typeof data.content === 'string' ? data.content : undefined,
        anonymous: typeof data.anonymous === 'boolean' ? data.anonymous : undefined,
        academicYear: typeof data.academicYear === 'string' ? data.academicYear : undefined,
        parts: asArray(data.parts)?.filter((p): p is string => typeof p === 'string'),
        createdAt: parseDate(data.createdAt),
        updatedAt: parseDate(data.updatedAt),
        creator: data.creator ? convertToUser(data.creator) : undefined
    };
}

export function convertToDocumentComment(comment: unknown): DocumentComment {
    if (typeof comment === 'string' || typeof comment === 'number') {
        return { id: parseId(comment) };
    }
    const data = toRecord(comment, 'DocumentComment');
    return {
        id: parseId(data['@id']),
        document: data.document ? convertToDocument(data.document) : undefined,
        content: typeof data.content === 'string' ? data.content : undefined,
        anonymous: typeof data.anonymous === 'boolean' ? data.anonymous : undefined,
        createdAt: parseDate(data.createdAt),
        updatedAt: parseDate(data.updatedAt),
        creator: data.creator ? convertToUser(data.creator) : undefined
    };
}

export function convertToCommentCategory(category: unknown): CommentCategory {
    if (typeof category === 'string' || typeof category === 'number') {
        return { id: parseId(category) };
    }
    const data = toRecord(category, 'CommentCategory');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
        description: typeof data.description === 'string' ? data.description : undefined,
        type: data.type === 'rated' || data.type === 'discussion' ? data.type : undefined,
        ratingLowLabel: typeof data.ratingLowLabel === 'string' ? data.ratingLowLabel : undefined,
        ratingHighLabel: typeof data.ratingHighLabel === 'string' ? data.ratingHighLabel : undefined
    };
}

export function convertToDocumentCategory(category: unknown): DocumentCategory {
    if (typeof category === 'string' || typeof category === 'number') {
        return { id: parseId(category) };
    }
    const data = toRecord(category, 'DocumentCategory');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
    };
}

export function convertToQuickLink(link: unknown): QuickLink {
    const data = toRecord(link, 'QuickLink');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
        linkTo: typeof data.linkTo === 'string' ? data.linkTo : ''
    };
}

/** Say only where an imported document came from, which is of no use to a student. */
const IMPORT_TAGS = ['old-burgieclan', 'old-wiki'];

export function convertToTag(tag: unknown): Tag {
    if (typeof tag === 'string' || typeof tag === 'number') {
        return { id: parseId(tag) };
    }
    const data = toRecord(tag, 'Tag');
    return {
        id: parseId(data['@id']),
        name: typeof data.name === 'string' ? data.name : undefined,
        hidden: typeof data.name === 'string' && IMPORT_TAGS.includes(data.name.toLowerCase())
            ? true
            : typeof data.hidden === 'boolean' ? data.hidden : undefined,
    };
}

export function convertToAnnouncement(announcement: unknown): Announcement {
    if (typeof announcement === 'string' || typeof announcement === 'number') {
        return { id: parseId(announcement) };
    }
    const data = toRecord(announcement, 'Announcement');
    return {
        id: parseId(data['@id']),
        creator: data.creator ? convertToUser(data.creator) : undefined,
        createdAt: parseDate(data.createdAt),
        updatedAt: parseDate(data.updatedAt),
        title: typeof data.title === 'string' ? data.title : undefined,
        content: typeof data.content === 'string' ? data.content : undefined,
        priority: typeof data.priority === 'boolean' ? data.priority : undefined,
        startTime: parseDate(data.startTime),
        endTime: parseDate(data.endTime),
    };
}

export function convertToDocumentView(documentView: unknown): DocumentView {
    if (typeof documentView === 'string' || typeof documentView === 'number') {
        return { id: parseId(documentView) };
    }
    const data = toRecord(documentView, 'DocumentView');
    return {
        id: parseId(data['@id']),
        document: data.document ? convertToDocument(data.document) : undefined,
        lastViewed: parseDate(data.lastViewed),
    };
}

export function convertToVoteSummary(voteSummary: unknown): VoteSummary {
    const data = toRecord(voteSummary, 'VoteSummary');
    return {
        upvotes: data && typeof data.upvotes === 'number' ? data.upvotes : 0,
        downvotes: data && typeof data.downvotes === 'number' ? data.downvotes : 0,
        sum: data && typeof data.sum === 'number' ? data.sum : 0,
        currentUserVote: data && typeof data.currentUserVote !== 'undefined' ? data.currentUserVote as VoteSummary['currentUserVote'] : 0
    };
}

export function convertToFaqItem(faqItem: unknown): FaqItem {
    if (typeof faqItem === 'string' || typeof faqItem === 'number') {
        return { id: parseId(faqItem) };
    }
    const data = toRecord(faqItem, 'FaqItem');
    return {
        id: parseId(data['@id']),
        question: typeof data.question === 'string' ? data.question : undefined,
        answer: typeof data.answer === 'string' ? data.answer : undefined,
        position: typeof data.position === 'number' ? data.position : undefined,
    };
}

function parseId(urlId: unknown): number {
    if (typeof urlId === 'number') {
        return urlId;
    }
    if (typeof urlId !== 'string') {
        throw new Error('Invalid id: expected string or number');
    }
    // A programme or module fetched with everything below it is named by that address: /api/programs/12/tree.
    const path = urlId.replace(/\/tree$/, '');
    const idString = path.includes('/') ? path.split('/').pop() ?? '' : path;
    const parsed = parseInt(idString, 10);
    if (Number.isNaN(parsed)) {
        throw new Error(`Invalid id value: "${urlId}"`);
    }
    return parsed;
}

// ---------------------------------------------------------------------------------------------
// Study planner. Null fields are left out of the response, so every field has a default.

const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const strOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown, fallback = 0): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const numOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const mark = (value: unknown): StudyPlannerMark => (value === 'event' || value === 'rule' ? value : null);
const records = (value: unknown): ApiRecord[] =>
    Array.isArray(value) ? value.filter((v): v is ApiRecord => typeof v === 'object' && v !== null) : [];

export function convertToStudyPlanner(planner: unknown): StudyPlanner {
    const data = toRecord(planner, 'StudyPlanner');
    const subjects: StudyPlannerSubject[] = records(data.subjects).map((s) => ({
        key: str(s.key),
        label: str(s.label),
        courseId: numOrNull(s.courseId),
        courseCode: strOrNull(s.courseCode),
        nameNl: strOrNull(s.nameNl),
        nameEn: strOrNull(s.nameEn),
    }));
    const events: StudyPlannerEvent[] = records(data.events).map((e) => ({
        uid: str(e.uid),
        date: str(e.date),
        start: str(e.start),
        end: strOrNull(e.end),
        startMin: num(e.startMin),
        endMin: num(e.endMin),
        course: str(e.course),
        code: strOrNull(e.code),
        subject: str(e.subject),
        courseId: numOrNull(e.courseId),
        type: str(e.type, 'other'),
        location: strOrNull(e.location),
        people: strOrNull(e.people),
        done: e.done === true,
        hidden: mark(e.hidden),
        hiddenRule: strOrNull(e.hiddenRule),
        mandatory: mark(e.mandatory),
        mandatoryRule: strOrNull(e.mandatoryRule),
    }));
    const items: StudyPlannerItem[] = records(data.items).map((i) => ({
        id: str(i.id),
        subject: str(i.subject),
        subjectLabel: str(i.subjectLabel),
        kind: i.kind === 'mandatory' ? 'mandatory' : 'deadline',
        title: str(i.title),
        date: str(i.date),
        time: strOrNull(i.time),
        end: strOrNull(i.end),
        note: str(i.note),
        done: strOrNull(i.done),
        createdAt: str(i.createdAt),
    }));
    const rules: StudyPlannerRule[] = records(data.rules).map((r) => ({
        id: str(r.id),
        action: r.action === 'mandatory' ? 'mandatory' : 'hide',
        course: str(r.course),
        weekday: num(r.weekday),
        time: str(r.time),
        location: str(r.location),
    }));
    const vtkEvents: StudyPlannerVtkEvent[] = records(data.vtkEvents).map((v) => ({
        id: str(v.id),
        slug: str(v.slug),
        titleNl: str(v.titleNl),
        titleEn: strOrNull(v.titleEn),
        location: strOrNull(v.location),
        urlNl: str(v.urlNl),
        urlEn: str(v.urlEn),
        allDay: v.allDay === true,
        occurrences: records(v.occurrences).map((o) => ({
            key: str(o.key),
            date: str(o.date),
            endDate: str(o.endDate) || str(o.date),
            start: strOrNull(o.start),
            end: strOrNull(o.end),
            startMin: num(o.startMin),
            endMin: num(o.endMin),
            allDay: o.allDay === true,
            label: strOrNull(o.label),
            location: strOrNull(o.location),
        })),
    }));
    const block = convertStudyPlannerBlok(data.block && typeof data.block === 'object' ? (data.block as ApiRecord) : {});
    return {
        subscribed: data.subscribed === true,
        icsUrl: strOrNull(data.icsUrl),
        feedPath: strOrNull(data.feedPath),
        lastSync: strOrNull(data.lastSync),
        syncError: strOrNull(data.syncError),
        today: str(data.today),
        now: num(data.now),
        subjects,
        events,
        items,
        rules,
        vtkEvents,
        block,
    };
}

function convertStudyPlannerBlok(data: ApiRecord): StudyPlannerBlok {
    return {
        exams: records(data.exams).map((e) => ({
            id: str(e.id),
            subject: str(e.subject),
            subjectLabel: str(e.subjectLabel),
            date: str(e.date),
            time: strOrNull(e.time),
            duration: typeof e.duration === 'number' ? e.duration : null,
        })),
        tasks: records(data.tasks).map((t) => ({
            id: str(t.id),
            date: str(t.date),
            subject: strOrNull(t.subject),
            subjectLabel: strOrNull(t.subjectLabel),
            title: str(t.title),
            done: t.done === true,
        })),
        freeDays: Array.isArray(data.freeDays) ? data.freeDays.filter((d): d is string => typeof d === 'string') : [],
        sessions: records(data.sessions).map((x) => ({
            id: str(x.id),
            date: str(x.date),
            start: str(x.start),
            end: strOrNull(x.end),
        })),
    };
}

export function convertToVtkStudy(value: unknown): VtkStudy {
    const data = toRecord(value, 'VtkStudy');
    const session = data.session && typeof data.session === 'object' ? (data.session as ApiRecord) : null;
    const days: Record<string, number> = {};
    for (const d of records(data.days)) days[str(d.date)] = num(d.seconds);
    return {
        available: data.available === true,
        receivedAt: Date.now(),
        session: session
            ? {
                startedAt: str(session.startedAt),
                seconds: num(session.seconds),
                paused: session.paused === true,
                pausedAt: strOrNull(session.pausedAt),
                maxSeconds: num(session.maxSeconds),
            }
            : null,
        todaySeconds: num(data.todaySeconds),
        dailyGoalMinutes: num(data.dailyGoalMinutes),
        streak: num(data.streak),
        friendsStudying: num(data.friendsStudying),
        today: records(data.today).map((t) => ({ startedAt: str(t.startedAt), endedAt: strOrNull(t.endedAt), seconds: num(t.seconds) })),
        days,
    };
}

export function convertToStudyPlannerVtkOptions(payload: unknown): StudyPlannerVtkOption[] {
    const data = toRecord(payload, 'StudyPlannerVtkEvents');
    return records(data.events).map((e) => ({
        id: str(e.id),
        titleNl: str(e.titleNl),
        titleEn: strOrNull(e.titleEn),
        location: strOrNull(e.location),
        date: str(e.date),
        time: strOrNull(e.time),
        endDate: str(e.endDate) || str(e.date),
        allDay: e.allDay === true,
        series: e.series === true,
        urlNl: str(e.urlNl),
        urlEn: str(e.urlEn),
        inPlanner: e.inPlanner === true,
    }));
}

// ---------------------------------------------------------------------------------------------
// POC polls of the VTK website (GET /api/vtk_polls). Plain JSON, not Hydra.

const POLL_KINDS: VtkPollQuestionKind[] = ['YES_NO', 'SCORE', 'OPEN'];

export function convertToVtkPolls(value: unknown): VtkPolls {
    const data = toRecord(value, 'VtkPolls');
    return {
        available: data.available === true,
        missingProgramme: data.missingProgramme === true,
        polls: records(data.polls).map((poll): VtkPoll => {
            const answers: Record<string, VtkPollAnswer> = {};
            const rawAnswers = poll.answers;
            if (rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers)) {
                for (const [questionId, answer] of Object.entries(rawAnswers as ApiRecord)) {
                    if (answer && typeof answer === 'object') {
                        const record = answer as ApiRecord;
                        answers[questionId] = { value: numOrNull(record.value), text: strOrNull(record.text) };
                    }
                }
            }
            return {
                id: str(poll.id),
                title: str(poll.title),
                askedBy: str(poll.askedBy),
                openUntil: str(poll.openUntil),
                lead: str(poll.lead),
                thanks: str(poll.thanks),
                anonymous: str(poll.anonymous),
                closesAt: new Date(str(poll.closesAt)),
                answered: poll.answered === true,
                questions: records(poll.questions)
                    .filter((question) => POLL_KINDS.includes(question.kind as VtkPollQuestionKind))
                    .map((question) => ({
                        id: str(question.id),
                        kind: question.kind as VtkPollQuestionKind,
                        text: str(question.text),
                        low: strOrNull(question.low),
                        high: strOrNull(question.high),
                    })),
                answers,
            };
        }),
    };
}

const NOTIFICATION_TYPES: AppNotificationType[] = ['document', 'course_comment', 'exam', 'exam_questions'];

/** GET /api/notifications. Items of a kind this frontend does not know yet are left out. */
export function convertToNotificationFeed(value: unknown): NotificationFeed {
    const data = toRecord(value, 'NotificationFeed');
    const items = records(data.items).flatMap((item): AppNotification[] => {
        const type = NOTIFICATION_TYPES.find((known) => known === item.type);
        if (!type) return [];
        const course = item.course && typeof item.course === 'object' ? item.course as ApiRecord : {};
        const document = item.document && typeof item.document === 'object' ? item.document as ApiRecord : null;
        const exam = item.exam && typeof item.exam === 'object' ? item.exam as ApiRecord : null;
        const comment = item.comment && typeof item.comment === 'object' ? item.comment as ApiRecord : null;
        const period = EXAM_PERIODS.find((known) => known === exam?.period);

        return [{
            id: num(item.id),
            type,
            count: num(item.count, 1),
            read: item.read === true,
            createdAt: parseDate(item.createdAt) ?? new Date(0),
            updatedAt: parseDate(item.updatedAt) ?? parseDate(item.createdAt) ?? new Date(0),
            course: { id: num(course.id), code: str(course.code), name: str(course.name) },
            document: document ? { id: num(document.id), name: str(document.name) } : null,
            exam: exam && period ? { id: num(exam.id), academicYear: str(exam.academicYear), period } : null,
            comment: comment ? { id: num(comment.id), excerpt: str(comment.excerpt) } : null,
        }];
    });

    return {
        unreadCount: num(data.unreadCount),
        mutedCourseIds: (asArray(data.mutedCourseIds) ?? []).filter((id): id is number => typeof id === 'number'),
        items,
    };
}

const EXCHANGE_SCHEMES: ExchangeScheme[] = ['erasmus', 'semp', 'bilateral', 'belgium'];
const stringList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

function convertToExchangeDestination(value: unknown): ExchangeDestination {
    const data = toRecord(value, 'ExchangeDestination');
    return {
        id: num(data.id),
        name: str(data.name),
        city: str(data.city),
        country: str(data.country),
        scheme: EXCHANGE_SCHEMES.find((scheme) => scheme === data.scheme) ?? 'erasmus',
        programs: stringList(data.programs),
        allPrograms: data.allPrograms === true,
        source: data.source === 'wiki' || data.source === 'student' ? data.source : 'faculty',
        approved: data.approved !== false,
        reportCount: num(data.reportCount),
        lastYear: typeof data.lastYear === 'string' ? data.lastYear : null,
        website: typeof data.website === 'string' ? data.website : null,
    };
}

function convertToExchangeReport(value: unknown): ExchangeReport {
    const data = toRecord(value, 'ExchangeReport');
    const sectionsRaw = data.sections && typeof data.sections === 'object' ? data.sections as ApiRecord : {};
    const sections: ExchangeReport['sections'] = {};
    for (const topic of EXCHANGE_TOPICS) {
        const text = sectionsRaw[topic];
        if (typeof text === 'string' && text.trim() !== '') sections[topic] = text;
    }
    const helpfulRaw = data.helpful && typeof data.helpful === 'object' ? data.helpful as ApiRecord : {};

    return {
        id: num(data.id),
        academicYear: str(data.academicYear),
        phase: str(data.phase),
        period: str(data.period),
        program: str(data.program),
        sections,
        courses: records(data.courses).map((course) => ({
            name: str(course.name),
            code: str(course.code),
            equivalent: str(course.equivalent),
            text: str(course.text),
        })),
        files: records(data.files).map((file) => ({
            id: num(file.id),
            name: str(file.name),
            extension: str(file.extension),
            size: num(file.size),
        })),
        author: typeof data.author === 'string' ? data.author : null,
        contactEmail: typeof data.contactEmail === 'string' ? data.contactEmail : null,
        helpful: Object.fromEntries(Object.entries(helpfulRaw).map(([part, count]) => [part, num(count)])),
        myHelpful: stringList(data.myHelpful),
        mine: data.mine === true,
        underReview: data.underReview === true,
    };
}

export function convertToExchangeOverview(value: unknown): ExchangeOverview {
    const data = toRecord(value, 'ExchangeOverview');
    return {
        destinations: records(data.destinations).map(convertToExchangeDestination),
        recent: records(data.recent).flatMap((item): ExchangeRecent[] => {
            const topic = EXCHANGE_TOPICS.find((known) => known === item.topic);
            const destination = item.destination && typeof item.destination === 'object' ? item.destination as ApiRecord : null;
            if (!topic || !destination) return [];
            return [{
                reportId: num(item.reportId),
                destination: { id: num(destination.id), name: str(destination.name) },
                topic,
                excerpt: str(item.excerpt),
                academicYear: str(item.academicYear),
                program: str(item.program),
            }];
        }),
    };
}

export function convertToExchangeDestinationDetail(value: unknown): ExchangeDestinationDetail {
    const data = toRecord(value, 'ExchangeDestinationDetail');
    return {
        destination: convertToExchangeDestination(data.destination),
        reports: records(data.reports).map(convertToExchangeReport),
        nearby: records(data.nearby).map(convertToExchangeDestination),
        pendingSuggestions: records(data.pendingSuggestions).flatMap((item) => (
            item.action === 'add' || item.action === 'remove' ? [{ program: str(item.program), action: item.action }] : []
        )),
    };
}

function convertToAthensUniversity(value: unknown): AthensUniversity {
    const data = toRecord(value, 'AthensUniversity');
    return {
        id: num(data.id),
        name: str(data.name),
        city: str(data.city),
        country: str(data.country),
        erasmusDestinationId: numOrNull(data.erasmusDestinationId),
    };
}

function convertToAthensCourse(value: unknown): AthensCourse {
    const data = toRecord(value, 'AthensCourse');
    return {
        id: num(data.id),
        code: str(data.code),
        title: str(data.title),
        evaluation: str(data.evaluation),
        programs: stringList(data.programs),
        universityId: num(data.universityId),
        reviewCount: num(data.reviewCount),
        rating: numOrNull(data.rating),
        myStars: numOrNull(data.myStars),
        onRegister: data.onRegister === true,
    };
}

const REGISTER_TEXT_FIELDS = [
    'type', 'language', 'minimumYear', 'location', 'address', 'city', 'professors', 'otherProfessors',
    'prerequisites', 'objectives', 'programme', 'exam', 'activitiesStart', 'activitiesCost', 'activities',
] as const;

function convertToAthensRegisterInfo(value: unknown): AthensRegisterInfo | null {
    if (!value || typeof value !== 'object') return null;
    const data = value as ApiRecord;
    const text = Object.fromEntries(REGISTER_TEXT_FIELDS.map((field) => [field, str(data[field]).trim()])) as Record<typeof REGISTER_TEXT_FIELDS[number], string>;
    return {
        ...text,
        url: str(data.url),
        onList: data.onList === true,
        session: str(data.session),
        fetched: str(data.fetched),
        categories: stringList(data.categories),
    };
}

function athensSections<K extends string>(value: unknown, topics: readonly K[]): Partial<Record<K, string>> {
    const raw = value && typeof value === 'object' ? value as ApiRecord : {};
    const sections: Partial<Record<K, string>> = {};
    for (const topic of topics) {
        const text = raw[topic];
        if (typeof text === 'string' && text.trim() !== '') sections[topic] = text;
    }
    return sections;
}

function convertToAthensReview(value: unknown): AthensReview {
    const data = toRecord(value, 'AthensReview');
    return {
        id: num(data.id),
        session: str(data.session),
        program: str(data.program),
        rating: num(data.rating, 3),
        sections: athensSections(data.sections, ATHENS_TOPICS),
        author: strOrNull(data.author),
        contactEmail: strOrNull(data.contactEmail),
        mine: data.mine === true,
        underReview: data.underReview === true,
        createdAt: str(data.createdAt),
    };
}

export function convertToAthensOverview(value: unknown): AthensOverview {
    const data = toRecord(value, 'AthensOverview');
    return {
        edition: str(data.edition),
        published: str(data.published),
        source: str(data.source),
        sessions: records(data.sessions).map((session) => ({
            start: str(session.start),
            end: str(session.end),
            deadline: strOrNull(session.deadline),
            registrationOpens: strOrNull(session.registrationOpens),
        })),
        universities: records(data.universities).map(convertToAthensUniversity),
        courses: records(data.courses).map(convertToAthensCourse),
        recent: records(data.recent).flatMap((item) => {
            const topic = ATHENS_TOPICS.find((known) => known === item.topic);
            const course = item.course && typeof item.course === 'object' ? item.course as ApiRecord : null;
            if (!topic || !course) return [];
            return [{
                reviewId: num(item.reviewId),
                course: { id: num(course.id), code: str(course.code), title: str(course.title) },
                university: str(item.university),
                topic,
                excerpt: str(item.excerpt),
                session: str(item.session),
                program: str(item.program),
                rating: num(item.rating, 3),
            }];
        }),
        register: data.register && typeof data.register === 'object'
            ? { session: str((data.register as ApiRecord).session), fetched: str((data.register as ApiRecord).fetched), source: str((data.register as ApiRecord).source) }
            : null,
    };
}

export function convertToAthensCourseDetail(value: unknown): AthensCourseDetail {
    const data = toRecord(value, 'AthensCourseDetail');
    const course = toRecord(data.course, 'AthensCourse');
    return {
        course: {
            ...convertToAthensCourse(course),
            active: course.active !== false,
            firstEdition: str(course.firstEdition),
            lastEdition: str(course.lastEdition),
        },
        university: convertToAthensUniversity(data.university),
        reviews: records(data.reviews).map(convertToAthensReview),
        siblings: records(data.siblings).map(convertToAthensCourse),
        elsewhere: records(data.elsewhere).map((item) => {
            const other = item.course && typeof item.course === 'object' ? item.course as ApiRecord : {};
            return {
                reviewId: num(item.reviewId),
                course: { id: num(other.id), title: str(other.title), active: other.active !== false },
                session: str(item.session),
                program: str(item.program),
                sections: athensSections(item.sections, ['city', 'practical'] as const),
            };
        }),
        register: convertToAthensRegisterInfo(data.register),
    };
}

function convertToToledoCourse(value: unknown): ToledoCourse {
    const data = toRecord(value, 'ToledoCourse');
    return {
        id: num(data.id),
        code: str(data.code),
        name: str(data.name),
        nameNl: str(data.nameNl),
        nameEn: str(data.nameEn),
    };
}

export function convertToToledoOverview(value: unknown): ToledoCourseCount[] {
    const data = toRecord(value, 'ToledoOverview');
    return records(data.courses).map((course) => ({
        ...convertToToledoCourse(course),
        files: num(course.files),
        links: num(course.links),
    }));
}

export function convertToToledoCourseDetail(value: unknown): ToledoCourseDetail {
    const data = toRecord(value, 'ToledoCourseDetail');
    return {
        course: convertToToledoCourse(data.course),
        items: records(data.items).map((item) => ({
            id: num(item.id),
            title: str(item.title),
            url: typeof item.url === 'string' ? item.url : null,
            extension: typeof item.extension === 'string' ? item.extension : null,
            size: numOrNull(item.size),
            addedOn: str(item.addedOn),
        })),
    };
}
