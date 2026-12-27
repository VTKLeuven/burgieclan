import type { Course, Module } from '@/types/entities';

/** A group of the curriculum with everything below it counted. */
export interface TreeNode {
    /** The ids from the page down to here: a module can hang in two places, and each opens apart. */
    key: string;
    module: Module;
    courses: Course[];
    children: TreeNode[];
    /** The different courses in here and below. */
    count: number;
    /** What those courses add up to; null where the student picks from them and a total means nothing. */
    credits: number | null;
}

const ELECTIVE = /elective|keuze|option|optie/i;

const isElective = (module: Module) => module.isElective === true || ELECTIVE.test(module.name ?? '');

export function uniqueCourses(nodes: TreeNode[], own: Course[] = []): Course[] {
    const courses = new Map(own.map((course) => [course.id, course]));
    const walk = (node: TreeNode) => {
        node.courses.forEach((course) => courses.set(course.id, course));
        node.children.forEach(walk);
    };
    nodes.forEach(walk);
    return [...courses.values()];
}

function makeNode(key: string, module: Module, courses: Course[], children: TreeNode[], elective: boolean): TreeNode {
    const all = uniqueCourses(children, courses);
    const credits = all.reduce((sum, course) => sum + (course.credits ?? 0), 0);
    const countable = !elective && credits > 0 && children.every((child) => child.credits !== null || child.count === 0);
    return { key, module, courses, children, count: all.length, credits: countable ? credits : null };
}

export function buildTree(modules: Module[], parentKey = '', inElective = false): TreeNode[] {
    return modules.map((module) => {
        const key = parentKey ? `${parentKey}-${module.id}` : String(module.id);
        const elective = inElective || isElective(module);
        return makeNode(key, module, module.courses ?? [], buildTree(module.modules ?? [], key, elective), elective);
    });
}

/** The tree with only these courses, without the groups that hold none of them. */
export function filterTree(nodes: TreeNode[], ids: ReadonlySet<number>): TreeNode[] {
    return nodes
        .map((node) => makeNode(
            node.key,
            node.module,
            node.courses.filter((course) => ids.has(course.id)),
            filterTree(node.children, ids),
            node.credits === null,
        ))
        .filter((node) => node.count > 0);
}

export const treeKeys = (nodes: TreeNode[]): string[] => nodes.flatMap((node) => [node.key, ...treeKeys(node.children)]);

/** The first group, down to the first courses in it, so the page opens on something to read. */
export function openAtFirst(nodes: TreeNode[]): string[] {
    const keys: string[] = [];
    let node: TreeNode | undefined = nodes.find((candidate) => candidate.count > 0);
    while (node) {
        keys.push(node.key);
        if (node.courses.length > 0) break;
        node = node.children.find((candidate) => candidate.count > 0);
    }
    return keys;
}
