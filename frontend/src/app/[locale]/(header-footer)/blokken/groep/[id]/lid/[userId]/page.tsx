import { MemberPage } from '@/components/blokken/GroupPages';

export default async function Page({ params }: { params: Promise<{ id: string; userId: string }> }) {
    const { id, userId } = await params;
    return <MemberPage groupId={decodeURIComponent(id)} userId={decodeURIComponent(userId)} />;
}
