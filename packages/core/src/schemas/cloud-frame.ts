import { z } from 'zod';
const hexKey = z
  .string()
  .regex(/^[a-f0-9]{64}$/i)
  .refine((k) => !/^0+$/.test(k));
export const CameraSession = z.object({
  vendor: z.object({
    vendor: z.literal(4),
    vendor_params: z.object({
      p2p_id: z.string().regex(/^[A-Za-z0-9]{1,8}-[0-9]{1,12}-[A-Za-z0-9]{1,8}$/),
      init_string: z.string().min(2).max(2048),
    }),
  }),
  public_key: hexKey,
  sign: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[A-Za-z0-9_+/=-]+$/),
});
export const CameraAccepted = z.object({ result: z.literal('success') });
