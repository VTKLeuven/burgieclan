import { StatsPartPage } from '@/components/blokken/StatsParts';

export default async function Page({ params }: { params: Promise<{ deel: string }> }) {
    const { deel } = await params;
    return <StatsPartPage part={deel} />;
}
