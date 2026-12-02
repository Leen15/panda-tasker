import { en } from '@/locales/en';
import { t, type TranslationKey } from '@/lib/i18n';
import { ApiError } from './api';
const MESSAGES: Record<string, string> = {
  get NETWORK_ERROR() {
    return t('m001');
  },
  get BULK_SELECTION_INVALID() {
    return t('m002');
  },
  get STATUS_AMBIGUOUS_FOR_SELECTION() {
    return t('m003');
  },
  get STATUS_NOT_IN_LIST() {
    return t('m004');
  },
  get STATUS_NOT_FOUND() {
    return t('m005');
  },
  get TAG_NOT_IN_PROJECT() {
    return t('m006');
  },
  get TAG_NOT_FOUND() {
    return t('m007');
  },
  get TASK_MOVE_CROSS_PROJECT() {
    return t('m008');
  },
  get TASK_NOT_FOUND() {
    return t('m009');
  },
  get FIELD_IN_USE_BY_FORMULA() {
    return t('m010');
  },
  get FIELD_KEY_TAKEN() {
    return t('m011');
  },
  get FIELD_VALUE_INVALID() {
    return t('m012');
  },
  get QUERY_COLUMN_INVALID() {
    return t('m013');
  },
};
export function codeMessage(code: string) {
  const key = `error.${code}` as TranslationKey;
  return MESSAGES[code] ?? (key in en ? t(key) : t('genericError'));
}
export function errorMessage(error: Error) {
  return error instanceof ApiError ? codeMessage(error.errorCode) : t('genericError');
}
