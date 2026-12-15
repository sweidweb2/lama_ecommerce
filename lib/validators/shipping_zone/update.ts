import { z } from "zod";

/** Schema for admin updating a shipping zone. */
export const updateShippingZoneSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1, "Zone name is required").max(200),
  estimated_time: z.string().max(500).nullable().optional(),
  // Required: an empty fee used to mean free shipping silently. 0 = free.
  fee: z
    .number({ error: "Shipping fee is required (enter 0 for free shipping)" })
    .min(0, "Fee must be 0 or more"),
});

export type UpdateShippingZoneInput = z.infer<typeof updateShippingZoneSchema>;
