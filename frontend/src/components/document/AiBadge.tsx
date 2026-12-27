'use client';

import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Marks a document someone made with AI, wherever it is listed: nobody checked what it says. */
export default function AiBadge() {
    const { t } = useTranslation();
    return (
        <span className="vtk-badge vtk-badge-accent shrink-0" title={t('document.ai.hint')}>
            <Sparkles className="size-3" aria-hidden="true" />
            {t('document.ai.badge')}
        </span>
    );
}
