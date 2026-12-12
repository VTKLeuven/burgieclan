import { VisitPage } from '@/components/blokken/VisitPage';

export default async function Page({ params }: { params: Promise<{ id: string; userId: string }> }) {
    const { id, userId } = await params;
    return <VisitPage groupId={decodeURIComponent(id)} userId={decodeURIComponent(userId)} />;
}
