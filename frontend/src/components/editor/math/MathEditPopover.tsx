'use client'

import { mathEditLatex, mathEditTarget, saveMath, type MathEditTarget } from '@/components/editor/math/latexMath';
import { useEditorState, type Editor } from '@tiptap/react';
import katex from 'katex';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const WIDTH = 380;
const MARGIN = 8;

/** WIDTH, or less on a screen too narrow for it. */
function popoverWidth(viewportWidth: number): number {
    return Math.min(WIDTH, viewportWidth - 2 * MARGIN);
}

/** Where to show the popover: just below the formula, or the cursor for a new one. */
function anchorOf(editor: Editor, target: MathEditTarget): { top: number; left: number; maxHeight: number } | null {
    try {
        const element = target.mode === 'edit' ? editor.view.nodeDOM(target.pos) : null;
        const rect = element instanceof HTMLElement
            ? element.getBoundingClientRect()
            : (() => {
                const coords = editor.view.coordsAtPos(target.pos);
                return { left: coords.left, bottom: coords.bottom };
            })();
        const viewport = window.visualViewport;
        const viewportTop = viewport?.offsetTop ?? 0;
        const viewportLeft = viewport?.offsetLeft ?? 0;
        const viewportHeight = viewport?.height ?? window.innerHeight;
        const viewportWidth = viewport?.width ?? window.innerWidth;
        const availableHeight = Math.max(160, viewportHeight - 2 * MARGIN);
        const minTop = viewportHeight > 450
            ? Math.max(64, viewportTop + MARGIN)
            : viewportTop + MARGIN;
        const maxTop = Math.max(
            minTop,
            viewportTop + viewportHeight - Math.min(280, availableHeight) - MARGIN,
        );
        const top = Math.max(minTop, Math.min(rect.bottom + 6, maxTop));
        const maxHeight = Math.max(160, Math.min(availableHeight, viewportTop + viewportHeight - top - MARGIN));
        const width = popoverWidth(viewportWidth);
        return {
            top,
            left: Math.max(
                viewportLeft + MARGIN,
                Math.min(rect.left, viewportLeft + viewportWidth - width - MARGIN),
            ),
            maxHeight,
        };
    } catch {
        return null;
    }
}

function Popover({ editor, target }: { editor: Editor; target: MathEditTarget }) {
    const { t } = useTranslation();
    const [initial] = useState(() => ({
        latex: mathEditLatex(editor, target),
        isBlock: target.mode === 'edit'
            ? editor.state.doc.nodeAt(target.pos)?.type.name === 'blockMath'
            : (() => {
                try {
                    return editor.state.doc.resolve(target.pos).parent.textContent.trim() === '';
                } catch {
                    return false;
                }
            })(),
    }));
    const [latex, setLatex] = useState(initial.latex);
    const [anchor, setAnchor] = useState(() => anchorOf(editor, target));
    const [isBlock, setIsBlock] = useState(initial.isBlock);
    const box = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const latestRef = useRef({ latex, isBlock, target });

    useLayoutEffect(() => {
        latestRef.current = { latex, isBlock, target };
    }, [latex, isBlock, target]);

    const preview = useMemo(() => {
        if (latex.trim() === '') {
            return null;
        }
        return katex.renderToString(latex, { throwOnError: false, displayMode: isBlock });
    }, [latex, isBlock]);

    useEffect(() => {
        input.current?.focus();
        input.current?.select();
    }, []);

    // Follow the formula when the page scrolls, resizes, or a mobile keyboard opens.
    useLayoutEffect(() => {
        const follow = () => setAnchor(anchorOf(editor, target));
        follow();
        window.addEventListener('scroll', follow, true);
        window.addEventListener('resize', follow);
        window.visualViewport?.addEventListener('resize', follow);
        window.visualViewport?.addEventListener('scroll', follow);
        return () => {
            window.removeEventListener('scroll', follow, true);
            window.removeEventListener('resize', follow);
            window.visualViewport?.removeEventListener('resize', follow);
            window.visualViewport?.removeEventListener('scroll', follow);
        };
    }, [editor, target]);

    // A click anywhere else auto-saves edits (without mutating when unchanged or inserting empty).
    useEffect(() => {
        const saveOnOutsideClick = (event: MouseEvent) => {
            if (!box.current || box.current.contains(event.target as Node)) {
                return;
            }
            const current = latestRef.current;
            const trimmed = current.latex.trim();
            const unchangedEdit = current.target.mode === 'edit'
                && trimmed === initial.latex.trim()
                && current.isBlock === initial.isBlock;
            const emptyInsert = current.target.mode === 'insert' && trimmed === '';
            if (unchangedEdit || emptyInsert) {
                editor.commands.closeMathEditor();
                return;
            }
            saveMath(editor, current.target, current.latex, current.isBlock);
        };
        document.addEventListener('mousedown', saveOnOutsideClick);
        return () => document.removeEventListener('mousedown', saveOnOutsideClick);
    }, [editor, initial]);

    if (!anchor) {
        return null;
    }

    // Focus goes back to the editor at once: Tiptap's focus() waits a frame, and whatever you
    // type straight after Enter would land nowhere while this field is already gone.
    const cancel = () => {
        editor.view.focus();
        editor.chain().focus().closeMathEditor().run();
    };
    const save = () => {
        editor.view.focus();
        if (target.mode === 'edit' && latex.trim() === initial.latex.trim() && isBlock === initial.isBlock) {
            editor.chain().focus().closeMathEditor().run();
            return;
        }
        saveMath(editor, target, latex, isBlock);
    };

    const handleLatexChange = (val: string) => {
        // Only unwrap outer dollars when the inner text does not contain matching unescaped
        // delimiters, so pasting "$a$ + $b$" is not broken.
        if (val.startsWith('$$') && val.endsWith('$$') && val.length > 4) {
            const inner = val.slice(2, -2);
            if (!inner.includes('$$')) {
                setIsBlock(true);
                setLatex(inner.trim());
                return;
            }
        } else if (val.startsWith('$') && !val.startsWith('$$') && val.endsWith('$') && val.length > 2) {
            const inner = val.slice(1, -1);
            if (!/(?:^|[^\\])\$/.test(inner)) {
                setLatex(inner.trim());
                return;
            }
        }
        setLatex(val);
    };

    return (
        <div
            ref={box}
            role="dialog"
            aria-label={t(target.mode === 'edit' ? 'editor.math.edit' : 'editor.math.insert')}
            className="fixed z-50 overflow-y-auto rounded-card border border-border bg-surface p-3 shadow-popover"
            style={{
                top: anchor.top,
                left: anchor.left,
                width: WIDTH,
                maxWidth: `calc(100vw - ${2 * MARGIN}px)`,
                maxHeight: anchor.maxHeight,
            }}
        >
            <div className="flex items-center justify-between">
                <label className="block text-caption font-medium text-fg-muted" htmlFor="math-edit-latex">
                    {t('editor.math.label')}
                </label>
                <div
                    role="group"
                    aria-label={t('editor.math.label')}
                    className="flex rounded-chip bg-neutral-150 p-0.5 text-caption"
                >
                    <button
                        type="button"
                        aria-pressed={!isBlock}
                        onClick={() => {
                            setIsBlock(false);
                            input.current?.focus();
                        }}
                        className={`rounded-[6px] px-2 py-0.5 transition-colors ${!isBlock ? 'bg-primary font-medium text-on-primary' : 'text-fg-muted hover:text-fg'}`}
                    >
                        {t('editor.math.mode_inline')}
                    </button>
                    <button
                        type="button"
                        aria-pressed={isBlock}
                        onClick={() => {
                            setIsBlock(true);
                            input.current?.focus();
                        }}
                        className={`rounded-[6px] px-2 py-0.5 transition-colors ${isBlock ? 'bg-primary font-medium text-on-primary' : 'text-fg-muted hover:text-fg'}`}
                    >
                        {t('editor.math.mode_block')}
                    </button>
                </div>
            </div>
            <textarea
                id="math-edit-latex"
                ref={input}
                rows={2}
                value={latex}
                onChange={(event) => handleLatexChange(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        save();
                    } else if (event.key === 'Escape') {
                        event.preventDefault();
                        cancel();
                    }
                }}
                spellCheck={false}
                autoComplete="off"
                placeholder="\frac{a}{b}"
                className="mt-2 w-full resize-y rounded-control border border-border-field bg-surface-raised px-2.5 py-1.5 font-mono text-body text-fg placeholder:text-fg-placeholder focus:border-focus focus:outline-2 focus:outline-offset-0 focus:outline-focus"
            />
            <div
                className={`mt-2 min-h-8 overflow-x-auto rounded-control border border-border bg-surface-muted px-2.5 py-1.5 text-fg ${isBlock ? 'text-center' : ''}`}
                aria-live="polite"
            >
                {preview
                    ? <span dangerouslySetInnerHTML={{ __html: preview }} />
                    : <span className="text-body text-fg-muted">{t('editor.math.preview_empty')}</span>}
            </div>
            <p className="m-0 mt-2 text-caption text-fg-muted">{t('editor.math.keys')}</p>
            <div className="mt-2 flex justify-end gap-2">
                <button type="button" className="vtk-button vtk-button-sm vtk-button-ghost" onClick={cancel}>
                    {t('editor.math.cancel')}
                </button>
                <button type="button" className="vtk-button vtk-button-sm vtk-button-primary" onClick={save}>
                    {t('editor.math.save')}
                </button>
            </div>
        </div>
    );
}

/**
 * The little editor that opens when you click a formula, or press Σ: the LaTeX, a live preview,
 * Enter to save, Escape to cancel. Saving it empty removes the formula.
 */
export default function MathEditPopover({ editor }: { editor: Editor }) {
    const target = useEditorState({ editor, selector: ({ editor: current }) => mathEditTarget(current) });

    if (!target) {
        return null;
    }
    // A new key per opening, so switching to another formula starts from its own LaTeX, while
    // the position moving under it (other people typing) keeps what you typed.
    return <Popover key={target.id} editor={editor} target={target} />;
}
