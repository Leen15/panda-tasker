import type { Announcements } from '@dnd-kit/core';
import { t } from './i18n';
const announcements: Announcements = {
  onDragStart: ({ active }) => t('dnd.start', { id: active.id }),
  onDragOver: ({ active, over }) =>
    over ? t('dnd.over', { id: active.id, target: over.id }) : t('dnd.outside', { id: active.id }),
  onDragEnd: ({ active }) => t('dnd.end', { id: active.id }),
  onDragCancel: ({ active }) => t('dnd.cancel', { id: active.id }),
};
export function dragAccessibility() {
  return { announcements, screenReaderInstructions: { draggable: t('dnd.instructions') } };
}
