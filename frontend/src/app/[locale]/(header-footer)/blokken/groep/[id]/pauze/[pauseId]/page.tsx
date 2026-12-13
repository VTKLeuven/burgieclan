import { PausePage } from '@/components/blokken/Pause';

export default async function Page({ params }: { params: Promise<{ id: string; pauseId: string }> }) {
    const { id, pauseId } = await params;
    return <PausePage groupId={decodeURIComponent(id)} id={decodeURIComponent(pauseId)} />;
}
