import { z } from 'zod';

export const addToCartSchema = z.object({
  body: z.object({
    productId: z.string({ required_error: 'Product ID is required' }),
    quantity: z.number().min(1, 'Quantity must be at least 1').default(1),
    variantLabel: z.string().trim().max(80).optional().default('')
  })
});

export const updateCartItemSchema = z.object({
  body: z.object({
    quantity: z.number({ required_error: 'Quantity is required' }).min(1, 'Quantity must be at least 1'),
    variantLabel: z.string().trim().max(80).optional().default('')
  })
});

