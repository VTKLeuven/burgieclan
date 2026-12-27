import { ApiSeed } from '@/components/ApiSeed';
import ProgramPage from '@/components/curriculum/ProgramPage';
import { seedApi, titleMetadata } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import { convertToProgram } from '@/utils/convertToEntity';
import { shortProgramName } from '@/utils/curriculumLabels';
import type { Metadata } from 'next';

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const id = numericId((await params).id);

    return titleMetadata(id && apiEndpoints.program(id), (raw) => shortProgramName(convertToProgram(raw).name));
}

export default async function Page({ params }: { params: Params }) {
    const { id } = await params;

    const programId = numericId(id);
    const seed = await seedApi([programId && apiEndpoints.program(programId)]);

    return <ApiSeed seed={seed}><ProgramPage id={Number(id)} /></ApiSeed>;
}
