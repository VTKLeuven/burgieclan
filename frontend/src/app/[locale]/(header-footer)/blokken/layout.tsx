import BlokkenShell from '@/components/blokken/BlokkenShell';
import type { ReactNode } from 'react';

export const metadata = {
    title: 'Blokken | Burgieclan',
    description: 'Samen blokken, zoals in de VTK-app: een timer, een stopwatch of pomodoro, en je bouwt er Leuven mee op.',
};

export default function Layout({ children }: { children: ReactNode }) {
    return <BlokkenShell>{children}</BlokkenShell>;
}
