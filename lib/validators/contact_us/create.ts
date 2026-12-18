import { z } from "zod";

import {
  CONTACT_US_FIELD_MAX,
  type ContactUsFieldKey,
} from "@/lib/constants/contact-us";

export { CONTACT_US_FIELD_MAX, type ContactUsFieldKey };

export const createContactUsSchema = z.object({
  full_name: z
    .string()
    .min(1, "Name is required")
    .max(
      CONTACT_US_FIELD_MAX.full_name,
      `Name must be at most ${CONTACT_US_FIELD_MAX.full_name} characters`,
    ),
  email: z
    .string()
    .email("Please enter a valid email address")
    .max(
      CONTACT_US_FIELD_MAX.email,
      `Email must be at most ${CONTACT_US_FIELD_MAX.email} characters`,
    ),
  message: z
    .string()
    .min(1, "Message is required")
    .max(
      CONTACT_US_FIELD_MAX.message,
      `Message must be at most ${CONTACT_US_FIELD_MAX.message} characters`,
    ),
  subject: z
    .string()
    .min(1, "Subject is required")
    .max(
      CONTACT_US_FIELD_MAX.subject,
      `Subject must be at most ${CONTACT_US_FIELD_MAX.subject} characters`,
    ),
  phone: z
    .string()
    .max(
      CONTACT_US_FIELD_MAX.phone,
      `Phone must be at most ${CONTACT_US_FIELD_MAX.phone} characters`,
    )
    .optional()
    .nullable()
    .transform((v) => (v && v.trim()) || null),
});

export type CreateContactUsInput = z.infer<typeof createContactUsSchema>;
