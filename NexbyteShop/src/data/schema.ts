import { z } from 'zod';

const text = z.string().trim().min(1);
const slug = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const productId = slug.refine(id => !Object.hasOwn(Object.prototype, id));
const categoryId = z.int().positive();

export const CATEGORY_ICONS = ['grid', 'headphones', 'cable', 'plug', 'speaker', 'box'] as const;
export const ORDER_STATUSES = ['pendiente', 'confirmado', 'enviado', 'entregado', 'cancelado', 'devuelto'] as const;
export const ORDER_CHANNELS = ['whatsapp', 'tienda', 'otro'] as const;

export const R2_PUBLIC_ORIGIN = 'https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev';
const LOCAL_IMAGE_PATH = /^\/img\/[a-zA-Z0-9_-]{1,100}\.webp$/;
const r2ImagePath = /^(?:products|img)\/[a-zA-Z0-9_-]{1,100}\.webp$/;
const HTTPS_IMAGE_PATH = /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.webp$/;

export function imageOrigin(value: string | undefined) {
  if (!value) return '';
  const origin = value.trim().replace(/\/+$/, '');
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && origin === url.origin && !origin.includes('*') ? origin : '';
  } catch {
    return '';
  }
}

export const uploadOrigin = imageOrigin(import.meta.env?.PUBLIC_R2_UPLOAD_URL);
export const imageBase = imageOrigin(import.meta.env?.PUBLIC_R2_BASE);

export function imageOrigins(env = { PUBLIC_R2_UPLOAD_URL: uploadOrigin, PUBLIC_R2_BASE: imageBase }) {
  return new Set([R2_PUBLIC_ORIGIN, ...Object.values(env).map(imageOrigin).filter(Boolean)]);
}

const allowedOrigins = imageOrigins();

export function isAllowedImageRef(value: string, origins: ReadonlySet<string> = allowedOrigins) {
  const ref = value.trim();
  if (ref.includes('..') || ref.includes('\\') || /\s/.test(ref)) return false;
  if (slug.safeParse(ref).success) return true;
  if (LOCAL_IMAGE_PATH.test(ref)) return true;
  if (ref.startsWith('r2:')) return r2ImagePath.test(ref.slice(3));
  try {
    const url = new URL(ref);
    return url.protocol === 'https:'
      && !url.username && !url.password && !url.search && !url.hash
      && origins.has(url.origin)
      && HTTPS_IMAGE_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

export const imageRefSchema = z.string().trim().min(1).max(500).refine(
  value => isAllowedImageRef(value),
  'Imagen no válida: usa un slug local, /img/<archivo>.webp, r2:(products|img)/<archivo>.webp o una URL https del host de R2'
);

export const categorySchema = z.strictObject({
  id: categoryId,
  name: text.max(50),
  icon: z.enum(CATEGORY_ICONS)
});

export const productSchema = z.strictObject({
  id: productId,
  name: text.max(120),
  category: categoryId,
  price: z.int().min(0).max(999_999_999),
  img: imageRefSchema,
  badge: text.max(30).optional(),
  desc: text.max(1000),
  available: z.boolean()
});

export const slideSchema = z.strictObject({
  id: productId,
  tag: text.max(40),
  title: text.max(70),
  subtitle: text.max(100)
});

export const packageItemSchema = z.strictObject({
  productId,
  quantity: z.int().min(1).max(99),
  suggestedResalePrice: z.int().min(0).max(999_999_999)
});

const packageBaseSchema = z.strictObject({
  id: productId,
  name: text.max(100),
  price: z.int().min(0).max(999_999_999),
  tagline: text.max(50).default('Paquete'),
  description: text.max(300).default('Paquete de accesorios para emprender.'),
  img: imageRefSchema.optional(),
  cta: z.enum(['contenido', 'cotizar']).default('contenido'),
  recommended: z.boolean().default(false),
  items: z.array(packageItemSchema).max(6),
  active: z.boolean().default(true),
  archived: z.boolean().default(false),
  updatedAt: z.int().min(0).default(0)
});

const uniqueItems = (items: ReadonlyArray<{ productId: string }>, ctx: z.RefinementCtx) => {
  if (new Set(items.map(item => item.productId)).size !== items.length) {
    ctx.addIssue({ code: 'custom', message: 'Producto duplicado en el paquete.' });
  }
};

// Documento privado en `packages/{id}`. Nunca se publica tal cual: el catálogo
// público solo recibe `publicPackageSchema` (sin existencias ni campos internos).
export const packageSchema = packageBaseSchema.superRefine(({ items }, ctx) => uniqueItems(items, ctx));

export const publicPackageSchema = packageBaseSchema.omit({ archived: true }).extend({
  tagline: z.string().trim().min(1).max(50),
  description: z.string().trim().min(1).max(300),
  cta: z.enum(['contenido', 'cotizar'])
}).superRefine(({ items }, ctx) => uniqueItems(items, ctx));

export const catalogSchema = z.strictObject({
  version: z.literal(1),
  categories: z.array(categorySchema),
  products: z.array(productSchema),
  featured: z.array(slideSchema),
  packages: z.array(publicPackageSchema).max(6).default([])
}).superRefine(({ categories, products, featured, packages }, ctx) => {
  const categoryIds = new Set(categories.map(c => c.id));
  const productIds = new Set(products.map(p => p.id));
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (categoryIds.size !== categories.length) issue('Categoría duplicada');
  if (productIds.size !== products.length) issue('Producto duplicado');
  if (products.some(p => !categoryIds.has(p.category))) issue('Categoría desconocida');
  if (featured.some(s => !productIds.has(s.id))) issue('Destacado desconocido');
  if (new Set(featured.map(s => s.id)).size !== featured.length) issue('Destacado duplicado');
  if (products.length && !featured.length) issue('Falta un producto destacado');
  if (new Set(packages.map(p => p.id)).size !== packages.length) issue('Paquete duplicado');
  for (const pkg of packages) {
    for (const item of pkg.items) {
      if (!productIds.has(item.productId)) issue(`Producto desconocido en paquete ${pkg.id}: ${item.productId}`);
    }
  }
}).transform(catalog => {
  // Al publicar y al leer catálogos anteriores, nunca usar la reventa interna del CMS.
  const retail = new Map(catalog.products.map(p => [p.id, p.price]));
  for (const pkg of catalog.packages) {
    for (const item of pkg.items) item.suggestedResalePrice = retail.get(item.productId)!;
  }
  return catalog;
});

export const cmsCategorySchema = categorySchema.extend({
  order: z.int().min(0).max(999_999).default(0),
  updatedAt: z.int().min(0).default(0)
});

export const cmsProductSchema = productSchema.omit({ available: true }).extend({
  lastOperation: z.string().max(160).optional(),
  cost: z.int().min(0).max(999_999_999).optional(),
  stock: z.int().min(0).max(999_999),
  minStock: z.int().min(0).max(999_999),
  active: z.boolean(),
  updatedAt: z.int().min(0).default(0)
});

// `pkg:<id>` identifica líneas de paquete sin poder colisionar con IDs de producto.
const storedCartId = z.string().regex(/^(?:[a-zA-Z0-9_-]{1,100}|pkg:[a-zA-Z0-9_-]{1,100})$/)
  .refine(id => !Object.hasOwn(Object.prototype, id));

export const PACKAGE_CART_PREFIX = 'pkg:';
export const packageCartId = (id: string) => PACKAGE_CART_PREFIX + id;

export const orderComponentSchema = z.strictObject({
  productId,
  quantity: z.int().min(1).max(99)
});

// `packageId` y `components` snapshots solo existen en líneas de paquete.
// Los pedidos históricos sin esos campos siguen siendo válidos.
export const orderItemSchema = z.strictObject({
  productId: storedCartId,
  name: text.max(120),
  price: z.int().min(0).max(999_999_999),
  quantity: z.int().min(1).max(999),
  packageId: productId.optional(),
  components: z.array(orderComponentSchema).max(6).optional()
}).superRefine((item, ctx) => {
  if (item.packageId ? item.productId !== packageCartId(item.packageId) : !productId.safeParse(item.productId).success) {
    ctx.addIssue({ code: 'custom', message: 'Identificador de línea inconsistente.' });
  }
  if (item.packageId) {
    if (!item.components?.length) {
      ctx.addIssue({ code: 'custom', message: 'El paquete requiere componentes.' });
    }
  } else if (item.components) {
    ctx.addIssue({ code: 'custom', message: 'Una línea de producto no puede tener componentes.' });
  }
});

export const orderSchema = z.strictObject({
  lastOperation: z.string().max(160).optional(),
  id: slug,
  code: text.max(30),
  customerName: text.max(120),
  customerPhone: z.string().trim().min(6).max(30),
  channel: z.enum(ORDER_CHANNELS),
  status: z.enum(ORDER_STATUSES),
  items: z.array(orderItemSchema).min(1).max(10),
  total: z.int().min(0).max(999_999_999),
  notes: z.string().trim().max(500).default(''),
  stockDeducted: z.boolean(),
  createdAt: z.int().min(0),
  updatedAt: z.int().min(0)
});

export function isLocalSlug(img: string) {
  return /^[a-zA-Z0-9_-]{1,100}$/.test(img);
}

export function parseCatalog(value: unknown, images?: ReadonlySet<string>) {
  const catalog = catalogSchema.parse(value);
  if (images) {
    for (const product of catalog.products) {
      if (isLocalSlug(product.img) && !images.has(product.img)) {
        throw new Error('Imagen no disponible: ' + product.img);
      }
    }
  }
  return catalog;
}

export const CART_STORAGE_KEY = 'nexbyte.cart';
export const FAVORITES_STORAGE_KEY = 'nexbyte.fav';
export const STORAGE_VERSION = 1;

const cartQuantity = z.int().min(1).max(99);
const storedId = productId;
export const cartStorageSchema = z.strictObject({
  version: z.literal(STORAGE_VERSION),
  items: z.record(storedCartId, cartQuantity)
});

export const favoritesStorageSchema = z.strictObject({
  version: z.literal(STORAGE_VERSION),
  items: z.array(storedId).max(1000)
});

type StoredCart = z.infer<typeof cartStorageSchema>;
type StoredFavorites = z.infer<typeof favoritesStorageSchema>;

function isVersioned(raw: unknown): raw is { version: number; items?: unknown } {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw)
    && Object.hasOwn(raw, 'version') && Object.hasOwn(raw, 'items')
    && typeof (raw as { version: unknown }).version === 'number';
}

// Acepta el formato con versión y migra el formato anterior (objeto plano para el carrito,
// arreglo de IDs para favoritos). Cualquier entrada inválida se descarta.
export function parseStoredCart(raw: unknown): { items: StoredCart['items']; migrated: boolean } {
  if (isVersioned(raw)) {
    if (raw.version !== STORAGE_VERSION) return { items: {}, migrated: true };
    if (cartStorageSchema.safeParse(raw).success) {
      return { items: cartStorageSchema.parse(raw).items, migrated: false };
    }
  }
  const items: StoredCart['items'] = {};
  const source = isVersioned(raw) ? raw.items : raw;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [id, quantity] of Object.entries(source)) {
      if (storedCartId.safeParse(id).success && cartQuantity.safeParse(quantity).success) {
        items[id] = quantity as number;
      }
    }
  }
  return { items, migrated: true };
}

export function parseStoredFavorites(raw: unknown): { items: StoredFavorites['items']; migrated: boolean } {
  if (isVersioned(raw)) {
    if (raw.version !== STORAGE_VERSION) return { items: [], migrated: true };
    if (favoritesStorageSchema.safeParse(raw).success) {
      const parsed = favoritesStorageSchema.parse(raw);
      const items = [...new Set(parsed.items)];
      return { items, migrated: items.length !== parsed.items.length };
    }
  }
  const items: string[] = [];
  const source = isVersioned(raw) ? raw.items : raw;
  if (Array.isArray(source)) {
    for (const id of source) {
      if (typeof id === 'string' && storedId.safeParse(id).success && !items.includes(id)) items.push(id);
    }
  }
  return { items, migrated: true };
}

export function storedCart(items: StoredCart['items']): StoredCart {
  return { version: STORAGE_VERSION, items };
}

export function storedFavorites(items: StoredFavorites['items']): StoredFavorites {
  return { version: STORAGE_VERSION, items };
}
