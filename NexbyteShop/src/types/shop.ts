import type { z } from 'zod';
import type {
  catalogSchema,
  cmsCategorySchema,
  cmsProductSchema,
  orderItemSchema,
  orderSchema,
  ORDER_CHANNELS,
  ORDER_STATUSES
} from '../data/schema.ts';

export type CatalogData = z.infer<typeof catalogSchema>;
export type Product = CatalogData['products'][number];
export type Category = CatalogData['categories'][number];
export type Featured = CatalogData['featured'][number];
export type Cart = Record<string, number>;
export type CartLine = { product: Product; quantity: number };
export type AddProduct = (product: Product, quantity?: number) => void;

export type CmsCategory = z.infer<typeof cmsCategorySchema>;
export type CmsProduct = z.infer<typeof cmsProductSchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type Order = z.infer<typeof orderSchema>;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderChannel = (typeof ORDER_CHANNELS)[number];
