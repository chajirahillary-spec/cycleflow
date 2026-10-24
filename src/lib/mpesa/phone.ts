import {
  normalizeKenyanPhone,
  formatPhoneDisplay,
  generatePhoneLookupKeys,
  type NormalizedPhone,
} from '@/lib/phoneUtils';

export { normalizeKenyanPhone, formatPhoneDisplay, generatePhoneLookupKeys, type NormalizedPhone };

export function formatKenyanPhoneDisplay(phone: string | null | undefined): string {
  return formatPhoneDisplay(phone);
}

export function isValidKenyanMsisdn(phone: string | null | undefined): boolean {
  return normalizeKenyanPhone(phone).isValid;
}
