import type { Course, Document, Module, Program } from '@/types/entities';

/**
 * How much a download is, in bytes, from whatever the entity came with; 0 when it does not say.
 * A course that hangs in two groups counts twice, as its files are in the zip twice.
 */
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const courseSize = (course: Course, categoryId?: number): number =>
    categoryId !== undefined
        ? course.documentSizes?.[categoryId] ?? 0
        : course.downloadSize ?? sum(Object.values(course.documentSizes ?? {}));

export const moduleSize = (module: Module): number =>
    sum((module.courses ?? []).map((course) => courseSize(course))) + sum((module.modules ?? []).map(moduleSize));

export const programSize = (program: Program): number =>
    program.downloadSize ?? sum((program.modules ?? []).map(moduleSize));

/** Of a few files picked together; 0 when one of them does not say, as the total would be too low. */
export const documentsSize = (documents: Document[]): number =>
    documents.every((document) => document.fileSize) ? sum(documents.map((document) => document.fileSize ?? 0)) : 0;
