import ExamQuestionView from '@/components/exam/ExamQuestionView';
import { isChangeOrigin } from '@tiptap/extension-collaboration';
import { DOMSerializer, NodeRange, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { getTextBetween, getTextSerializersFromSchema, type Range as TextRange } from '@tiptap/core';
import { mergeAttributes, Node, ReactNodeViewRenderer, type Editor } from '@tiptap/react';

export const EXAM_QUESTION = 'examQuestion';
export const MAX_QUESTION_TITLE = 80;

declare module '@tiptap/react' {
    interface Commands<ReturnType> {
        examQuestion: {
            /**
             * Adds an empty question after the block the cursor is in, or at the end when
             * `atEnd` is set, and puts the cursor in it. An empty paragraph there is replaced
             * rather than left behind.
             */
            insertExamQuestion: (options?: { atEnd?: boolean; sittingId?: string | null }) => ReturnType;
            /**
             * Adds a free top-level paragraph at the end of the document (outside question cards)
             * for section headings or general notes, or focuses an existing trailing empty one.
             */
            insertExamTextBlock: () => ReturnType;
            /** Swaps the question at `pos` with the visible block before (-1) or after (1) it. */
            moveExamQuestion: (pos: number, direction: -1 | 1, sittingId?: string | null) => ReturnType;
            /** Moves the top-level question at `pos` to top-level child index `targetIndex`. */
            moveExamQuestionToIndex: (pos: number, targetIndex: number) => ReturnType;
            /** Sets or clears the optional title shown next to "Vraag N". */
            setExamQuestionTitle: (pos: number, title: string) => ReturnType;
            /** Marks or unmarks that the question at `pos` came up on this day. */
            toggleExamQuestionSitting: (pos: number, sittingId: string) => ReturnType;
            /** Forgets a day on every question, after the day itself was removed. */
            removeSittingFromQuestions: (sittingId: string) => ReturnType;
            /** Removes the question identified by `uid` (or `pos` as fallback when uid is null). */
            deleteExamQuestion: (target: { uid: string | null; pos: number }) => ReturnType;
        };
    }
}

export interface ExamQuestionPlaceholders {
    emptyDoc: string;
    emptyQuestion: string;
    emptyTextBlock: string;
}

type ExamQuestionStorage = {
    activeSittingId: string | null;
    placeholders: ExamQuestionPlaceholders | null;
    /** "Vraag" or "Question", for the heading a copied question takes along. */
    questionLabel: string;
};

declare module '@tiptap/core' {
    interface Storage {
        examQuestion: ExamQuestionStorage;
    }
}

function sittingsOf(node: ProseMirrorNode): string[] {
    const value: unknown = node.attrs.sittings;
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

/** Whether a top-level block is shown when filtering by `sittingId` (null = all shown). */
export function isNodeVisibleInSitting(node: ProseMirrorNode, sittingId: string | null): boolean {
    if (sittingId === null) {
        return true;
    }
    return node.type.name === EXAM_QUESTION && sittingsOf(node).includes(sittingId);
}

/**
 * The top-level child index of the previous (-1) or next (1) block visible in `sittingId`, or
 * null when `index` is already at that edge.
 */
export function findNeighborInSitting(
    doc: ProseMirrorNode,
    index: number,
    direction: -1 | 1,
    sittingId: string | null,
): number | null {
    for (let i = index + direction; i >= 0 && i < doc.childCount; i += direction) {
        if (isNodeVisibleInSitting(doc.child(i), sittingId)) {
            return i;
        }
    }
    return null;
}

export interface ReusableExamQuestion {
    pos: number;
    uid: string | null;
    number: number;
    title: string;
    text: string;
    imageCount: number;
    sittings: string[];
}

function previewTextAndImages(node: ProseMirrorNode): { text: string; imageCount: number } {
    const parts: string[] = [];
    let imageCount = 0;
    node.descendants((child) => {
        if (child.isText) {
            if (child.text) {
                parts.push(child.text);
            }
            return false;
        }
        if (child.type.name === 'hardBreak') {
            parts.push(' ');
            return false;
        }
        if (child.type.name === 'inlineMath' || child.type.name === 'blockMath') {
            const latex = typeof child.attrs.latex === 'string' ? child.attrs.latex.trim() : '';
            if (latex !== '') {
                parts.push(child.type.name === 'blockMath' ? ` $$${latex}$$ ` : `$${latex}$`);
            }
            return false;
        }
        if (child.type.name === 'examImage') {
            imageCount++;
            return false;
        }
        if (child.isBlock && parts.length > 0 && !parts[parts.length - 1].endsWith(' ')) {
            parts.push(' ');
        }
        return true;
    });
    return {
        text: parts.join('').replace(/\s+/g, ' ').trim(),
        imageCount,
    };
}

/**
 * Questions in `doc` that are not yet marked with `sittingId`, in document order, so a student
 * filling in another sitting can link an existing question into it instead of retyping it.
 */
export function reusableQuestionsForSitting(doc: ProseMirrorNode, sittingId: string): ReusableExamQuestion[] {
    const list: ReusableExamQuestion[] = [];
    let number = 0;
    doc.forEach((node, offset) => {
        if (node.type.name !== EXAM_QUESTION) {
            return;
        }
        number++;
        const sittings = sittingsOf(node);
        if (sittings.includes(sittingId)) {
            return;
        }
        const uid = typeof node.attrs.id === 'string' ? node.attrs.id : null;
        const title = typeof node.attrs.title === 'string' ? node.attrs.title.trim() : '';
        const { text, imageCount } = previewTextAndImages(node);
        list.push({ pos: offset, uid, number, title, text, imageCount, sittings });
    });
    return list;
}

/** How many questions are marked as having come up on this day. */
export function countQuestionsWithSitting(doc: ProseMirrorNode, sittingId: string): number {
    let count = 0;
    doc.forEach((node) => {
        if (node.type.name === EXAM_QUESTION && sittingsOf(node).includes(sittingId)) {
            count++;
        }
    });
    return count;
}

/** Total number of questions in `doc` and how many are tagged with each sitting id. */
export function countQuestionsBySitting(doc: ProseMirrorNode): { total: number; bySitting: Record<string, number> } {
    let total = 0;
    const bySitting: Record<string, number> = {};
    doc.forEach((node) => {
        if (node.type.name !== EXAM_QUESTION) {
            return;
        }
        total++;
        for (const id of new Set(sittingsOf(node))) {
            bySitting[id] = (bySitting[id] ?? 0) + 1;
        }
    });
    return { total, bySitting };
}

/**
 * Whether a question holds no title, no text, and no embedded leaf/atom nodes (images, formulas,
 * horizontal rules). Used to let completely blank cards delete without a confirmation dialog.
 */
export function isQuestionEmpty(node: ProseMirrorNode): boolean {
    if (typeof node.attrs.title === 'string' && node.attrs.title.trim() !== '') {
        return false;
    }
    if (node.textContent.trim() !== '') {
        return false;
    }
    let hasContentAtom = false;
    node.descendants((child) => {
        if (child.isAtom && !child.isText && child.type.name !== 'hardBreak') {
            hasContentAtom = true;
            return false;
        }
        return !hasContentAtom;
    });
    return !hasContentAtom;
}

/** 1-based number of the question at `pos` in "Alle vragen" order, matching the CSS counter. */
export function questionNumberAt(doc: ProseMirrorNode, pos: number): number {
    let number = 0;
    doc.forEach((node, offset) => {
        if (node.type.name === EXAM_QUESTION && offset <= pos) {
            number++;
        }
    });
    return number;
}

export function setExamQuestionSittingFilter(editor: Editor, sittingId: string | null) {
    if (!editor.storage.examQuestion) {
        return;
    }
    if (editor.storage.examQuestion.activeSittingId === sittingId) {
        return;
    }
    editor.storage.examQuestion.activeSittingId = sittingId;
    if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta('examPlaceholders', true));
    }
}

/** The word in front of a question's number when questions are copied out of the editor. */
export function setExamQuestionLabel(editor: Editor, label: string) {
    if (editor.storage.examQuestion) {
        editor.storage.examQuestion.questionLabel = label;
    }
}

/**
 * The heading a copied question takes along, as its card shows it: "Vraag 3: Mondeling". Number
 * and title are no content of the question (the card draws them around it), so without this a
 * copy of several questions came out as their texts run together, with no telling where one
 * ended. Numbered among the questions on screen, like the counter; one the day filter hides
 * gets no number.
 */
function copiedHeading(
    doc: ProseMirrorNode,
    isThis: (node: ProseMirrorNode, offset: number) => boolean,
    storage: ExamQuestionStorage,
): string | null {
    let number = 0;
    let heading: string | null = null;
    doc.forEach((node, offset) => {
        if (heading !== null || node.type.name !== EXAM_QUESTION) {
            return;
        }
        const shown = storage.activeSittingId === null || sittingsOf(node).includes(storage.activeSittingId);
        if (shown) {
            number++;
        }
        if (!isThis(node, offset)) {
            return;
        }
        const title = typeof node.attrs.title === 'string' ? node.attrs.title.trim() : '';
        const label = shown ? `${storage.questionLabel} ${number}` : storage.questionLabel;
        heading = title !== '' ? `${label}: ${title}` : label;
    });
    return heading;
}

export function setExamQuestionPlaceholders(
    editor: Editor,
    placeholders: { emptyDoc: string; emptyQuestion: string; emptyTextBlock: string } | null,
) {
    if (!editor.storage.examQuestion) {
        return;
    }
    editor.storage.examQuestion.placeholders = placeholders;
    if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta('examPlaceholders', true));
    }
}

/** A document nobody wrote in yet: the editor shows it as one empty paragraph. */
function isEmptyDocument(doc: ProseMirrorNode): boolean {
    const only = doc.childCount === 1 ? doc.firstChild : null;
    return only !== null && only.type.name === 'paragraph' && only.content.size === 0;
}

export function hasExamQuestion(doc: ProseMirrorNode): boolean {
    let found = false;
    doc.forEach((node) => {
        found ||= node.type.name === EXAM_QUESTION;
    });
    return found;
}

/**
 * One question of an exam reconstruction: any block content (text, lists, math, code), the days
 * it came up on (`sittings`, ids from the document's "sittings" array), and a permanent `id`
 * from the UniqueID extension that later features (comments, "I had this too") attach to.
 *
 * Questions only live at the top level of the document, between free blocks for general notes,
 * and are numbered with a CSS counter (see .exam-question in globals.css), so numbers follow
 * reordering without anyone renumbering. The collab server has no copy of this schema: it keeps
 * questions as plain Yjs XML (see collab/README.md).
 */
export const ExamQuestion = Node.create<object, ExamQuestionStorage>({
    name: EXAM_QUESTION,
    content: 'block+',
    defining: true,
    isolating: true,
    draggable: false,

    addStorage() {
        return { activeSittingId: null, placeholders: null, questionLabel: 'Vraag' };
    },

    addAttributes() {
        return {
            title: {
                default: '',
                parseHTML: (element) => (element.getAttribute('data-title') ?? '').trim().slice(0, MAX_QUESTION_TITLE),
                renderHTML: (attributes) => {
                    const title = typeof attributes.title === 'string' ? attributes.title.trim() : '';
                    return title !== '' ? { 'data-title': title } : {};
                },
            },
            sittings: {
                default: [],
                parseHTML: (element) => {
                    try {
                        const parsed: unknown = JSON.parse(element.getAttribute('data-sittings') ?? '[]');
                        return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
                    } catch {
                        return [];
                    }
                },
                renderHTML: (attributes) => ({ 'data-sittings': JSON.stringify(attributes.sittings ?? []) }),
            },
        };
    },

    parseHTML() {
        return [{
            tag: 'section[data-exam-question]',
            // A copied question carries its heading beside a body (see the clipboard below): only
            // the body is the question, or pasting it back would write "Vraag 3" into its text.
            contentElement: (dom) => (dom as HTMLElement).querySelector<HTMLElement>(':scope > [data-exam-question-body]') ?? (dom as HTMLElement),
        }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['section', mergeAttributes(HTMLAttributes, { 'data-exam-question': '' }), 0];
    },

    // Copied as text, each question starts with its heading. Not when the copy lies within one
    // question: a sentence copied out of it is just that sentence.
    renderText({ node, pos, ...props }) {
        const editor = this.editor;
        if (!editor) {
            return node.textContent;
        }
        const { range } = props as { range?: TextRange };
        const from = range ? Math.max(0, range.from - pos - 1) : 0;
        const to = range ? Math.min(node.content.size, range.to - pos - 1) : node.content.size;
        const text = getTextBetween(node, { from, to }, { textSerializers: getTextSerializersFromSchema(editor.schema) });
        const within = range !== undefined && range.from > pos && range.to < pos + node.nodeSize;
        if (within) {
            return text;
        }
        const heading = copiedHeading(editor.state.doc, (_, offset) => offset === pos, editor.storage.examQuestion);
        return heading === null ? text : `${heading}\n${text}`;
    },

    addKeyboardShortcuts() {
        const jumpVisibleQuestion = (direction: -1 | 1): boolean => {
            const activeSittingId = this.storage.activeSittingId;
            if (activeSittingId === null) {
                return false;
            }
            const { state, view } = this.editor;
            const { doc, selection } = state;
            if (!selection.empty) {
                return false;
            }
            const atEdge = view.endOfTextblock(direction === -1 ? 'up' : 'down');
            if (!atEdge) {
                return false;
            }
            if (selection.$from.depth < 2) {
                return true;
            }
            const topIndex = selection.$from.index(0);
            const topStart = selection.$from.start(1);
            const topEnd = selection.$from.end(1);
            const atQuestionBoundary = direction === -1
                ? selection.$from.before(2) <= topStart
                : selection.$from.after(2) >= topEnd;
            if (!atQuestionBoundary) {
                return false;
            }

            const neighborIndex = findNeighborInSitting(doc, topIndex, direction, activeSittingId);
            if (neighborIndex === null) {
                // Keep caret inside the visible sitting instead of stepping into a hidden block.
                return true;
            }
            let neighborOffset = 0;
            for (let i = 0; i < neighborIndex; i++) {
                neighborOffset += doc.child(i).nodeSize;
            }
            const neighbor = doc.child(neighborIndex);
            const targetPos = direction === -1
                ? neighborOffset + neighbor.nodeSize - 1
                : neighborOffset + 1;
            const tr = state.tr.setSelection(TextSelection.near(doc.resolve(targetPos), direction === -1 ? -1 : 1));
            view.dispatch(tr.scrollIntoView());
            return true;
        };

        return {
            // A new question right after the one you are typing in.
            'Mod-Shift-Enter': () => this.editor.commands.insertExamQuestion(),
            // Keep Ctrl/Cmd+A inside the current question so a filtered view can never select
            // and wipe CSS-hidden questions from other days.
            'Mod-a': () => {
                const { state, view } = this.editor;
                const { doc, selection } = state;
                if (selection.$from.depth >= 1 && selection.$from.node(1).type.name === EXAM_QUESTION) {
                    const start = selection.$from.start(1);
                    const end = selection.$from.end(1);
                    view.dispatch(state.tr.setSelection(TextSelection.create(doc, start, end)));
                    return true;
                }
                if (this.storage.activeSittingId !== null) {
                    return true;
                }
                return false;
            },
            ArrowUp: () => jumpVisibleQuestion(-1),
            ArrowDown: () => jumpVisibleQuestion(1),
        };
    },

    addNodeView() {
        return ReactNodeViewRenderer(ExamQuestionView, { as: 'section', className: 'exam-question' });
    },

    addProseMirrorPlugins() {
        const type = this.type;
        const editor = this.editor;
        const storage = this.storage;
        const firstQuestionKey = new PluginKey<{ shouldWrap: boolean }>('examFirstQuestion');
        const placeholdersKey = new PluginKey('examPlaceholders');

        const wrapFirstQuestion = (view: EditorView) => {
            if (view.isDestroyed || !view.editable || view.composing) {
                return;
            }
            const pluginState = firstQuestionKey.getState(view.state);
            const { doc } = view.state;
            if (!pluginState?.shouldWrap || isEmptyDocument(doc) || hasExamQuestion(doc)) {
                return;
            }
            const sittings = storage.activeSittingId ? [storage.activeSittingId] : [];
            view.dispatch(view.state.tr.wrap(
                new NodeRange(doc.resolve(0), doc.resolve(doc.content.size), 0),
                [{ type, attrs: { sittings } }],
            ));
        };

        // The same heading on the HTML copy, which is what Word or Google Docs paste. Found by
        // the question's permanent id: a question cut off by the selection is a copy of the node.
        const base = DOMSerializer.fromSchema(editor.schema);
        const clipboardSerializer = new DOMSerializer({
            ...base.nodes,
            [EXAM_QUESTION]: (node) => {
                const uid = typeof node.attrs.id === 'string' ? node.attrs.id : null;
                const heading = copiedHeading(
                    editor.state.doc,
                    (candidate) => candidate === node || (uid !== null && candidate.attrs.id === uid),
                    storage,
                );
                const [tag, attrs] = base.nodes[EXAM_QUESTION](node) as [string, Record<string, string>];
                return [
                    tag,
                    attrs,
                    ...(heading === null ? [] : [['p', { 'data-exam-question-heading': '' }, ['strong', heading]]]),
                    ['div', { 'data-exam-question-body': '' }, 0],
                ];
            },
        }, base.marks);

        const textSerializers = getTextSerializersFromSchema(editor.schema);

        /*
         * A read-only reconstruction (a locked exam) is copied from what is selected on the page.
         * ProseMirror copies from its own selection, and while the editor cannot be edited it only
         * follows a selection that starts and ends inside it: one dragged from the title, past the
         * last question, or Cmd+A was left to the browser, which knows no "Vraag N" (a CSS counter)
         * and no title. The copy event may not even reach the editor then, so this listens on the
         * document, before ProseMirror, and gives the same copy: the questions with their headings,
         * and whatever was selected around them as it stands.
         */
        const copySelection = (view: EditorView, event: ClipboardEvent) => {
            if (!event.clipboardData || view.isDestroyed) {
                return;
            }
            const dom = view.dom;
            const page = dom.ownerDocument;
            const selection = page.getSelection();
            if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
                return;
            }
            const range = selection.getRangeAt(0);
            if (!range.intersectsNode(dom)) {
                return;
            }
            const startsInside = dom.contains(range.startContainer);
            const endsInside = dom.contains(range.endContainer);
            // In an editor that can be edited, ProseMirror follows the selection and copies it itself.
            if (view.editable && startsInside && endsInside) {
                return;
            }

            const { doc } = view.state;
            let from: number;
            let to: number;
            try {
                from = startsInside ? view.posAtDOM(range.startContainer, range.startOffset) : 0;
                to = endsInside ? view.posAtDOM(range.endContainer, range.endOffset) : doc.content.size;
            } catch {
                return;
            }
            // Begun on a question's heading (or before its first letter): the whole question, heading
            // and all. Ended on the next one's heading: up to that question, not an empty one.
            const $from = doc.resolve(from);
            if ($from.depth >= 1 && $from.node(1).type === type && from <= $from.start(1) + 1) {
                from = $from.before(1);
            }
            const $to = doc.resolve(to);
            if ($to.depth >= 1 && $to.node(1).type === type && to <= $to.start(1) + 1) {
                to = $to.before(1);
            }

            const parts: { html: string; text: string }[] = [];
            const outside = (part: Range) => {
                if (part.collapsed) {
                    return;
                }
                const holder = page.createElement('div');
                holder.appendChild(part.cloneContents());
                // As the page shows it, with its line breaks: a Range's own toString() runs
                // the blocks together. Selected for a moment to read it, then put back.
                selection.removeAllRanges();
                selection.addRange(part);
                const text = selection.toString().trim();
                selection.removeAllRanges();
                selection.addRange(range);
                if (text !== '') {
                    parts.push({ html: holder.innerHTML, text });
                }
            };
            if (!startsInside) {
                const before = page.createRange();
                before.setStart(range.startContainer, range.startOffset);
                before.setEndBefore(dom);
                outside(before);
            }
            if (from < to) {
                const holder = page.createElement('div');
                holder.appendChild(clipboardSerializer.serializeFragment(doc.slice(from, to).content, { document: page }));
                const text = getTextBetween(doc, { from, to }, { textSerializers });
                parts.push({ html: holder.innerHTML, text });
            }
            if (!endsInside) {
                const after = page.createRange();
                after.setStartAfter(dom);
                after.setEnd(range.endContainer, range.endOffset);
                outside(after);
            }
            if (parts.length === 0) {
                return;
            }

            event.preventDefault();
            // ProseMirror would otherwise copy its own (stale) selection over this.
            event.stopPropagation();
            event.clipboardData.clearData();
            event.clipboardData.setData('text/html', parts.map((part) => part.html).join(''));
            event.clipboardData.setData('text/plain', parts.map((part) => part.text).join('\n\n'));
        };

        return [
            new Plugin({
                key: new PluginKey('examQuestionClipboard'),
                props: { clipboardSerializer },
                view: (view) => {
                    const page = view.dom.ownerDocument;
                    const onCopy = (event: ClipboardEvent) => copySelection(view, event);
                    page.addEventListener('copy', onCopy, true);
                    return {
                        destroy: () => page.removeEventListener('copy', onCopy, true),
                    };
                },
            }),
            new Plugin<{ shouldWrap: boolean }>({
                key: firstQuestionKey,
                /*
                 * The first thing written into an empty reconstruction becomes question 1: left as
                 * a loose block, it would count as no question, stay out of search, and take no
                 * comments. It is converted as it is written, not when the page opens: everyone
                 * opening a new exam at once would each add an empty question, which Yjs keeps
                 * side by side. Edits from other people are theirs to convert.
                 *
                 * Wrapping happens in a microtask from `view.update()` rather than in
                 * `appendTransaction`: in `@tiptap/y-tiptap`, a text edit does not sync into the
                 * Yjs fragment until `view.update()`, so appending a structural `wrap` inside the
                 * same `state.apply()` makes `mapPositionMigration` read unsynced text and throw
                 * (which aborts the transaction and makes typed letters disappear when the doc
                 * already holds an empty `<paragraph/>`, e.g. after deleting the last question).
                 */
                state: {
                    init: () => ({ shouldWrap: false }),
                    apply: (tr, value, oldState, newState) => {
                        if (hasExamQuestion(newState.doc) || isEmptyDocument(newState.doc)) {
                            return value.shouldWrap ? { shouldWrap: false } : value;
                        }
                        if (tr.docChanged && !isChangeOrigin(tr) && isEmptyDocument(oldState.doc)) {
                            return { shouldWrap: true };
                        }
                        return value;
                    },
                },
                view: () => {
                    let scheduled = false;
                    return {
                        update(view) {
                            if (scheduled || view.composing || !firstQuestionKey.getState(view.state)?.shouldWrap) {
                                return;
                            }
                            scheduled = true;
                            queueMicrotask(() => {
                                scheduled = false;
                                wrapFirstQuestion(view);
                            });
                        },
                    };
                },
                props: {
                    handleDOMEvents: {
                        compositionend(view) {
                            if (firstQuestionKey.getState(view.state)?.shouldWrap) {
                                queueMicrotask(() => wrapFirstQuestion(view));
                            }
                            return false;
                        },
                    },
                },
            }),
            new Plugin({
                key: placeholdersKey,
                props: {
                    decorations(state) {
                        const placeholders = storage.placeholders;
                        if (!editor.isEditable || !placeholders) {
                            return null;
                        }
                        const { doc } = state;
                        const decorations: Decoration[] = [];
                        if (isEmptyDocument(doc)) {
                            const first = doc.firstChild;
                            if (first) {
                                decorations.push(Decoration.node(0, first.nodeSize, {
                                    class: 'exam-placeholder',
                                    'data-placeholder': placeholders.emptyDoc,
                                }));
                            }
                        } else {
                            const activeSittingId = storage.activeSittingId;
                            doc.forEach((child, offset) => {
                                if (
                                    child.type.name === EXAM_QUESTION
                                    && isNodeVisibleInSitting(child, activeSittingId)
                                    && child.childCount === 1
                                    && child.firstChild?.type.name === 'paragraph'
                                    && child.firstChild.content.size === 0
                                ) {
                                    decorations.push(Decoration.node(
                                        offset + 1,
                                        offset + 1 + child.firstChild.nodeSize,
                                        {
                                            class: 'exam-placeholder',
                                            'data-placeholder': placeholders.emptyQuestion,
                                        },
                                    ));
                                } else if (
                                    activeSittingId === null
                                    && child.type.name === 'paragraph'
                                    && child.content.size === 0
                                ) {
                                    decorations.push(Decoration.node(
                                        offset,
                                        offset + child.nodeSize,
                                        {
                                            class: 'exam-placeholder',
                                            'data-placeholder': placeholders.emptyTextBlock,
                                        },
                                    ));
                                }
                            });
                        }
                        return DecorationSet.create(doc, decorations);
                    },
                },
            }),
        ];
    },

    addCommands() {
        return {
            insertExamQuestion: (options) => ({ editor, state, tr, dispatch }) => {
                if (!editor.isEditable) {
                    return false;
                }
                const { doc, schema, selection } = state;
                let from = doc.content.size;
                let to = from;
                let index = doc.childCount - 1;

                if (!options?.atEnd) {
                    if (selection.$from.depth > 0) {
                        from = selection.$from.after(1);
                        to = from;
                        index = selection.$from.index(0);
                    } else if (selection instanceof NodeSelection) {
                        from = selection.to;
                        to = from;
                        index = selection.$from.index(0);
                    }
                }

                // The block to replace or follow: the last one, or the one the cursor is in.
                const block = index >= 0 && index < doc.childCount ? doc.child(index) : null;
                if (block && block.type.name === 'paragraph' && block.content.size === 0) {
                    let blockStart = 0;
                    for (let i = 0; i < index; i++) {
                        blockStart += doc.child(i).nodeSize;
                    }
                    from = blockStart;
                    to = blockStart + block.nodeSize;
                }

                const paragraph = schema.nodes.paragraph?.create();
                if (!paragraph) {
                    return false;
                }
                const sittingId = options?.sittingId !== undefined ? options.sittingId : this.storage.activeSittingId;
                const question = this.type.create({ sittings: sittingId ? [sittingId] : [] }, paragraph);

                if (dispatch) {
                    // Replace directly in ProseMirror instead of TipTap's insertContentAt so
                    // replacing the initial empty paragraph never leaves a blank paragraph above.
                    tr.replaceWith(from, to, question);
                    tr.setSelection(TextSelection.near(tr.doc.resolve(from + 2)));
                    dispatch(tr.scrollIntoView());
                }
                return true;
            },

            insertExamTextBlock: () => ({ editor, state, chain }) => {
                if (!editor.isEditable) {
                    return false;
                }
                const { doc } = state;
                const last = doc.lastChild;
                if (last && last.type.name === 'paragraph' && last.content.size === 0) {
                    return chain()
                        .setTextSelection(doc.content.size - 1)
                        .scrollIntoView()
                        .run();
                }

                const pos = doc.content.size;
                return chain()
                    .insertContentAt(pos, { type: 'paragraph' })
                    .setTextSelection(pos + 1)
                    .scrollIntoView()
                    .run();
            },

            moveExamQuestion: (pos, direction, sittingId) => ({ editor, state, commands }) => {
                if (!editor.isEditable) {
                    return false;
                }
                const node = state.doc.nodeAt(pos);
                const $pos = state.doc.resolve(pos);
                if (!node || node.type.name !== EXAM_QUESTION || $pos.depth !== 0) {
                    return false;
                }

                const filterSitting = sittingId !== undefined ? sittingId : this.storage.activeSittingId;
                const targetIndex = findNeighborInSitting(state.doc, $pos.index(0), direction, filterSitting);
                if (targetIndex === null) {
                    return false;
                }

                return commands.moveExamQuestionToIndex(pos, targetIndex);
            },

            moveExamQuestionToIndex: (pos, targetIndex) => ({ editor, state, tr, dispatch }) => {
                if (!editor.isEditable) {
                    return false;
                }
                const node = state.doc.nodeAt(pos);
                const $pos = state.doc.resolve(pos);
                if (!node || node.type.name !== EXAM_QUESTION || $pos.depth !== 0) {
                    return false;
                }

                const fromIndex = $pos.index(0);
                if (targetIndex < 0 || targetIndex >= state.doc.childCount || targetIndex === fromIndex) {
                    return false;
                }

                if (dispatch) {
                    let targetPos = 0;
                    for (let i = 0; i < targetIndex; i++) {
                        targetPos += state.doc.child(i).nodeSize;
                    }
                    const sibling = state.doc.child(targetIndex);
                    if (targetIndex < fromIndex) {
                        tr.delete(pos, pos + node.nodeSize).insert(targetPos, node);
                    } else {
                        // Insert first: the positions before the question do not move.
                        tr.insert(targetPos + sibling.nodeSize, node).delete(pos, pos + node.nodeSize);
                    }
                    dispatch(tr.scrollIntoView());
                }

                return true;
            },

            setExamQuestionTitle: (pos, title) => ({ editor, state, tr, dispatch }) => {
                if (!editor.isEditable) {
                    return false;
                }
                const node = state.doc.nodeAt(pos);
                if (!node || node.type.name !== EXAM_QUESTION) {
                    return false;
                }

                const trimmed = title.trim().slice(0, MAX_QUESTION_TITLE);
                const current = typeof node.attrs.title === 'string' ? node.attrs.title.trim() : '';
                if (current === trimmed) {
                    return false;
                }

                if (dispatch) {
                    dispatch(tr.setNodeAttribute(pos, 'title', trimmed));
                }
                return true;
            },

            toggleExamQuestionSitting: (pos, sittingId) => ({ editor, state, tr, dispatch }) => {
                if (!editor.isEditable) {
                    return false;
                }
                const node = state.doc.nodeAt(pos);
                if (!node || node.type.name !== EXAM_QUESTION) {
                    return false;
                }

                const current = sittingsOf(node);
                const next = current.includes(sittingId)
                    ? current.filter((id) => id !== sittingId)
                    : [...current, sittingId];

                if (dispatch) {
                    dispatch(tr.setNodeAttribute(pos, 'sittings', next));
                }
                return true;
            },

            removeSittingFromQuestions: (sittingId) => ({ editor, state, tr, dispatch }) => {
                if (!editor.isEditable) {
                    return false;
                }
                let changed = false;
                state.doc.forEach((node, offset) => {
                    if (node.type.name === EXAM_QUESTION && sittingsOf(node).includes(sittingId)) {
                        tr.setNodeAttribute(offset, 'sittings', sittingsOf(node).filter((id) => id !== sittingId));
                        changed = true;
                    }
                });

                if (changed && dispatch) {
                    dispatch(tr);
                }
                return true;
            },

            deleteExamQuestion: ({ uid, pos }) => ({ editor, state, tr, dispatch }) => {
                if (!editor.isEditable) {
                    return false;
                }
                let targetPos: number | null = null;
                let targetNode: ProseMirrorNode | null = null;

                if (uid !== null) {
                    state.doc.forEach((node, offset) => {
                        if (targetPos === null && node.type.name === EXAM_QUESTION && node.attrs.id === uid) {
                            targetPos = offset;
                            targetNode = node;
                        }
                    });
                } else if (pos >= 0 && pos < state.doc.content.size) {
                    const candidate = state.doc.nodeAt(pos);
                    if (candidate && candidate.type.name === EXAM_QUESTION) {
                        targetPos = pos;
                        targetNode = candidate;
                    }
                }

                if (targetPos === null || targetNode === null) {
                    return false;
                }

                if (dispatch) {
                    dispatch(tr.delete(targetPos, targetPos + (targetNode as ProseMirrorNode).nodeSize));
                }
                return true;
            },
        };
    },
});
