import { GroupExamsPage } from '@/components/blokken/GroupTiles';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return <GroupExamsPage id={decodeURIComponent(id)} />;
}
