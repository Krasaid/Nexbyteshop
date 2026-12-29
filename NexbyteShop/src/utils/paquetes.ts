import { MAX_RESALE_PRICE, type PublicPackage } from '../data/paquetes.ts';
import type { CartLine, Product } from '../types/shop.ts';
import { MAX_QUOTE_LENGTH, money } from './shop.ts';

export interface ProjectionLine {
  product: Product;
  quantity: number;
  unitResale: number;
  subtotal: number;
}

export interface Projection {
  lines: ProjectionLine[];
  investment: number;
  revenue: number;
  grossProfit: number;
  roiPercent: number;
  expenses: number;
  netProfit: number;
  units: number;
}

export function validateCents(value: number, max = MAX_RESALE_PRICE): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error('Monto inválido');
  }
  return value;
}

export function computeProjection(
  entries: ReadonlyArray<{ product: Product; quantity: number; unitResale: number }>,
  investment: number,
  expenses = 0
): Projection {
  const safeInvestment = validateCents(investment);
  const safeExpenses = validateCents(expenses);
  const lines: ProjectionLine[] = entries.map(({ product, quantity, unitResale }) => {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new Error('Cantidad inválida');
    }
    const unit = validateCents(unitResale);
    return { product, quantity, unitResale: unit, subtotal: unit * quantity };
  });
  const revenue = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const grossProfit = revenue - safeInvestment;
  return {
    lines,
    investment: safeInvestment,
    revenue,
    grossProfit,
    roiPercent: safeInvestment > 0 ? Math.round(grossProfit * 100 / safeInvestment) : 0,
    expenses: safeExpenses,
    netProfit: grossProfit - safeExpenses,
    units: lines.reduce((sum, line) => sum + line.quantity, 0)
  };
}

export function projectPackage(
  pkg: PublicPackage,
  byId: ReadonlyMap<string, Product>,
  overrides: Readonly<Record<string, number>> = {},
  expenses = 0
): Projection {
  const entries = pkg.items.map(item => {
    const product = byId.get(item.productId);
    if (!product) throw new Error('Producto no disponible: ' + item.productId);
    return {
      product,
      quantity: item.quantity,
      unitResale: overrides[item.productId] ?? item.suggestedResalePrice
    };
  });
  return computeProjection(entries, pkg.price, expenses);
}

function renderQuote(header: string, lines: ProjectionLine[], footer: string[]) {
  const render = (compact: boolean) => [
    header, '',
    ...lines.map(({ product, quantity, unitResale, subtotal }) => compact
      ? `• ${quantity} × #${product.id} a ${money(unitResale)} = ${money(subtotal)}`
      : `• ${quantity} × ${product.name} (${money(unitResale)} c/u) = ${money(subtotal)}`),
    '', ...footer
  ].join('\n');
  const full = render(false);
  if (full.length <= MAX_QUOTE_LENGTH) return full;
  const compact = render(true);
  if (compact.length <= MAX_QUOTE_LENGTH) return compact;
  const suffix = '\n… detalle recortado';
  return compact.slice(0, MAX_QUOTE_LENGTH - suffix.length) + suffix;
}

export function packageQuoteMessage(pkg: PublicPackage, projection: Projection) {
  return renderQuote(
    `¡Hola, NexbyteShop! Quisiera cotizar el Paquete ${pkg.name} (${money(projection.investment)}).`,
    projection.lines,
    [
      `Reventa sugerida estimada: ${money(projection.revenue)} (${projection.units} unidades).`,
      '¿Me confirman contenido, precio por paquete, disponibilidad y entrega? Los valores son ilustrativos y no garantizan ganancias.'
    ]
  );
}

export function customQuoteMessage(lines: readonly CartLine[]) {
  return [
    '¡Hola, NexbyteShop! Quisiera cotizar un paquete emprendedor con estos productos:',
    '',
    ...lines.map(({ product, quantity }) => `• ${quantity} × ${product.name}`),
    '',
    '¿Me confirman el precio del paquete, la disponibilidad y las opciones de entrega?'
  ].join('\n');
}
