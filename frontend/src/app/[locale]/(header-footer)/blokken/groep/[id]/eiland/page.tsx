import { GroupIslandPage } from '@/components/blokken/GroupIsland';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ periode?: string; terug?: string }> }) {
    const { id } = await params;
    const { periode, terug } = await searchParams;
    return <GroupIslandPage id={decodeURIComponent(id)} period={periode} back={terug} />;
}
