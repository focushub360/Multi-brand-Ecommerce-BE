import { z } from 'zod';

export const adminProductIdParamsSchema = z.object({ params: z.object({ id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid product ID.') }) });

const returnPolicySchema = z.object({
  returnType: z.enum(['NO_RETURN', 'DAMAGED_ONLY', 'REPLACEMENT_ONLY', 'RETURN_AND_REFUND']).optional(),
  allowedReturnTypes: z.array(z.enum(['NO_RETURN', 'DAMAGED_ONLY', 'REPLACEMENT_ONLY', 'RETURN_AND_REFUND'])).min(1).max(4).optional(),
  allowedReturnReasons: z.array(z.string().trim().min(2).max(200)).max(20).optional(),
  returnWindowDays: z.coerce.number().int().min(0).max(90).optional()
}).optional();

const deliveryInfoSchema = z.object({
  standardDays: z.string().trim().min(1).max(100).optional(),
  shippingFee: z.string().trim().max(100).optional(),
  dispatchTime: z.string().trim().max(100).optional()
}).optional();

const productVariantSchema = z.object({
  label: z.string().trim().min(1, 'Variant label is required').max(80),
  color: z.string().trim().max(50).optional().default(''),
  colorHex: z.string().trim().max(20).optional().default(''),
  size: z.string().trim().max(50).optional().default(''),
  sku: z.string().trim().max(50).optional().default(''),
  price: z.coerce.number().finite().gt(0, 'Variant price must be positive'),
  mrp: z.coerce.number().finite().gt(0).optional(),
  stock: z.coerce.number().int().min(0).max(100000000).optional().default(0),
  isDefault: z.boolean().optional().default(false)
});

export const createProductSchema = z.object({
  body: z.object({
    name: z.string({ required_error: 'Product name is required' }).trim().min(2).max(160),
    sku: z.string({ required_error: 'SKU is required' }).trim().min(2).max(50).regex(/^[A-Za-z0-9_-]+$/).toUpperCase(),
    category: z.string({ required_error: 'Category is required' }).trim().min(1),
    subcategory: z.string({ required_error: 'Subcategory is required' }).trim().min(2).max(100),
    brand: z.string().trim().max(80).optional().default('GROVE Prime'),
    description: z
      .string()
      .max(5000)
      .optional()
      .transform((v) => (v && v.trim().length >= 2 ? v.trim() : 'Quality verified commercial product.')),
    price: z.coerce.number({ required_error: 'Selling price is required' }).finite().gt(0),
    mrp: z.coerce.number().finite().gt(0).optional(),
    gstRate: z.coerce.number().min(0).max(28).optional().default(18),
    stock: z.coerce.number().int().min(0).max(100000000).default(0),
    threshold: z.coerce.number().int().min(0).max(100000000).optional().default(10),
    status: z.enum(['Active', 'Draft']).optional().default('Active'),
    isAcceptingOrders: z.boolean().optional().default(true),
    image: z.string().trim().max(10000000).optional().default('/images/card-agri-clean.png'),
    images: z.array(z.string().trim().max(10000000)).max(20).optional(),
    specs: z.record(z.any()).optional(),
    specifications: z.record(z.any()).optional(),
    highlights: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
    variants: z.array(productVariantSchema).max(30).optional(),
    warranty: z.string().trim().max(200).optional().default(''),
    deliveryInfo: deliveryInfoSchema,
    returnPolicy: returnPolicySchema
  }).strict().refine((body) => body.mrp === undefined || body.mrp >= body.price, 'MRP must be equal to or higher than selling price.')
});

export const updateProductSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(160).optional(),
    sku: z.string().trim().min(2).max(50).regex(/^[A-Za-z0-9_-]+$/).transform((value) => value.toUpperCase()).optional(),
    description: z.string().trim().max(5000).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    subcategory: z.string().trim().min(2).max(100).optional(),
    brand: z.string().trim().max(80).optional(),
    price: z.coerce.number().finite().gt(0).optional(),
    mrp: z.coerce.number().finite().gt(0).optional(),
    gstRate: z.coerce.number().finite().min(0).max(28).optional(),
    stock: z.coerce.number().int().min(0).max(100000000).optional(),
    threshold: z.coerce.number().int().min(0).max(100000000).optional(),
    status: z.enum(['Active', 'Draft', 'Archived', 'Pending Approval', 'Rejected']).optional(),
    isAcceptingOrders: z.boolean().optional(),
    image: z.string().trim().max(10000000).optional(),
    images: z.array(z.string().trim().max(10000000)).max(20).optional(),
    specs: z.record(z.any()).optional(),
    specifications: z.record(z.any()).optional(),
    highlights: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
    variants: z.array(productVariantSchema).max(30).optional(),
    warranty: z.string().trim().max(200).optional(),
    deliveryInfo: deliveryInfoSchema,
    returnPolicy: returnPolicySchema
  }).strict().refine((body) => Object.keys(body).length > 0, 'At least one product field must be provided.')
});

export const queryProductSchema = z.object({
  query: z.object({
    q: z.string().optional(),
    category: z.string().optional(),
    subcategory: z.string().optional(),
    brand: z.string().optional(),
    minPrice: z.string().optional().transform((v) => (v ? parseFloat(v) : undefined)),
    maxPrice: z.string().optional().transform((v) => (v ? parseFloat(v) : undefined)),
    inStock: z.string().optional().transform((v) => v === 'true'),
    sort: z.string().optional(),
    page: z.string().optional().transform((v) => (v ? parseInt(v, 10) : 1)),
    limit: z.string().optional().transform((v) => (v ? parseInt(v, 10) : 20))
  })
});

