'use client';

import { cn } from '@/lib/utils';
import { isLongText, MAY_HOLD_MATH, textLines } from '@/utils/plainText';
import { ChevronDown } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

// KaTeX is large, and most texts hold no formula.
const MathText = dynamic(() => import('@/components/ui/MathText'));

function Line({ text }: { text: string }) {
    return MAY_HOLD_MATH.test(text) ? <MathText text={text} /> : text;
}

/**
 * Text people typed without markup, such as exam questions from memory: numbered lines hang from
 * their number, titles stand out, formulas are drawn, and a long one starts folded.
 */
export default function PlainText({ text, className }: { text: string; className?: string }) {
    const { t } = useTranslation();
    const id = useId();
    const long = isLongText(text);
    const [open, setOpen] = useState(false);
    const lines = useMemo(() => textLines(text), [text]);
    const folded = long && !open;

    return (
        <div className={className}>
            <div
                id={id}
                className={cn(
                    'text-body leading-relaxed break-words text-fg-secondary',
                    folded && 'max-h-44 overflow-hidden mask-b-from-60%',
                )}
            >
                {lines.map((line, index) => (line.text === '' ? (
                    <div key={index} className="h-2" aria-hidden="true" />
                ) : (
                    <p
                        key={index}
                        className={cn(
                            'm-0',
                            line.kind === 'heading' && 'mt-3 font-semibold text-fg first:mt-0',
                            line.kind === 'item' && 'flex gap-2',
                            line.nested && 'pl-5',
                        )}
                    >
                        {line.marker && (
                            <span className={cn('tabular', line.kind === 'item' ? 'min-w-5 shrink-0 text-fg-muted' : 'mr-1.5')}>
                                {line.marker}
                            </span>
                        )}
                        <span className="min-w-0"><Line text={line.text} /></span>
                    </p>
                )))}
            </div>
            {long && (
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={() => setOpen(!open)}
                    className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-[6px] text-small font-medium text-link hover:underline"
                >
                    {open ? t('common.show-less') : t('common.show-all')}
                    <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden="true" />
                </button>
            )}
        </div>
    );
}
