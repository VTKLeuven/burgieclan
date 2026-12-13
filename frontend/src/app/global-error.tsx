"use client";

import { captureException } from '@sentry/nextjs';
import { useEffect } from "react";

/**
 * Catches what even the root layout could not draw. It replaces that layout, so none of its providers
 * (user, translations, theme) exist here: no `ErrorPage`, whose header needs them. Before, it used it,
 * threw again, and Next showed its bare fallback with only "useUser must be used within a UserProvider".
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
    useEffect(() => {
        captureException(error);
    }, [error]);

    const english = typeof window !== "undefined" && window.location.pathname.startsWith("/en");

    return (
        <html lang={english ? "en" : "nl"}>
            <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", padding: 24 }}>
                <div style={{ maxWidth: 420, textAlign: "center" }}>
                    <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>{english ? "Something went wrong" : "Er ging iets mis"}</h1>
                    {error.message ? <p style={{ margin: "0 0 16px", color: "#555" }}>{error.message}</p> : null}
                    <button type="button" onClick={() => window.location.reload()} style={{ padding: "8px 16px", borderRadius: 8, border: "1px solid #ccc", background: "#fff", cursor: "pointer" }}>
                        {english ? "Reload" : "Herladen"}
                    </button>
                </div>
            </body>
        </html>
    );
}
