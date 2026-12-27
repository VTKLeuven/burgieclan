import { ApiClient } from "@/actions/api";
import { invalidateApiCache, isErrorResponse, useApi } from "@/hooks/useApi";
import { convertToVoteSummary } from "@/utils/convertToEntity";
import { ArrowBigDownIcon, ArrowBigUpIcon } from "lucide-react";
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export enum VoteDirection {
    UP = 1,
    DOWN = -1,
    NONE = 0
}

export interface VoteButtonProps {
    type: 'course_comment' | 'document_comment' | 'document';
    objectId: number;
    disabled?: boolean;                         // Whether the vote button is disabled (unclickable)
    className?: string;                         // Custom classes for the outer span element
    size?: 'small' | 'normal';                 // Size variant for the vote button
    quiet?: boolean;                            // No outline, and only on hover while nobody voted; for a row of a list (group/row)
}

export default function VoteButton({
    type,
    objectId,
    disabled = false,
    className = '',
    size = 'normal',
    quiet = false
}: VoteButtonProps) {
    const { t } = useTranslation();
    const [voteState, setVoteState] = useState<VoteDirection>(VoteDirection.NONE);
    const [voteCount, setVoteCount] = useState(0);
    const [isUpvoteHovered, setIsUpvoteHovered] = useState(false);
    const [isDownvoteHovered, setIsDownvoteHovered] = useState(false);
    const buttonRef = useRef<HTMLSpanElement>(null);
    const submittingRef = useRef(false);
    const { request } = useApi();

    let apiEndpoint = '';
    switch (type) {
        case 'course_comment':
            apiEndpoint = `/api/course-comments/${objectId}/votes`;
            break;
        case 'document_comment':
            apiEndpoint = `/api/document-comments/${objectId}/votes`;
            break;
        case 'document':
            apiEndpoint = `/api/documents/${objectId}/votes`;
            break;
        default:
            throw new Error('Invalid vote type');
    }

    useEffect(() => {
        let cancelled = false;

        async function getVoteSummary() {
            const result = await request('GET', apiEndpoint);
            if (!result || cancelled) {
                return;
            }

            const voteSummary = convertToVoteSummary(result);

            setVoteState(voteSummary.currentUserVote);
            setVoteCount(voteSummary.sum);
        }

        const element = buttonRef.current;
        if (!element || typeof IntersectionObserver === 'undefined') {
            void getVoteSummary();
            return () => {
                cancelled = true;
            };
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) {
                    return;
                }

                observer.disconnect();
                void getVoteSummary();
            },
            // Start shortly before the row scrolls into view, without issuing one request for
            // every document in a long category as soon as the page mounts.
            { rootMargin: '200px' }
        );
        observer.observe(element);

        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [apiEndpoint, request]);


    const handleVote = async (direction: VoteDirection) => {
        if (disabled || submittingRef.current) return;
        submittingRef.current = true;

        try {
            const newVoteState = voteState === direction ? VoteDirection.NONE : direction;
            const delta = calculateVoteDelta(voteState, newVoteState);
            const isUnvoting = newVoteState === VoteDirection.NONE;

            // Talk to ApiClient directly so a 204 DELETE (null) is distinguished from an error response.
            let result: unknown;
            try {
                result = isUnvoting
                    ? await ApiClient('DELETE', apiEndpoint)
                    : await ApiClient('POST', apiEndpoint, { voteType: direction });
            } catch {
                // Login redirect from ApiClient; let Next.js navigate.
                return;
            }

            if (isErrorResponse(result) || (!isUnvoting && !result)) {
                return;
            }

            invalidateApiCache();
            setVoteCount(prev => prev + delta);
            setVoteState(newVoteState);
        } finally {
            submittingRef.current = false;
        }
    };

    // Calculate the vote delta (change in amount of votes) based on the old and new vote states
    // From NONE to UP, returns 1
    // From UP to DOWN, returns -2
    // From DOWN to NONE, returns 1
    // From NONE to DOWN, returns -1
    // From DOWN to UP, returns 2
    // Same vote, returns 0
    const calculateVoteDelta = (oldVote: VoteDirection, newVote: VoteDirection) => {
        return newVote - oldVote;
    };

    // Negative totals are demoralising for the uploader/author, so the score is
    // never shown below zero. The underlying value is untouched; only the
    // rendered number is clamped.
    const displayedVoteCount = Math.max(0, voteCount);

    const iconSize = size === 'small' ? 16 : 20;
    const textSize = size === 'small' ? 'text-small' : 'text-body';
    const height = size === 'small' ? 'h-7 px-1' : 'h-8 px-1.5';

    return (
        // A small outlined chip; an upvote you gave fills in the sky accent, like a selection.
        <span ref={buttonRef} className={`inline-flex items-center gap-0.5 rounded-chip ${quiet ? '' : 'border border-border bg-surface'} ${quiet && displayedVoteCount === 0 && voteState === VoteDirection.NONE ? 'reveal-on-hover' : ''}
            ${height}
            ${disabled ? 'opacity-50' : ''}
            ${className}`}
        >
            <button
                type="button"
                aria-label={t('common.upvote', { defaultValue: 'Upvote' })}
                aria-pressed={voteState === VoteDirection.UP}
                disabled={disabled}
                onClick={() => handleVote(VoteDirection.UP)}
                onMouseEnter={() => setIsUpvoteHovered(true)}
                onMouseLeave={() => setIsUpvoteHovered(false)}
                className={`grid place-items-center rounded-[6px] p-0.5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus hover:bg-neutral-150 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            >
                <ArrowBigUpIcon
                    size={iconSize}
                    strokeWidth={isUpvoteHovered ? '2' : '1.5'}
                    aria-hidden="true"
                    className={`transition-colors
                        ${disabled ? '' : 'hover:text-fg'}
                        ${voteState === VoteDirection.UP ? 'fill-sky-600 text-sky-600' : 'text-icon'}
                    `}
                />
            </button>
            <div className={`${textSize} ${quiet && displayedVoteCount === 0 ? '' : 'min-w-4'} text-center tabular-nums ${voteState === VoteDirection.NONE ? 'text-fg-secondary' : 'font-semibold text-fg'
                }`}>
                {quiet && displayedVoteCount === 0 ? '' : displayedVoteCount}
            </div>
            <button
                type="button"
                aria-label={t('common.downvote', { defaultValue: 'Downvote' })}
                aria-pressed={voteState === VoteDirection.DOWN}
                disabled={disabled}
                onClick={() => handleVote(VoteDirection.DOWN)}
                onMouseEnter={() => setIsDownvoteHovered(true)}
                onMouseLeave={() => setIsDownvoteHovered(false)}
                className={`grid place-items-center rounded-[6px] p-0.5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus hover:bg-neutral-150 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            >
                <ArrowBigDownIcon
                    size={iconSize}
                    strokeWidth={isDownvoteHovered ? '2' : '1.5'}
                    aria-hidden="true"
                    className={`transition-colors
                        ${disabled ? '' : 'hover:text-fg'}
                        ${voteState === VoteDirection.DOWN ? 'fill-fg text-fg' : 'text-icon'}
                    `}
                />
            </button>
        </span>
    );
}
