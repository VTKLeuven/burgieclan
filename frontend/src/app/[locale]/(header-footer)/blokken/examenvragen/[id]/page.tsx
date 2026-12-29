import { ExamRecallPage } from '@/components/blokken/ExamRecall';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return <ExamRecallPage id={decodeURIComponent(id)} />;
}
