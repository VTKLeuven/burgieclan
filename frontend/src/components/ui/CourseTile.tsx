import { cn } from '@/lib/utils';
import type { Course } from '@/types/entities';
import { courseColor, courseInitials } from '@/utils/courseLook';

const SIZES = {
    sm: 'size-6 rounded-[7px] text-[9.5px]',
    md: 'size-8 rounded-[9px] text-micro',
    lg: 'size-12 rounded-card text-title',
};

/**
 * A course as a small coloured tile with its initials: the same colour and letters in the sidebar,
 * the lists and on its own page, so a course is recognised before its name is read.
 */
export default function CourseTile({ course, size = 'md', className }: {
    course: Pick<Course, 'id' | 'name' | 'nameNl' | 'nameEn' | 'language' | 'code'>;
    size?: keyof typeof SIZES;
    className?: string;
}) {
    return (
        <span
            aria-hidden="true"
            style={courseColor(course.id)}
            className={cn('plan-course-solid grid shrink-0 place-items-center font-bold tracking-tight select-none', SIZES[size], className)}
        >
            {courseInitials(course)}
        </span>
    );
}
