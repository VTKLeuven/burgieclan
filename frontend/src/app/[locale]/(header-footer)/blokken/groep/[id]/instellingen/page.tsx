import { GroupSettingsPage } from '@/components/blokken/GroupPages';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return <GroupSettingsPage id={decodeURIComponent(id)} />;
}
