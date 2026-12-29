import type { z } from 'zod';
import type {
  catalogSchema,
  cmsCategorySchema,
  cmsProductSchema,
  orderItemSchema,
  orderSchema,
  packageSchema,
  publicPackageSchema,
  ORDER_CHANNELS,
  ORDER_STATUSES
} from '../data/schema.ts';

export type CatalogData = z.infer<typeof catalogSchema>;
export type Product = CatalogData['products'][number];
export type Category = CatalogData['categories'][number];
export type Featured = CatalogData['featured'][number];
export type PublicPackage = z.infer<typeof publicPackageSchema>;
export type Cart = Record<string, number>;
// Las líneas de paquete usan `product` con el precio comercial del paquete y
// `package` con la composición; los componentes nunca se desglosan en el carrito.
export type CartLine = { product: Product; quantity: number; package?: PublicPackage };
export type AddProduct = (product: Product, quantity?: number) => void;

export type CmsCategory = z.infer<typeof cmsCategorySchema>;
export type CmsProduct = z.infer<typeof cmsProductSchema>;
export type CmsPackage = z.infer<typeof packageSchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type Order = z.infer<typeof orderSchema>;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderChannel = (typeof ORDER_CHANNELS)[number];
