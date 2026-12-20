import { CatalogSection, Product } from '../types/types';

type PriceLike = Pick<Product, 'price' | 'offerPrice'> & Partial<Pick<Product, 'quoteOnly' | 'fiscalConcept'>>;

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Precio efectivo de venta: oferta si existe, si no el precio base. */
export const getEffectivePrice = (p: PriceLike): number | null => {
  const value = p.offerPrice ?? p.price;
  return value == null ? null : value;
};

/** A cotizar: el backend marca quote_only cuando price es null. */
export const isQuoteOnly = (p: PriceLike): boolean =>
  p.quoteOnly === true || p.price === null || p.price === undefined;

/** Comprable: no es a cotizar y el precio efectivo (y la oferta, si existe) es > 0. */
export const isPurchasable = (p: PriceLike): boolean => {
  if (isQuoteOnly(p)) return false;
  if (!isPositive(p.price)) return false;
  if (p.offerPrice != null && !isPositive(p.offerPrice)) return false;
  return isPositive(getEffectivePrice(p));
};

export type ProductDisplayState = 'purchasable' | 'quote' | 'unavailable';

export const getProductDisplayState = (p: PriceLike): ProductDisplayState => {
  if (isQuoteOnly(p)) return 'quote';
  return isPurchasable(p) ? 'purchasable' : 'unavailable';
};

/**
 * Sección del catálogo según fiscal_concept. Si el campo falta (backend de
 * producción anterior al contrato), se mantiene el comportamiento actual:
 * todo el catálogo se muestra como Servicios.
 */
export const getCatalogSection = (p: Partial<Pick<Product, 'fiscalConcept'>>): CatalogSection =>
  p.fiscalConcept === 'goods' ? 'tienda' : 'servicios';

export const isStoreProduct = (p: Partial<Pick<Product, 'fiscalConcept'>>): boolean =>
  getCatalogSection(p) === 'tienda';
