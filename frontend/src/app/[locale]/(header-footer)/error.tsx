'use client' // Error boundaries must be Client Components

import ErrorPage from "@/components/error/ErrorPage";
import { captureException } from '@sentry/nextjs';
import { useEffect } from "react";

/**
 * Catches unexpected client-side errors in a page, inside the shell: the sidebar and the header stay, and the
 * error page shows what went wrong. The boundary in `[locale]/error.tsx` sits above the shell and cannot
 * draw the header (it needs the shell's providers).
 */
export default function Error({ error }: { error: Error & { digest?: string } }) {
    useEffect(() => {
        captureException(error);
    }, [error])

    return (
        <div className="h-full">
            <ErrorPage detail={error.message} />
        </div>
    )
}
