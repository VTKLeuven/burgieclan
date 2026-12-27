import { useUser } from '@/components/UserContext';
import { HydraCollection, isErrorResponse, useApi } from '@/hooks/useApi';
import { Document, type Course, type DocumentCategory } from '@/types/entities';
import { convertToDocument } from '@/utils/convertToEntity';
import { ApiError } from '@/utils/error/apiError';
import { useEffect, useState } from 'react';

export interface DocumentFilters {
    name?: string;
    tagIds?: number[];
    creator?: string;
    year?: string;
    part?: string;
}

export interface DocumentSortOptions {
    field: string;
    direction: 'asc' | 'desc';
}

export interface DocumentsQueryOptions {
    page?: number;
    itemsPerPage?: number;
    pagination?: boolean;
    course?: Course | Course[];
    category?: DocumentCategory;
    onlyUserDocuments?: boolean;
    userId?: number;
    filters?: DocumentFilters;
    sort?: DocumentSortOptions;
    includeFileMetadata?: boolean;
}

export function buildDocumentsQueryUrl({
    page = 1,
    itemsPerPage = 30,
    pagination = true,
    course,
    category,
    onlyUserDocuments = false,
    userId,
    filters,
    sort,
    includeFileMetadata = true,
}: DocumentsQueryOptions): string {
    let url = pagination
        ? `/api/documents?page=${page}&itemsPerPage=${itemsPerPage}`
        : '/api/documents?pagination=false';

    if (!includeFileMetadata) {
        url += '&includeFileMetadata=false';
    }

    // Filter by user if onlyUserDocuments is true
    if (onlyUserDocuments && userId !== undefined) {
        url += `&creator=${encodeURIComponent(`/api/users/${userId}`)}`;
    }

    // Add course filter if provided. The exact SearchFilter takes `course[]` for
    // "any of these", which keeps paging and sorting on the server for the whole set.
    if (Array.isArray(course)) {
        course.forEach(c => {
            url += `&course[]=${encodeURIComponent('/api/courses/' + c.id)}`;
        });
    } else if (course) {
        url += `&course=${encodeURIComponent('/api/courses/' + course.id)}`;
    }

    // Add category filter if provided
    if (category) {
        url += `&category=${encodeURIComponent('/api/document_categories/' + category.id)}`;
    }

    // Add additional filters if provided
    if (filters) {
        if (filters.name) {
            url += `&name=${encodeURIComponent(filters.name)}`;
        }
        if (filters.tagIds && filters.tagIds.length > 0) {
            filters.tagIds.forEach(tagId => {
                url += `&tags[]=/api/tags/${tagId}`;
            });
        }
        if (filters.creator) {
            url += `&creator.fullName=${encodeURIComponent(filters.creator)}`;
        }
        if (filters.year) {
            url += `&year=${encodeURIComponent(filters.year)}`;
        }
        if (filters.part) {
            url += `&part=${encodeURIComponent(filters.part)}`;
        }
    }

    // What was made with AI always comes last, on the last pages of a long list
    url += '&order[ai_generated]=asc';

    // Add sorting if provided
    if (sort) {
        // API expects order[fieldName]=<direction>
        const fieldMap: Record<string, string> = {
            'name': 'name',
            'year': 'year',
            'updatedAt': 'updatedAt',
            'createdAt': 'createdAt',
            'creator.fullName': 'creator.fullName'
        };

        const apiField = fieldMap[sort.field] || sort.field;
        url += `&order[${apiField}]=${sort.direction}`;

        // Every sortable field except the name has ties - a whole academic year
        // shares one `year` value. Postgres returns tied rows in no fixed order,
        // so without a tiebreaker a row can repeat on page 2 and never appear at
        // all on page 1. Name is unique enough to make paging deterministic.
        if (apiField !== 'name') {
            url += '&order[name]=asc';
        }
    }

    return url;
}

const useRetrieveDocuments = (
    page: number,
    itemsPerPage: number = 30,
    /** One course, or several whose documents come back as one list (e.g. a course and its identical courses). */
    course?: Course | Course[],
    category?: DocumentCategory,
    onlyUserDocuments: boolean = true,
    filters?: DocumentFilters,
    sort?: DocumentSortOptions,
    includeFileMetadata: boolean = true,
) => {
    const { user } = useUser();
    const { request, loading } = useApi<HydraCollection<unknown>>();
    const [documents, setDocuments] = useState<Document[]>([]);
    const [totalItems, setTotalItems] = useState<number>(0);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        // An earlier question may be answered last; its answer must not replace the newer one.
        let outdated = false;
        const fetchDocuments = async () => {
            try {
                setError(null);
                const url = buildDocumentsQueryUrl({
                    page,
                    itemsPerPage,
                    course,
                    category,
                    onlyUserDocuments,
                    userId: user?.id,
                    filters,
                    sort,
                    includeFileMetadata,
                });

                const response = await request('GET', url);
                if (outdated) return;

                if (!response) {
                    throw new ApiError('Failed to fetch documents', 500);
                }

                if (isErrorResponse(response)) {
                    throw new ApiError(response.error.message ?? 'Failed to fetch documents', response.error.status ?? 500);
                }

                const documents: Document[] = response['hydra:member'].map(convertToDocument);
                const totalItems: number = response['hydra:totalItems'];
                setDocuments(documents);
                setTotalItems(totalItems);
            } catch (err) {
                if (!outdated) setError(err instanceof Error ? err.message : 'Failed to fetch documents');
            }
        };

        fetchDocuments();
        return () => {
            outdated = true;
        };
    }, [user, page, itemsPerPage, course, category, onlyUserDocuments, filters, sort, includeFileMetadata, request]);

    return { documents, totalItems, loading, error };
};

export default useRetrieveDocuments;
