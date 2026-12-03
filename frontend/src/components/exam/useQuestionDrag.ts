'use client'

import { isNodeVisibleInSitting } from '@/components/exam/ExamQuestion';
import type { Editor } from '@tiptap/react';
import { useCallback, type PointerEvent as ReactPointerEvent } from 'react';

const DRAG_THRESHOLD_PX = 4;
const EDGE_SCROLL_ZONE_PX = 64;
const EDGE_SCROLL_MAX_SPEED = 14;
const DRAGGING_CLASSES = ['rounded-card', 'bg-surface-raised', 'shadow-popover', 'outline-2', 'outline-focus'];

interface VisibleBlock {
    docIndex: number;
    element: HTMLElement;
    top: number;
    bottom: number;
    height: number;
    midY: number;
}

/**
 * Strictly vertical pointer-drag reordering for exam questions.
 *
 * Replaces ProseMirror's native HTML5 drag-and-drop so that:
 * - questions only slide straight up and down along the list (never sideways or into another
 *   question's body),
 * - the entire question card (header, chips, body, images) visibly lifts and moves rather than
 *   a text-only browser drag ghost,
 * - sibling cards smoothly glide out of the way to preview the landing slot,
 * - dropping dispatches a single `moveExamQuestionToIndex` transaction that keeps the question's
 *   permanent `uid` (and its comments / confirmations) intact.
 */
export function useQuestionDrag({
    editor,
    getPos,
    activeSittingId,
    editable,
}: {
    editor: Editor;
    getPos: () => number | undefined;
    activeSittingId: string | null;
    editable: boolean;
}) {
    return useCallback((startEvent: ReactPointerEvent<HTMLButtonElement>) => {
        if (!editable || startEvent.button !== 0) {
            return;
        }

        const startPos = getPos();
        if (typeof startPos !== 'number') {
            return;
        }

        const { doc } = editor.state;
        if (startPos < 0 || startPos >= doc.content.size) {
            return;
        }

        const sourceDocIndex = doc.resolve(startPos).index(0);
        const visible: VisibleBlock[] = [];
        let offset = 0;
        for (let i = 0; i < doc.childCount; i++) {
            const child = doc.child(i);
            if (isNodeVisibleInSitting(child, activeSittingId)) {
                const dom = editor.view.nodeDOM(offset);
                if (dom instanceof HTMLElement) {
                    const rect = dom.getBoundingClientRect();
                    visible.push({
                        docIndex: i,
                        element: dom,
                        top: rect.top,
                        bottom: rect.bottom,
                        height: rect.height,
                        midY: rect.top + rect.height / 2,
                    });
                }
            }
            offset += child.nodeSize;
        }

        const sourceSlot = visible.findIndex((block) => block.docIndex === sourceDocIndex);
        if (sourceSlot < 0 || visible.length <= 1) {
            return;
        }

        startEvent.preventDefault();
        startEvent.stopPropagation();

        const source = visible[sourceSlot];
        const scrollRoot = source.element.closest<HTMLElement>('[data-scroll-root]');
        const startScrollTop = scrollRoot?.scrollTop ?? window.scrollY;
        const startClientY = startEvent.clientY;
        let lastClientY = startClientY;

        const rawGap = sourceSlot > 0
            ? source.top - visible[sourceSlot - 1].bottom
            : visible[sourceSlot + 1].top - source.bottom;
        const gap = Number.isFinite(rawGap) ? Math.max(0, rawGap) : 0;
        const shift = source.height + gap;

        const listTop = visible[0].top;
        const listBottom = visible[visible.length - 1].bottom;
        const minDy = listTop - source.top - 12;
        const maxDy = listBottom - source.bottom + 12;

        let active = false;
        let targetSlot = sourceSlot;
        let scrollFrame: number | null = null;
        let previousBodyCursor = '';
        let previousBodyUserSelect = '';

        const activate = () => {
            if (active) {
                return;
            }
            active = true;
            previousBodyCursor = document.body.style.cursor;
            previousBodyUserSelect = document.body.style.userSelect;
            document.body.style.cursor = 'grabbing';
            document.body.style.userSelect = 'none';

            source.element.style.position = 'relative';
            source.element.style.zIndex = '30';
            source.element.style.pointerEvents = 'none';
            source.element.style.transition = 'none';
            source.element.style.willChange = 'transform';
            source.element.classList.add(...DRAGGING_CLASSES);

            for (let i = 0; i < visible.length; i++) {
                if (i !== sourceSlot) {
                    visible[i].element.style.transition = 'transform 150ms var(--ease-out)';
                    visible[i].element.style.willChange = 'transform';
                }
            }
        };

        const updatePositions = () => {
            const currentScrollTop = scrollRoot?.scrollTop ?? window.scrollY;
            const rawDy = (lastClientY - startClientY) + (currentScrollTop - startScrollTop);

            if (!active) {
                if (Math.abs(rawDy) < DRAG_THRESHOLD_PX) {
                    return;
                }
                activate();
            }

            const dy = Math.max(minDy, Math.min(maxDy, rawDy));
            source.element.style.transform = `translate3d(0, ${dy}px, 0)`;

            const draggedMidY = source.midY + dy;
            let nextSlot = 0;
            for (let i = 0; i < visible.length; i++) {
                if (i !== sourceSlot && visible[i].midY < draggedMidY) {
                    nextSlot++;
                }
            }
            targetSlot = nextSlot;

            for (let i = 0; i < visible.length; i++) {
                if (i === sourceSlot) {
                    continue;
                }
                let offsetY = 0;
                if (targetSlot < sourceSlot && i >= targetSlot && i < sourceSlot) {
                    offsetY = shift;
                } else if (targetSlot > sourceSlot && i > sourceSlot && i <= targetSlot) {
                    offsetY = -shift;
                }
                visible[i].element.style.transform = offsetY === 0 ? '' : `translate3d(0, ${offsetY}px, 0)`;
            }
        };

        const tickScroll = () => {
            scrollFrame = null;
            if (!active) {
                return;
            }

            const bounds = scrollRoot
                ? scrollRoot.getBoundingClientRect()
                : { top: 0, bottom: window.innerHeight };

            let delta = 0;
            if (lastClientY < bounds.top + EDGE_SCROLL_ZONE_PX) {
                const ratio = (bounds.top + EDGE_SCROLL_ZONE_PX - lastClientY) / EDGE_SCROLL_ZONE_PX;
                delta = -Math.ceil(Math.min(1, ratio) * EDGE_SCROLL_MAX_SPEED);
            } else if (lastClientY > bounds.bottom - EDGE_SCROLL_ZONE_PX) {
                const ratio = (lastClientY - (bounds.bottom - EDGE_SCROLL_ZONE_PX)) / EDGE_SCROLL_ZONE_PX;
                delta = Math.ceil(Math.min(1, ratio) * EDGE_SCROLL_MAX_SPEED);
            }

            if (delta !== 0) {
                if (scrollRoot) {
                    const before = scrollRoot.scrollTop;
                    scrollRoot.scrollTop += delta;
                    if (scrollRoot.scrollTop !== before) {
                        updatePositions();
                    }
                } else {
                    const before = window.scrollY;
                    window.scrollBy(0, delta);
                    if (window.scrollY !== before) {
                        updatePositions();
                    }
                }
                scrollFrame = window.requestAnimationFrame(tickScroll);
            }
        };

        const cleanup = () => {
            if (scrollFrame !== null) {
                window.cancelAnimationFrame(scrollFrame);
                scrollFrame = null;
            }
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('keydown', onKeyDown);

            if (!active) {
                return;
            }

            document.body.style.cursor = previousBodyCursor;
            document.body.style.userSelect = previousBodyUserSelect;

            source.element.classList.remove(...DRAGGING_CLASSES);
            source.element.style.position = '';
            source.element.style.zIndex = '';
            source.element.style.pointerEvents = '';
            source.element.style.transition = '';
            source.element.style.willChange = '';
            source.element.style.transform = '';

            for (let i = 0; i < visible.length; i++) {
                if (i !== sourceSlot) {
                    visible[i].element.style.transition = '';
                    visible[i].element.style.willChange = '';
                    visible[i].element.style.transform = '';
                }
            }
        };

        const onPointerMove = (moveEvent: PointerEvent) => {
            lastClientY = moveEvent.clientY;
            updatePositions();
            if (active && scrollFrame === null) {
                scrollFrame = window.requestAnimationFrame(tickScroll);
            }
        };

        const onPointerUp = () => {
            const shouldMove = active && targetSlot !== sourceSlot;
            const destinationDocIndex = visible[targetSlot]?.docIndex;
            cleanup();

            if (shouldMove && destinationDocIndex !== undefined) {
                const currentPos = getPos();
                if (typeof currentPos === 'number') {
                    editor.commands.moveExamQuestionToIndex(currentPos, destinationDocIndex);
                }
            }
        };

        const onCancel = () => {
            cleanup();
        };

        const onKeyDown = (keyEvent: KeyboardEvent) => {
            if (keyEvent.key === 'Escape') {
                keyEvent.preventDefault();
                cleanup();
            }
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('keydown', onKeyDown);
    }, [activeSittingId, editable, editor, getPos]);
}
