import { LatexMath } from '@/components/editor/math/latexMath';
import { ExamImage } from '@/components/exam/ExamImage';
import { EXAM_QUESTION, ExamQuestion } from '@/components/exam/ExamQuestion';
import { PlainFormulas } from '@/components/exam/plainFormulas';
import { isChangeOrigin } from '@tiptap/extension-collaboration';
import { UniqueID } from '@tiptap/extension-unique-id';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import {
    combineTransactionSteps,
    findChildren,
    Node,
    splitExtensions,
    type Extensions,
} from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';

/** Matches `ExamQuestion::UID_PATTERN` on the backend: anything else is replaced with a fresh UUID. */
const VALID_UID = /^[A-Za-z0-9_-]{1,64}$/;

function isValidUid(value: unknown): value is string {
    return typeof value === 'string' && VALID_UID.test(value);
}

/**
 * TipTap's `UniqueID` strips `id` in `transformPasted` on every paste and every drop whose
 * `effectAllowed` is `"copyMove"` (which ProseMirror always sets on `dragstart`). That silently
 * mints a new uid on every drag-reorder and cut-paste of a question, detaching its comments and
 * "Ik had deze ook" confirmations.
 *
 * Instead, leave incoming ids intact during drop/paste and resolve missing, invalid, or duplicate
 * ids across the document in `appendTransaction`:
 * - Drag-move and cut-paste leave one copy of the question in the document, so its uid stays.
 * - Real copy-paste and Option/Ctrl drag-copy leave two copies; the one that already existed at
 *   its mapped position in `oldState.doc` keeps the uid, and the newly inserted copy gets a fresh one.
 */
const ExamUniqueID = UniqueID.extend({
    addProseMirrorPlugins() {
        if (!this.options.updateDocument) {
            return [];
        }

        const extensionStorage = this.storage as { needsInitialIdGeneration?: boolean };
        const collaboration = this.editor.extensionManager.extensions.find((ext) => ext.name === 'collaboration');
        const collabWithProvider = [
            collaboration,
            this.editor.extensionManager.extensions.find((ext) => ext.name === 'collaborationCaret'),
        ]
            .filter(Boolean)
            .find((ext) => Boolean((ext?.options as { provider?: unknown } | undefined)?.provider));

        if (collaboration && !collabWithProvider) {
            extensionStorage.needsInitialIdGeneration = true;
        }

        const types = this.options.types === 'all'
            ? splitExtensions(this.editor.extensionManager.extensions).nodeExtensions
                .map((ext) => ext.name)
                .filter((name) => name !== 'doc' && name !== 'text')
            : this.options.types;

        const collectTracked = (doc: ProseMirrorNode) => {
            // Questions only live at the top level of ExamDocument; fall back to a full walk if
            // another node type is ever added.
            if (types.length === 1 && types[0] === EXAM_QUESTION) {
                const found: { node: ProseMirrorNode; pos: number }[] = [];
                doc.forEach((node, pos) => {
                    if (node.type.name === EXAM_QUESTION) {
                        found.push({ node, pos });
                    }
                });
                return found;
            }
            return findChildren(doc, (node) => types.includes(node.type.name));
        };

        return [
            new Plugin({
                key: new PluginKey('uniqueID'),
                appendTransaction: (transactions, oldState, newState) => {
                    const { attributeName, generateID, filterTransaction } = this.options;

                    if (transactions.some((tr) => tr.getMeta('y-sync$'))) {
                        if (!extensionStorage.needsInitialIdGeneration) {
                            return;
                        }
                        extensionStorage.needsInitialIdGeneration = false;

                        const { tr } = newState;
                        const seen = new Set<string>();
                        for (const { node, pos } of collectTracked(newState.doc)) {
                            const currentId: unknown = node.attrs[attributeName];
                            if (!isValidUid(currentId) || seen.has(currentId)) {
                                tr.setNodeAttribute(pos, attributeName, generateID({ node, pos }));
                            } else {
                                seen.add(currentId);
                            }
                        }

                        if (!tr.steps.length) {
                            return;
                        }
                        tr.setStoredMarks(newState.tr.storedMarks);
                        tr.setMeta('__uniqueIDTransaction', true);
                        tr.setMeta('addToHistory', false);
                        return tr;
                    }

                    const hasDocChanges =
                        transactions.some((tr) => tr.docChanged) && !oldState.doc.eq(newState.doc);
                    const filteredOut =
                        filterTransaction !== null && transactions.some((tr) => !filterTransaction(tr));
                    if (!hasDocChanges || filteredOut) {
                        return;
                    }

                    const { tr } = newState;
                    const byId = new Map<string, { node: ProseMirrorNode; pos: number }[]>();

                    for (const entry of collectTracked(newState.doc)) {
                        const currentId: unknown = entry.node.attrs[attributeName];
                        if (!isValidUid(currentId)) {
                            tr.setNodeAttribute(entry.pos, attributeName, generateID(entry));
                            continue;
                        }
                        const group = byId.get(currentId);
                        if (group) {
                            group.push(entry);
                        } else {
                            byId.set(currentId, [entry]);
                        }
                    }

                    let invertedMapping: ReturnType<ReturnType<typeof combineTransactionSteps>['mapping']['invert']> | null = null;
                    for (const [id, group] of byId) {
                        if (group.length <= 1) {
                            continue;
                        }
                        invertedMapping ??= combineTransactionSteps(oldState.doc, [...transactions]).mapping.invert();
                        const mapping = invertedMapping;

                        // Keep the id on the node that already held it before this transaction
                        // (e.g. when pasting a copy above the original), falling back to the first
                        // copy if all duplicates arrived together.
                        const keeperIndex = group.findIndex(({ pos }) => {
                            const start = mapping.mapResult(pos, 1);
                            if (start.deleted || mapping.mapResult(pos + 1).deleted) {
                                return false;
                            }
                            const oldNode = oldState.doc.nodeAt(start.pos);
                            return oldNode !== null
                                && types.includes(oldNode.type.name)
                                && oldNode.attrs[attributeName] === id;
                        });
                        const keep = keeperIndex >= 0 ? keeperIndex : 0;

                        group.forEach((entry, index) => {
                            if (index !== keep) {
                                tr.setNodeAttribute(entry.pos, attributeName, generateID(entry));
                            }
                        });
                    }

                    if (!tr.steps.length) {
                        return;
                    }
                    tr.setStoredMarks(newState.tr.storedMarks);
                    tr.setMeta('__uniqueIDTransaction', true);
                    return tr;
                },
            }),
        ];
    },
});

/**
 * A reconstruction is a sequence of questions, with free blocks in between for general notes or
 * headings like "Deel 2: oefeningen". Questions cannot nest: they are not in the "block" group.
 */
const ExamDocument = Node.create({
    name: 'doc',
    topNode: true,
    content: `(block | ${EXAM_QUESTION})+`,
});

/**
 * The editor schema of an exam reconstruction, shared by the live editor and the read-only
 * copy. It lives only here: the collab server stores documents as plain Yjs XML without it.
 *
 * `collaborative` switches off TipTap's own history (Collaboration brings an undo that only
 * undoes your own changes) and has UniqueID ignore changes that come from other people, who
 * already gave their questions an id.
 */
export function examExtensions({ collaborative }: { collaborative: boolean }): Extensions {
    return [
        StarterKit.configure({
            document: false,
            undoRedo: collaborative ? false : undefined,
            // Several people each adding "a trailing paragraph" at the same time ends up as a
            // pile of empty paragraphs. The gap cursor reaches the space after the last question.
            trailingNode: false,
            dropcursor: { color: 'var(--color-primary)', width: 2 },
        }),
        ExamDocument,
        ExamQuestion,
        ExamImage,
        LatexMath,
        PlainFormulas,
        ExamUniqueID.configure({
            types: [EXAM_QUESTION],
            filterTransaction: collaborative ? (transaction) => !isChangeOrigin(transaction) : null,
            updateDocument: collaborative,
        }),
    ];
}
