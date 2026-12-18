/**
 * Contact form field limits. Kept free of zod so client components can use
 * them without pulling the validation library into the browser bundle.
 * Single source for Zod `.max()` (lib/validators/contact_us) and form `maxLength`.
 */
export const CONTACT_US_FIELD_MAX = {
  full_name: 200,
  subject: 200,
  message: 5000,
  phone: 30,
  email: 254,
} as const;

export type ContactUsFieldKey = keyof typeof CONTACT_US_FIELD_MAX;
