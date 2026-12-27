export interface UploadFormData {
    name: string;
    course: number;
    category: number;
    year: string;
    anonymous: boolean;
    /** Made with AI, for the greater part: listed apart and marked. */
    aiGenerated: boolean;
    file: File | null;
    tagIds: number[];
    tagQueries: string[];
    parts: string[];
}

export interface UploadFormProps {
    isOpen: boolean;
    onClose: () => void;
}