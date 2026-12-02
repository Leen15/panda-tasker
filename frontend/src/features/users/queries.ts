import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
export const useContext = () => useQuery({ queryKey: ['context'], queryFn: api.context });
export const useMembers = (projectId: string) =>
  useQuery({ queryKey: ['members', projectId], queryFn: () => api.members(projectId) });

export const NOTIFICATION_KEY = ['notification-preferences'];
