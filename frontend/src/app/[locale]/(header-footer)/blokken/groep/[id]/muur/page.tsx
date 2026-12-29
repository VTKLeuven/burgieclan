import { WallPage } from '@/components/blokken/WallPage';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return <WallPage id={decodeURIComponent(id)} />;
}
