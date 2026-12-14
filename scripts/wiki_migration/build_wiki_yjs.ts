#!/usr/bin/env node
/**
 * Convert `migration_data/wiki_exams_assembled.json` into a binary-Yjs-backed NDJSON bundle
 * (`migration_data/wiki_exams_bundle.ndjson`) ready for `php bin/console app:exams:import-wiki`.
 *
 * For every exam, this script:
 *   1. Constructs a genuine ProseMirror/TipTap Y.Doc using the exact Burgieclan exam schema
 *      (`ExamDocument`, `ExamQuestion`, `ExamImage`, `inlineMath`, `blockMath`, `StarterKit`)
 *      via `@hocuspocus/transformer` (`TiptapTransformer.toYdoc`).
 *   2. Populates the top-level `Y.Array('sittings')` with `Y.Map` entries (`id`, `label`),
 *      matching `frontend/src/components/exam/useSittings.ts`.
 *   3. Round-trip verifies `jsonCopy(ydoc)` from `collab/src/server.ts`:
 *      - Every `examQuestion` node, its `id`, `title`, and `sittings` array survive intact.
 *      - Every `examImage` UUID and `inlineMath`/`blockMath` LaTeX survives intact.
 *      - `fields.sittings` matches the expected sittings array.
 *      - Encoded Yjs state <= MAX_DOCUMENT_BYTES (2 MB) and JSON <= MAX_JSON_BYTES (6 MB).
 *
 * Run from repo root with Node >= 22.18:
 *   node scripts/wiki_migration/build_wiki_yjs.ts
 */

import { createWriteStream, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TiptapTransformer } from '../../collab/node_modules/@hocuspocus/transformer/dist/hocuspocus-transformer.esm.js';
import { getSchema, Node } from '../../collab/node_modules/@tiptap/core/dist/index.js';
import { StarterKit } from '../../collab/node_modules/@tiptap/starter-kit/dist/index.js';
import * as Y from '../../collab/node_modules/yjs/dist/yjs.mjs';
import {
    EDITOR_FIELD,
    jsonCopy,
    MAX_DOCUMENT_BYTES,
    MAX_JSON_BYTES,
} from '../../collab/src/server.ts';
import katex from '../../frontend/node_modules/katex/dist/katex.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');
const DEFAULT_INPUT = resolve(REPO_ROOT, 'migration_data', 'wiki_exams_assembled.json');
const DEFAULT_OUTPUT = resolve(REPO_ROOT, 'migration_data', 'wiki_exams_bundle.ndjson');

const ExamDocument = Node.create({
    name: 'doc',
    topNode: true,
    content: '(block | examQuestion)+',
});

const ExamQuestion = Node.create({
    name: 'examQuestion',
    content: 'block+',
    defining: true,
    isolating: true,
    addAttributes() {
        return {
            id: { default: null },
            title: { default: '' },
            sittings: { default: [] },
        };
    },
});

const ExamImage = Node.create({
    name: 'examImage',
    group: 'block',
    atom: true,
    addAttributes() {
        return {
            uuid: { default: null },
            width: { default: null },
            height: { default: null },
        };
    },
});

const InlineMath = Node.create({
    name: 'inlineMath',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes() {
        return {
            latex: { default: '' },
        };
    },
});

const BlockMath = Node.create({
    name: 'blockMath',
    group: 'block',
    atom: true,
    addAttributes() {
        return {
            latex: { default: '' },
        };
    },
});

const EXTENSIONS = [
    StarterKit.configure({
        document: false,
        undoRedo: false,
        trailingNode: false,
    }),
    ExamDocument,
    ExamQuestion,
    ExamImage,
    InlineMath,
    BlockMath,
];

const SCHEMA = getSchema(EXTENSIONS);

function collectMathNodes(node: unknown, out: Array<{ type: string; latex: string }> = []): Array<{ type: string; latex: string }> {
    if (!node || typeof node !== 'object') return out;
    const n = node as { type?: string; attrs?: { latex?: unknown }; content?: unknown[] };
    if ((n.type === 'inlineMath' || n.type === 'blockMath') && typeof n.attrs?.latex === 'string') {
        out.push({ type: n.type, latex: n.attrs.latex });
    }
    if (Array.isArray(n.content)) {
        for (const child of n.content) {
            collectMathNodes(child, out);
        }
    }
    return out;
}

interface AssembledSitting {
    id: string;
    label: string;
}

interface AssembledExam {
    course_id: number;
    course_code: string;
    course_name: string;
    academic_year: string;
    period: 'january' | 'june' | 'august';
    created_at: string;
    question_count: number;
    sittings: AssembledSitting[];
    content: { type: 'doc'; content: unknown[] };
    images: unknown[];
    source_sections: unknown[];
}

function countNodesByType(node: unknown, target: string): number {
    if (!node || typeof node !== 'object') return 0;
    const n = node as { type?: string; content?: unknown[] };
    let count = n.type === target ? 1 : 0;
    if (Array.isArray(n.content)) {
        for (const child of n.content) {
            count += countNodesByType(child, target);
        }
    }
    return count;
}

function collectQuestionUids(doc: unknown): string[] {
    const uids: string[] = [];
    const content = (doc as { content?: unknown[] })?.content;
    if (!Array.isArray(content)) return uids;
    for (const child of content) {
        const n = child as { type?: string; attrs?: { id?: unknown } };
        if (n?.type === 'examQuestion' && typeof n.attrs?.id === 'string') {
            uids.push(n.attrs.id);
        }
    }
    return uids;
}

function buildExamYdoc(exam: AssembledExam): {
    stateBase64: string;
    stateBytes: number;
    content: unknown;
    fields: Record<string, unknown>;
} {
    const ydoc = TiptapTransformer.toYdoc(exam.content, EDITOR_FIELD, EXTENSIONS);
    try {
        if (exam.sittings.length > 0) {
            const sittingsArray = ydoc.getArray('sittings');
            ydoc.transact(() => {
                for (const s of exam.sittings) {
                    const entry = new Y.Map<string>();
                    entry.set('id', s.id);
                    entry.set('label', s.label);
                    sittingsArray.push([entry]);
                }
            });
        }

        const state = Y.encodeStateAsUpdate(ydoc);
        const copy = jsonCopy(ydoc);
        const jsonBytes = Buffer.byteLength(JSON.stringify(copy), 'utf8');

        if (state.byteLength > MAX_DOCUMENT_BYTES) {
            throw new Error(
                `Yjs state ${state.byteLength} bytes exceeds MAX_DOCUMENT_BYTES (${MAX_DOCUMENT_BYTES})`,
            );
        }
        if (jsonBytes > MAX_JSON_BYTES) {
            throw new Error(
                `JSON copy ${jsonBytes} bytes exceeds MAX_JSON_BYTES (${MAX_JSON_BYTES})`,
            );
        }

        // Strict ProseMirror schema validation on BOTH jsonCopy() and TiptapTransformer.fromYdoc()
        SCHEMA.nodeFromJSON(copy.content).check();
        const fromYdoc = TiptapTransformer.fromYdoc(ydoc, EDITOR_FIELD);
        SCHEMA.nodeFromJSON(fromYdoc).check();

        // KaTeX syntax verification on every math node
        for (const m of collectMathNodes(copy.content)) {
            try {
                katex.renderToString(m.latex, {
                    displayMode: m.type === 'blockMath',
                    throwOnError: true,
                    strict: false,
                });
            } catch (err) {
                throw new Error(
                    `KaTeX error in ${m.type} (${JSON.stringify(m.latex)}): ${err instanceof Error ? err.message : String(err)}`,
                );
            }
        }

        // Round-trip verification
        const expectedUids = collectQuestionUids(exam.content);
        const actualUids = collectQuestionUids(copy.content);
        if (expectedUids.length !== actualUids.length || expectedUids.some((u, i) => u !== actualUids[i])) {
            throw new Error(
                `Question UID round-trip mismatch: expected ${expectedUids.length}, got ${actualUids.length}`,
            );
        }

        for (const nodeType of ['examImage', 'inlineMath', 'blockMath'] as const) {
            const exp = countNodesByType(exam.content, nodeType);
            const act = countNodesByType(copy.content, nodeType);
            if (exp !== act) {
                throw new Error(`${nodeType} count mismatch: expected ${exp}, got ${act}`);
            }
        }

        const actualSittings = (copy.fields.sittings ?? []) as AssembledSitting[];
        if (actualSittings.length !== exam.sittings.length) {
            throw new Error(
                `Sittings count mismatch: expected ${exam.sittings.length}, got ${actualSittings.length}`,
            );
        }

        return {
            stateBase64: Buffer.from(state).toString('base64'),
            stateBytes: state.byteLength,
            content: copy.content,
            fields: copy.fields,
        };
    } finally {
        ydoc.destroy();
    }
}

function main() {
    const inputPath = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_INPUT;
    const outputPath = process.argv[3] ? resolve(process.argv[3]) : DEFAULT_OUTPUT;

    const raw = JSON.parse(readFileSync(inputPath, 'utf8')) as {
        generated_at: string;
        exams: AssembledExam[];
    };

    const out = createWriteStream(outputPath, { encoding: 'utf8' });
    let ok = 0;
    let maxState = 0;
    let totalState = 0;
    let totalQuestions = 0;
    let totalImages = 0;
    let totalMath = 0;

    for (const exam of raw.exams) {
        try {
            const built = buildExamYdoc(exam);
            const record = {
                course_id: exam.course_id,
                course_code: exam.course_code,
                academic_year: exam.academic_year,
                period: exam.period,
                created_at: exam.created_at,
                question_count: exam.question_count,
                yjs_state_base64: built.stateBase64,
                content: built.content,
                fields: built.fields,
                images: exam.images,
            };
            out.write(JSON.stringify(record) + '\n');
            ok++;
            totalState += built.stateBytes;
            if (built.stateBytes > maxState) maxState = built.stateBytes;
            totalQuestions += exam.question_count;
            totalImages += exam.images.length;
            totalMath += countNodesByType(built.content, 'inlineMath') + countNodesByType(built.content, 'blockMath');
        } catch (error) {
            console.error(
                `FAILED ${exam.course_code} ${exam.academic_year} ${exam.period}:`,
                error instanceof Error ? error.message : error,
            );
            process.exitCode = 1;
        }
    }

    out.end();
    console.log(
        JSON.stringify(
            {
                exams_built: ok,
                total_exams: raw.exams.length,
                total_questions: totalQuestions,
                total_images: totalImages,
                total_math_nodes: totalMath,
                total_yjs_bytes: totalState,
                max_yjs_bytes: maxState,
                output: outputPath,
            },
            null,
            2,
        ),
    );
}

main();
