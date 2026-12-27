import { splitPlainMath } from '@/utils/plainMath';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Extension } from '@tiptap/react';
import katex from 'katex';

const key = new PluginKey<DecorationSet>('plainFormulas');

/** A paragraph numbered by hand: "1) …", "b. …", "- …". */
const NUMBERED = /^\s*(?:\(?(?:\d{1,2}|[a-z])[.)]|[-•–])\s+\S/;

function drawn(latex: string): HTMLElement {
    const element = document.createElement('span');
    element.className = 'exam-formula';
    katex.render(latex, element, { throwOnError: false });
    return element;
}

function decorate(state: EditorState, editable: boolean): DecorationSet {
    const { from: selectionFrom, to: selectionTo } = state.selection;
    const decorations: Decoration[] = [];

    state.doc.descendants((node: ProseMirrorNode, pos: number) => {
        if (node.type.spec.code) return false;
        if (node.type.name === 'paragraph' && NUMBERED.test(node.textContent)) {
            decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'exam-numbered' }));
        }
        if (!node.isText || !node.text || node.marks.some(({ type }) => type.name === 'code' || type.name === 'link')) {
            return true;
        }
        let at = pos;
        for (const { text, latex } of splitPlainMath(node.text)) {
            const end = at + text.length;
            // The formula being typed or selected stays text, so it can be read and corrected.
            const editing = editable && selectionFrom <= end && selectionTo >= at;
            if (latex !== undefined && !editing) {
                decorations.push(
                    Decoration.widget(at, () => drawn(latex), { side: -1, key: `${at}:${latex}` }),
                    Decoration.inline(at, end, { class: 'exam-formula__source' }),
                );
            }
            at = end;
        }
        return false;
    });

    return DecorationSet.create(state.doc, decorations);
}

/**
 * Shows formulas typed as plain text ("\epsilon_xx", "f_tu") as formulas, and lets hand-numbered
 * lines hang from their number. Decorations only: the document itself never changes, so nobody's
 * undo history or the shared copy notices.
 */
export const PlainFormulas = Extension.create({
    name: 'plainFormulas',

    addProseMirrorPlugins() {
        const { editor } = this;
        return [
            new Plugin({
                key,
                state: {
                    init: (_, state) => decorate(state, editor.isEditable),
                    apply: (tr, previous, _, state) => (
                        tr.docChanged || tr.selectionSet ? decorate(state, editor.isEditable) : previous
                    ),
                },
                props: {
                    decorations: (state) => key.getState(state),
                },
            }),
        ];
    },
});
