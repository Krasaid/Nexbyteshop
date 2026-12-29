import { publicPackageSchema } from './schema.ts';
import { products } from './catalogo.ts';
import type { PublicPackage } from '../types/shop.ts';

// Configuración ilustrativa de respaldo mientras el catálogo público no tenga
// paquetes publicados desde el CMS. Los paquetes publicados tienen prioridad.
export { publicPackageSchema };
export type { PublicPackage };
export const MAX_RESALE_PRICE = 999_999_999;

// Precios en centavos de USD. Reventa sugerida: valor ilustrativo, no garantiza ganancias.
export const packages: PublicPackage[] = [
  {
    id: 'inicial',
    name: 'Inicial',
    price: 2500,
    tagline: 'Para comenzar',
    description: 'Productos básicos para arrancar con poca inversión.',
    cta: 'contenido',
    recommended: false,
    active: true,
    updatedAt: 0,
    items: [
      { productId: 'typec', quantity: 5, suggestedResalePrice: 300 },
      { productId: 'car', quantity: 3, suggestedResalePrice: 550 },
      { productId: 'stand', quantity: 2, suggestedResalePrice: 450 }
    ]
  },
  {
    id: 'emprendedor',
    name: 'Emprendedor',
    price: 3500,
    tagline: 'Mayor variedad',
    description: 'Productos variados con mayor margen para tu negocio.',
    cta: 'contenido',
    recommended: true,
    active: true,
    updatedAt: 0,
    items: [
      { productId: 'braid', quantity: 5, suggestedResalePrice: 300 },
      { productId: 'air', quantity: 3, suggestedResalePrice: 500 },
      { productId: 'dual', quantity: 3, suggestedResalePrice: 600 },
      { productId: 'stand', quantity: 2, suggestedResalePrice: 400 }
    ]
  },
  {
    id: 'mayorista',
    name: 'Mayorista',
    price: 5000,
    tagline: 'Mayor volumen',
    description: 'Más unidades y precios por volumen para vender más.',
    cta: 'contenido',
    recommended: false,
    active: true,
    updatedAt: 0,
    items: [
      { productId: 'braid', quantity: 8, suggestedResalePrice: 250 },
      { productId: 'air', quantity: 4, suggestedResalePrice: 400 },
      { productId: 'dual', quantity: 5, suggestedResalePrice: 480 },
      { productId: 'stand', quantity: 4, suggestedResalePrice: 320 },
      { productId: 'buds', quantity: 2, suggestedResalePrice: 950 }
    ]
  },
  {
    id: 'personalizado',
    name: 'Personalizado',
    price: 5000,
    tagline: 'Tú eliges',
    description: 'Presupuesto personalizado según los productos que necesites.',
    cta: 'cotizar',
    recommended: false,
    active: true,
    updatedAt: 0,
    items: []
  }
];

const catalogIds = new Set(products.map(product => product.id));
const packageIds = new Set<string>();
for (const pkg of packages) {
  publicPackageSchema.parse(pkg);
  if (packageIds.has(pkg.id)) throw new Error('Paquete duplicado: ' + pkg.id);
  packageIds.add(pkg.id);
  for (const item of pkg.items) {
    if (!catalogIds.has(item.productId)) {
      throw new Error('Producto desconocido en el paquete ' + pkg.id + ': ' + item.productId);
    }
  }
}
