import { MyIslandPage } from '@/components/blokken/MyIsland';

export default async function Page({ searchParams }: { searchParams: Promise<{ periode?: string; terug?: string }> }) {
    const { periode, terug } = await searchParams;
    return <MyIslandPage period={periode} back={terug} />;
}
