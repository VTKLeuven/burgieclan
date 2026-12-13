'use client' // Error boundaries must be Client Components

import ErrorPage from "@/components/error/ErrorPage";
import { captureException } from '@sentry/nextjs';
import { useEffect } from "react";

/**
 * Catches unexpected client-side errors in the root layout's children that the shell's own boundary
 * (`(header-footer)/error.tsx`) does not: this sits outside the shell, so the error page draws no header.
 */
export default function Error({ error }: { error: Error & { digest?: string } }) {
    useEffect(() => {
        captureException(error);
    }, [error])

    return (
        <div className="h-full">
            <ErrorPage detail={error.message} header={false} />
        </div>
    )
}