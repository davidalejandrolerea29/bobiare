import { Product } from '../types/types';

/**
 * Capa de mocks para desarrollar Tienda / Servicios / Cotizar mientras el
 * backend work/bobiare-catalog-quotes no está publicado en testing.
 * La cotización exige sesión también con mocks (igual que work/bobiare-quote-account).
 *
 * Activación: EXPO_PUBLIC_USE_CATALOG_MOCKS=1 (desactivada por defecto).
 *
 * Estados simulados de POST /products/{id}/quotes (según palabras en `message`):
 *   - contiene "409" o "conflicto"  -> 409 (el artículo ya no requiere cotización)
 *   - contiene "422" o "invalido"   -> 422 con errores por campo
 *   - contiene "429" o "limite"     -> 429 (límite de 5 consultas por minuto)
 *   - contiene "404"               -> 404 (artículo inexistente)
 *   - contiene "red"               -> error de red
 *   - cualquier otro mensaje       -> 201 { id }
 * También se puede forzar un estado global con EXPO_PUBLIC_CATALOG_MOCK_QUOTE_RESULT
 * = 201 | 409 | 422 | 429 | 404 | red (las palabras clave tienen prioridad).
 */
export const CATALOG_MOCKS_ENABLED = process.env.EXPO_PUBLIC_USE_CATALOG_MOCKS === '1';

export type MockQuoteOutcome = 201 | 409 | 422 | 429 | 404 | 'red';

const delay = (ms = 350) => new Promise(resolve => setTimeout(resolve, ms));

const deliveryTimes = [
  { id: 1, description: 'Estándar (15 días hábiles)', business_days: 15, extra_cost: 0 },
  { id: 2, description: 'Rápido (7 días hábiles)', business_days: 7, extra_cost: 3000 },
];

/** Respuestas crudas, con el mismo formato que devuelve el backend. */
export const MOCK_CATALOG_RAW = [
  {
    id: 9001,
    name: 'Kit de tornillos inoxidables',
    description: 'Kit de tornillería inoxidable para carrocería y accesorios.',
    price: '12500.00' as string | null,
    offer_price: null as string | null,
    fiscal_concept: 'goods',
    quote_only: false,
    categories: ['Accesorios'],
    images: [] as string[],
    delivery_times: deliveryTimes,
    attribute_types: [] as unknown[],
  },
  {
    id: 9002,
    name: 'Tanque a medida para moto clásica',
    description: 'Fabricación de tanque a medida. Contanos qué necesitás y te cotizamos.',
    price: null as string | null,
    offer_price: null as string | null,
    fiscal_concept: 'goods',
    quote_only: true,
    categories: ['Tanques'],
    images: [] as string[],
    delivery_times: deliveryTimes,
    attribute_types: [] as unknown[],
  },
  {
    id: 9003,
    name: 'Restauración de tanque',
    description: 'Limpieza, sellado y pintura del tanque de combustible.',
    price: '85000.00' as string | null,
    offer_price: '79000.00' as string | null,
    fiscal_concept: 'service',
    quote_only: false,
    categories: ['Restauración'],
    images: [] as string[],
    delivery_times: deliveryTimes,
    attribute_types: [] as unknown[],
  },
  {
    id: 9004,
    name: 'Restauración de pieza especial',
    description: 'Trabajo sobre piezas especiales que se evalúan caso por caso.',
    price: null as string | null,
    offer_price: null as string | null,
    fiscal_concept: 'service',
    quote_only: true,
    categories: ['Restauración'],
    images: [] as string[],
    delivery_times: deliveryTimes,
    attribute_types: [] as unknown[],
  },
];

export function mockHttpError(status: number, data: unknown) {
  const error = new Error('Request failed with status code ' + status) as Error & {
    isAxiosError: boolean;
    response: { status: number; data: unknown };
  };
  error.isAxiosError = true;
  error.response = { status, data };
  return error;
}

const mockQuotedAsPriced = new Set<number>();

/** Luego de un 409 simulado, el artículo pasa a tener precio. */
function applyMockPricedState<T extends { id: number }>(raw: T): T {
  if (!mockQuotedAsPriced.has(raw.id)) return raw;
  return { ...raw, price: '45000.00', quote_only: false };
}

export async function mockCatalogList() {
  await delay();
  return MOCK_CATALOG_RAW.map(item => applyMockPricedState({ ...item }));
}

export async function mockProductDetail(id: number) {
  await delay();
  const product = MOCK_CATALOG_RAW.find(item => item.id === id);
  if (!product) {
    throw mockHttpError(404, { message: 'Artículo no encontrado.' });
  }
  return {
    product: applyMockPricedState({ ...product }),
    categories: [],
    delivery_times: deliveryTimes.map(item => ({ ...item, selected: true })),
    attribute_types: [],
  };
}

export async function mockCatalogData() {
  await delay(50);
  return {
    categories: [],
    delivery_times: deliveryTimes.map(item => ({ ...item })),
  };
}

const normalizeText = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function resolveMockQuoteOutcome(message: string): MockQuoteOutcome {
  const text = normalizeText(message || '');
  if (text.includes('409') || text.includes('conflicto')) return 409;
  if (text.includes('422') || text.includes('invalido')) return 422;
  if (text.includes('429') || text.includes('limite')) return 429;
  if (text.includes('404')) return 404;
  if (/\bred\b/.test(text)) return 'red';
  const forced = process.env.EXPO_PUBLIC_CATALOG_MOCK_QUOTE_RESULT;
  if (forced === '409') return 409;
  if (forced === '422') return 422;
  if (forced === '429') return 429;
  if (forced === '404') return 404;
  if (forced === 'red') return 'red';
  return 201;
}

let mockQuoteSequence = 1000;

export async function mockRequestQuote(productId: number, payload: { message: string }) {
  await delay();
  const outcome = resolveMockQuoteOutcome(payload.message);
  if (outcome === 'red') throw new Error('Network Error');
  if (outcome === 404) throw mockHttpError(404, { message: 'Artículo no encontrado.' });
  if (outcome === 422) {
    throw mockHttpError(422, {
      message: 'The given data was invalid.',
      errors: {
        message: ['Contanos qué necesitás cotizar.'],
      },
    });
  }
  if (outcome === 429) throw mockHttpError(429, { message: 'Too Many Attempts.' });

  const product = MOCK_CATALOG_RAW.find(item => item.id === productId);
  const quoteOnly = product ? product.price === null && !mockQuotedAsPriced.has(productId) : false;
  if (outcome === 409 || !quoteOnly) {
    if (product && product.price === null) mockQuotedAsPriced.add(productId);
    throw mockHttpError(409, { message: 'Este artículo ya no requiere cotización.' });
  }
  mockQuoteSequence += 1;
  return { id: mockQuoteSequence };
}

/** Solo para tests. */
export function resetCatalogMocks() {
  mockQuotedAsPriced.clear();
  mockQuoteSequence = 1000;
}

export type { Product };
