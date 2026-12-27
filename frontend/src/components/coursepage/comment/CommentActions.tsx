import Tooltip from '@/components/ui/Tooltip';
import { Pencil, Trash2 } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

export type CommentActionsProps = {
  onEdit: () => void;
  onDelete: () => void;
  show: boolean;
};

const CommentActions: React.FC<CommentActionsProps> = ({ onEdit, onDelete, show }) => {
  const { t } = useTranslation();

  if (!show) return null;

  return (
    <div
      className="flex items-center gap-1 reveal-on-hover"
    >
      <Tooltip content={t('course-page.comments.dialog.button.edit')}>
        <button
          type="button"
          onClick={onEdit}
          aria-label={t('course-page.comments.dialog.button.edit')}
          className="vtk-icon-button size-7!"
        >
          <Pencil size={15} aria-hidden="true" />
        </button>
      </Tooltip>

      <Tooltip content={t('course-page.comments.dialog.button.delete')}>
        <button
          type="button"
          onClick={onDelete}
          aria-label={t('course-page.comments.dialog.button.delete')}
          className="vtk-icon-button size-7! hover:text-danger-text!"
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  );
};

export default CommentActions;
