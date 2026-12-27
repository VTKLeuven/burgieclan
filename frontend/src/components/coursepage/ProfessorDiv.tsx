'use client'

import { captureException } from '@sentry/nextjs';
import Image from 'next/image';
import Link from '@/components/ui/Link';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ProfessorDivProps {
    unumber: string;
    /** Index in the list — 0 means coordinator. */
    index: number;
    /** Pixel size of the avatar circle (default 48). */
    size?: number;
    /** Whether to link the avatar to the wieiswie profile page (default true). */
    linkToProfile?: boolean;
    /** `row` draws the avatar with the name and role next to it, for a properties list. */
    variant?: 'avatar' | 'row';
}

function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return (parts[0]?.replace(/[^a-zA-Z]/g, '').slice(0, 2) || 'N.').toUpperCase();
}

// Fallback avatars stay on the navy scale rather than introducing a rainbow
// of accent colours; only the tone varies per person.
function getAvatarColor(name: string): string {
    const tones = [
        'bg-tag-blue-bg text-tag-blue-text',
        'bg-tag-green-bg text-tag-green-text',
        'bg-tag-purple-bg text-tag-purple-text',
        'bg-tag-amber-bg text-tag-amber-text',
        'bg-tag-teal-bg text-tag-teal-text',
        'bg-tag-pink-bg text-tag-pink-text',
    ];
    const hash = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    return tones[hash % tones.length];
}

/** Names already asked for, by number: the same teacher stands beside many courses. */
const names = new Map<string, Promise<string>>();

function professorNameOf(unumber: string): Promise<string> {
    const known = names.get(unumber);
    if (known) return known;
    const name = fetchProfessorName(unumber);
    names.set(unumber, name);
    return name;
}

async function fetchProfessorName(unumber: string): Promise<string> {
    try {
        const response = await fetch(`https://dataservice.kuleuven.be/employee/_doc/0${unumber}`);
        const data = await response.json();
        if (data._source?.firstName && data._source?.surname) {
            return `${data._source.firstName[0]}. ${data._source.surname}`;
        }
    } catch (error) {
        // Not remembered, so the next avatar of this teacher tries again.
        names.delete(unumber);
        captureException(
            error instanceof Error ? error : new Error(String(error)),
            { extra: { context: "Error fetching professor name" } }
        );
    }
    return "N.";
}

export default function ProfessorDiv({
    unumber,
    index,
    size = 48,
    linkToProfile = true,
    variant = 'avatar',
}: ProfessorDivProps) {
    const { i18n, t } = useTranslation();
    const locale = i18n.language || 'en';

    const sanitizedUnumber = String(unumber ?? '').replace(/\D/g, '').padStart(7, '0').slice(-7);
    const imgSrc = `https://www.kuleuven.be/wieiswie/nl/person/0${sanitizedUnumber}/photo`;
    const [professorName, setProfessorName] = useState("N.");
    const [imageError, setImageError] = useState(false);

    const [seen, setSeen] = useState(false);
    const avatarRef = useRef<HTMLDivElement>(null);

    // A whole programme lists hundreds of teachers: a name is only asked for once its avatar is
    // on the screen. The photos wait the same way (`loading="lazy"`, the default of next/image).
    useEffect(() => {
        const avatar = avatarRef.current;
        if (!avatar) return;
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            setSeen(true);
            observer.disconnect();
        });
        observer.observe(avatar);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!seen) return;
        let cancelled = false;
        void professorNameOf(sanitizedUnumber).then((name) => {
            if (!cancelled) setProfessorName(name);
        });
        return () => { cancelled = true; };
    }, [seen, sanitizedUnumber]);

    const roleText = index === 0 ? t('course-page.coordinator') : t('course-page.professor');
    const borderClass = size < 36 ? 'border border-surface' : 'border-2 border-surface';

    const avatarContent = !imageError ? (
        <div
            ref={avatarRef}
            className={`rounded-full overflow-hidden bg-neutral-150 ${borderClass} 
                ${linkToProfile && variant === 'avatar' ? 'cursor-pointer transition-transform duration-200 hover:scale-105' : ''}
                relative z-10 group-hover:z-20 group-focus-within:z-20`}
            style={{ width: size, height: size }}
        >
            <Image
                src={imgSrc}
                onError={() => setImageError(true)}
                className="w-full h-full object-cover"
                alt={professorName}
                width={size}
                height={size}
                unoptimized
            />
        </div>
    ) : (
        <div
            ref={avatarRef}
            className={`relative z-10 flex items-center justify-center rounded-full ${borderClass} font-semibold 
                ${linkToProfile && variant === 'avatar' ? 'cursor-pointer transition-transform duration-200 hover:scale-105' : ''}
                group-hover:z-20 group-focus-within:z-20 ${getAvatarColor(professorName)}`}
            style={{ width: size, height: size, fontSize: size * 0.28 }}
        >
            {getInitials(professorName)}
        </div>
    );

    const tooltip = (
        <div className="absolute top-full mt-2 left-1/2 transform -translate-x-1/2 bg-neutral-900 text-white text-caption rounded-[8px] py-1.5 px-2 shadow-popover opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200 whitespace-nowrap z-10 pointer-events-none" role="tooltip">
            <div className="font-medium">{professorName}</div>
            <div className="text-vtk-on-dark-muted">{roleText}</div>
            {/* Arrow pointing up */}
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 border-2 border-transparent border-b-vtk-ink" aria-hidden="true"></div>
        </div>
    );

    const inner = (
        <>
            {avatarContent}
            {tooltip}
        </>
    );

    const profileHref = `https://www.kuleuven.be/wieiswie/${locale}/person/0${sanitizedUnumber}`;

    if (variant === 'row') {
        return (
            <Link
                href={profileHref}
                target="_blank"
                rel="noopener noreferrer"
                className="-mx-1.5 flex min-w-0 items-center gap-2 rounded-[8px] px-1.5 py-1 transition-colors hover:bg-neutral-150"
            >
                <span className="shrink-0">{avatarContent}</span>
                <span className="min-w-0">
                    <span className="block truncate text-body text-fg">{professorName}</span>
                    <span className="block text-caption text-fg-muted">{roleText}</span>
                </span>
            </Link>
        );
    }

    if (linkToProfile) {
        return (
            <div className="relative group">
                <Link
                    href={profileHref}
                    aria-label={`${professorName} (${roleText})`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-vtk-navy focus-visible:ring-offset-2"
                >
                    {inner}
                </Link>
            </div>
        );
    }

    // In a list: the browser's own tooltip, because the drawn one is cut off at the edge of a card.
    return <div title={`${professorName} (${roleText})`}>{avatarContent}</div>;
}