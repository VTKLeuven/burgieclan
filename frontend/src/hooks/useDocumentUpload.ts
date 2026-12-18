import { ApiClient } from '@/actions/api';
import { invalidateApiCache, isErrorResponse, useApi } from '@/hooks/useApi';
import { UploadFormData } from '@/types/upload';
import { FILE_SIZE_MB } from '@/utils/constants/upload';
import { convertToTag } from '@/utils/convertToEntity';
import { ApiError } from '@/utils/error/apiError';
import { type TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface UploadStatus {
    type: 'error' | 'success' | null;
    message: string | null;
}

const getDetailedErrorMessage = (error: unknown, t: TFunction): string => {
    // Technical error to user-friendly message mapping
    const errorMessages: Record<string, string> = {
        'Body is unusable': t('upload.errors.unusable_body'),
        'Payload Too Large': t('upload.errors.payload_too_large', { size: FILE_SIZE_MB }),
        'Unsupported Media Type': t('upload.errors.unsupported_format'),
        'Network Error': t('network_error'),
        'CORS Error': t('cors_error'),
        'Token Expired': t('token_expired'),
        '413': t('upload.errors.payload_too_large', { size: FILE_SIZE_MB }),
        '415': t('upload.errors.unsupported_format'),
        '429': t('upload.errors.rate_limit')
    };

    if (error instanceof ApiError) {
        if (error.status === 400) {
            if (/exceeds the maximum allowed size/i.test(error.message)) {
                return t('upload.errors.payload_too_large', { size: FILE_SIZE_MB });
            }
            if (/not allowed|unsupported/i.test(error.message)) {
                return t('upload.errors.unsupported_format');
            }
            if (error.message.trim() !== '') {
                return error.message;
            }
        }
        const statusMessage = errorMessages[error.status.toString()];
        const messageMatch = errorMessages[error.message];
        return messageMatch || statusMessage || t('unexpected');
    }

    if (error instanceof Error) {
        return errorMessages[error.message] || t('unexpected');
    }

    return t('unexpected');
};

export const useDocumentUpload = () => {
    const [status, setStatus] = useState<UploadStatus>({ type: null, message: null });
    const [isUploading, setIsUploading] = useState(false);
    const { t } = useTranslation();
    const { request, loading: isTagLoading } = useApi();

    // Create a new tag and return its ID
    const createTag = async (tagName: string): Promise<number | null> => {
            const response = await request('POST', '/api/tags', { name: tagName });

            if (response && !isErrorResponse(response)) {
                const tag = convertToTag(response);
                return tag.id;
            }
            return null;
    };

    const uploadDocument = async (data: UploadFormData): Promise<boolean> => {
        setStatus({ type: null, message: null });
        setIsUploading(true);

        try {
            if (!data.file) {
                throw new Error(t('upload.errors.no_file'));
            }

            // Pre-upload validations
            if (data.file.size > FILE_SIZE_MB * 1024 * 1024) {
                throw new Error('Payload Too Large');
            }

            const formData = new FormData();
            formData.append('file', data.file);
            formData.append('name', data.name);
            formData.append('course', `/api/courses/${data.course}`);
            formData.append('category', `/api/document_categories/${data.category}`);
            formData.append('year', data.year);
            formData.append('anonymous', data.anonymous.toString()); // Converting the boolean to string since FormData values must be strings

            // Process existing tags
            if (data.tagIds && data.tagIds.length > 0) {
                data.tagIds.forEach(tagId => {
                    formData.append('tags[]', `/api/tags/${tagId}`);
                });
            }

            // Process new tags - create them first and then add their IDs
            if (data.tagQueries && data.tagQueries.length > 0) {
                const newTagPromises = data.tagQueries.map(tagName => createTag(tagName));
                const newTagIds = await Promise.all(newTagPromises);

                // Add the newly created tags to the form data
                newTagIds.forEach(tagId => {
                    if (tagId) {
                        formData.append('tags[]', `/api/tags/${tagId}`);
                    }
                });
            }

            // Process course parts
            if (data.parts && data.parts.length > 0) {
                data.parts.forEach(part => {
                    formData.append('parts[]', part);
                });
            }

            // Call ApiClient directly so backend 400 validation details reach getDetailedErrorMessage
            // instead of being collapsed into `null` by useApi().request().
            let result: unknown;
            try {
                result = await ApiClient('POST', '/api/documents', formData);
            } catch {
                // Login redirect from ApiClient; let Next.js navigate without flashing an error.
                return false;
            }

            if (isErrorResponse(result)) {
                const apiMessage = result.error?.detail ?? result.error?.message ?? t('unexpected');
                const apiStatus = result.error?.status ?? 500;
                throw new ApiError(apiMessage, apiStatus);
            }

            if (!result) {
                throw new Error(t('unexpected'));
            }

            invalidateApiCache();
            setStatus({
                type: 'success',
                message: t('upload.dialog.success')
            });

            return true;
        } catch (err) {
            const message = getDetailedErrorMessage(err, t);
            setStatus({
                type: 'error',
                message
            });
            return false;
        } finally {
            setIsUploading(false);
        }
    };

    return {
        isLoading: isUploading || isTagLoading,
        status,
        uploadDocument,
        resetStatus: () => setStatus({ type: null, message: null })
    };
};