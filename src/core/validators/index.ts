export { isValidLuhn } from './luhn';
export { isValidVerhoeff, verhoeffCheckDigit } from './verhoeff';

/** Strips everything except ASCII digits. */
export const digitsOnly = (s: string): string => s.replace(/\D/g, '');
