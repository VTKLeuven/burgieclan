import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** "✓ Oplossing" beside a document's name; see utils/documentTitle. */
export default function SolutionLabel() {
    const { t } = useTranslation();

    return (
        <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6px] bg-tile-soft px-2 text-caption font-medium whitespace-nowrap text-on-tile-soft">
            <Check className="size-3" strokeWidth={3} aria-hidden="true" />
            {t('document.solution')}
        </span>
    );
}
