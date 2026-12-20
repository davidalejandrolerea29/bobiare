import axios from 'axios';
import { normalizeProduct, nullableNumber } from '../utils/api';
import {
  getCatalogSection,
  getEffectivePrice,
  getProductDisplayState,
  isPurchasable,
  isQuoteOnly,
} from '../utils/catalog';
import { MOCK_CATALOG_RAW, resolveMockQuoteOutcome } from '../utils/catalogMocks';
import { validateQuoteForm } from '../screens/QuoteRequestScreen';

describe('normalizeProduct', () => {
  test('preserva price null (nunca lo convierte en 0) y marca quote_only', () => {
    const product = normalizeProduct({ id: 1, name: 'Pieza', price: null, quote_only: true, fiscal_concept: 'goods' });
    expect(product.price).toBeNull();
    expect(product.quoteOnly).toBe(true);
    expect(product.fiscalConcept).toBe('goods');
  });

  test('convierte strings numéricos como "125.00"', () => {
    const product = normalizeProduct({ id: 2, name: 'Kit', price: '125.00', offer_price: '99.50', fiscal_concept: 'goods', quote_only: false });
    expect(product.price).toBe(125);
    expect(product.offerPrice).toBe(99.5);
    expect(product.quoteOnly).toBe(false);
  });

  test('es compatible con producción sin campos nuevos', () => {
    const product = normalizeProduct({ id: 3, name: 'Servicio', price: '25000.00' });
    expect(product.price).toBe(25000);
    expect(product.fiscalConcept).toBeNull();
    expect(product.quoteOnly).toBeUndefined();
    expect(getCatalogSection(product)).toBe('servicios');
    expect(getProductDisplayState(product)).toBe('purchasable');
  });

  test('nullableNumber', () => {
    expect(nullableNumber(null)).toBeNull();
    expect(nullableNumber(undefined)).toBeNull();
    expect(nullableNumber('')).toBeNull();
    expect(nullableNumber('abc')).toBeNull();
    expect(nullableNumber(0)).toBe(0);
    expect(nullableNumber('125.00')).toBe(125);
  });

  test('price null sin quote_only igual queda a cotizar', () => {
    const product = normalizeProduct({ id: 4, name: 'X', price: null });
    expect(isQuoteOnly(product)).toBe(true);
  });
});

describe('utils/catalog', () => {
  test('isQuoteOnly', () => {
    expect(isQuoteOnly({ price: null })).toBe(true);
    expect(isQuoteOnly({ price: undefined as unknown as null })).toBe(true);
    expect(isQuoteOnly({ price: 100, quoteOnly: true })).toBe(true);
    expect(isQuoteOnly({ price: 100 })).toBe(false);
    expect(isQuoteOnly({ price: 0 })).toBe(false);
  });

  test('isPurchasable y estados de visualización', () => {
    expect(isPurchasable({ price: 100 })).toBe(true);
    expect(isPurchasable({ price: 100, offerPrice: 80 })).toBe(true);
    expect(getProductDisplayState({ price: 100 })).toBe('purchasable');
    expect(getProductDisplayState({ price: null })).toBe('quote');
    expect(getProductDisplayState({ price: 0 })).toBe('unavailable');
    expect(getProductDisplayState({ price: -5 })).toBe('unavailable');
    expect(getProductDisplayState({ price: 100, offerPrice: 0 })).toBe('unavailable');
    expect(getEffectivePrice({ price: 100, offerPrice: 80 })).toBe(80);
  });

  test('getCatalogSection', () => {
    expect(getCatalogSection({ fiscalConcept: 'goods' })).toBe('tienda');
    expect(getCatalogSection({ fiscalConcept: 'service' })).toBe('servicios');
    expect(getCatalogSection({ fiscalConcept: null })).toBe('servicios');
    expect(getCatalogSection({})).toBe('servicios');
  });
});

describe('validateQuoteForm', () => {
  test('valida obligatorios, email y largos', () => {
    expect(validateQuoteForm({ name: '', email: '', locality: '', message: '' })).toEqual({
      name: 'Ingresá tu nombre.',
      email: 'Ingresá tu email.',
      message: 'Contanos qué necesitás cotizar.',
    });
    expect(validateQuoteForm({ name: 'Ana', email: 'mal', locality: '', message: 'Hola' }).email).toBe('Ingresá un email válido.');
    expect(validateQuoteForm({ name: 'a'.repeat(121), email: 'a@b.com', locality: 'x'.repeat(121), message: 'Hola' })).toMatchObject({
      name: expect.any(String),
      locality: expect.any(String),
    });
    expect(validateQuoteForm({ name: 'Ana', email: 'ana@example.org', locality: 'Formosa', message: 'Quiero cotizar' })).toEqual({});
  });
});

describe('mocks', () => {
  test('incluye los 4 casos', () => {
    const products = MOCK_CATALOG_RAW.map(normalizeProduct);
    expect(products).toHaveLength(4);
    const summary = products.map(p => [getCatalogSection(p), getProductDisplayState(p)]);
    expect(summary).toEqual([
      ['tienda', 'purchasable'],
      ['tienda', 'quote'],
      ['servicios', 'purchasable'],
      ['servicios', 'quote'],
    ]);
  });

  test('resuelve estados por palabra clave', () => {
    expect(resolveMockQuoteOutcome('Hola')).toBe(201);
    expect(resolveMockQuoteOutcome('caso 409')).toBe(409);
    expect(resolveMockQuoteOutcome('conflicto')).toBe(409);
    expect(resolveMockQuoteOutcome('inválido')).toBe(422);
    expect(resolveMockQuoteOutcome('limite')).toBe(429);
    expect(resolveMockQuoteOutcome('404')).toBe(404);
    expect(resolveMockQuoteOutcome('sin red')).toBe('red');
  });
});

const httpError = (status: number, data: unknown) =>
  Object.assign(new Error('Request failed'), { isAxiosError: true, response: { status, data } });

describe('requestProductQuote contra el backend', () => {
  let post: jest.SpyInstance;
  let requestProductQuote: typeof import('../utils/api').requestProductQuote;

  beforeAll(() => {
    post = jest.spyOn(axios, 'post');
    requestProductQuote = require('../utils/api').requestProductQuote;
  });
  afterAll(() => post.mockRestore());
  beforeEach(() => post.mockReset());

  const payload = { name: ' Ana ', email: 'Ana@Example.org', message: ' Quiero cotizar ', locality: '' };

  test('201 devuelve el id y envía el payload limpio sin locality vacía', async () => {
    post.mockResolvedValue({ status: 201, data: { id: 42 } });
    await expect(requestProductQuote(7, payload)).resolves.toEqual({ ok: true, status: 201, id: 42 });
    expect(post).toHaveBeenCalledWith('https://bobiare.n7softwares.com/api/v1/products/7/quotes', { name: 'Ana', email: 'ana@example.org', message: 'Quiero cotizar' }, expect.objectContaining({ headers: expect.not.objectContaining({ Authorization: expect.anything() }) }));
  });

  test('409', async () => {
    post.mockRejectedValue(httpError(409, { message: 'Este artículo ya no requiere cotización.' }));
    await expect(requestProductQuote(7, payload)).resolves.toMatchObject({
      ok: false, status: 409, kind: 'conflict', message: 'Este artículo ya no requiere cotización.',
    });
  });

  test('422 con errores por campo', async () => {
    post.mockRejectedValue(httpError(422, { message: 'invalid', errors: { email: ['El email no es válido.'], name: ['Obligatorio'] } }));
    await expect(requestProductQuote(7, payload)).resolves.toMatchObject({
      ok: false, status: 422, kind: 'validation',
      fieldErrors: { email: 'El email no es válido.', name: 'Obligatorio' },
    });
  });

  test('429', async () => {
    post.mockRejectedValue(httpError(429, { message: 'Too Many Attempts.' }));
    await expect(requestProductQuote(7, payload)).resolves.toMatchObject({ ok: false, status: 429, kind: 'rate_limited' });
  });

  test('404 y error de red', async () => {
    post.mockRejectedValue(httpError(404, {}));
    await expect(requestProductQuote(7, payload)).resolves.toMatchObject({ ok: false, status: 404, kind: 'not_found' });
    post.mockRejectedValue(new Error('Network Error'));
    await expect(requestProductQuote(7, payload)).resolves.toMatchObject({ ok: false, status: null, kind: 'network' });
  });
});

describe('requestProductQuote con mocks', () => {
  const OLD = process.env.EXPO_PUBLIC_USE_CATALOG_MOCKS;
  let api: typeof import('../utils/api');
  let mocks: typeof import('../utils/catalogMocks');

  beforeAll(() => {
    process.env.EXPO_PUBLIC_USE_CATALOG_MOCKS = '1';
    jest.resetModules();
    api = require('../utils/api');
    mocks = require('../utils/catalogMocks');
  });
  afterAll(() => {
    if (OLD === undefined) delete process.env.EXPO_PUBLIC_USE_CATALOG_MOCKS;
    else process.env.EXPO_PUBLIC_USE_CATALOG_MOCKS = OLD;
    jest.resetModules();
  });
  beforeEach(() => mocks.resetCatalogMocks());

  const base = { name: 'Ana', email: 'ana@example.org', message: 'Quiero cotizar' };

  test('el catálogo mock devuelve los 4 productos normalizados', async () => {
    const products = await api.getProducts();
    expect(products.map(p => p.id)).toEqual([9001, 9002, 9003, 9004]);
    expect(products[1].price).toBeNull();
    expect(products[0].price).toBe(12500);
  });

  test('201, 422, 429, 404 y red', async () => {
    await expect(api.requestProductQuote(9002, base)).resolves.toMatchObject({ ok: true, status: 201 });
    await expect(api.requestProductQuote(9002, { ...base, message: '422' })).resolves.toMatchObject({ ok: false, kind: 'validation', fieldErrors: { email: expect.any(String) } });
    await expect(api.requestProductQuote(9002, { ...base, message: '429' })).resolves.toMatchObject({ ok: false, kind: 'rate_limited' });
    await expect(api.requestProductQuote(9002, { ...base, message: '404' })).resolves.toMatchObject({ ok: false, kind: 'not_found' });
    await expect(api.requestProductQuote(9002, { ...base, message: 'red' })).resolves.toMatchObject({ ok: false, kind: 'network' });
  });

  test('409 y luego el detalle mock muestra el artículo con precio', async () => {
    await expect(api.requestProductQuote(9004, { ...base, message: 'conflicto' })).resolves.toMatchObject({ ok: false, status: 409, kind: 'conflict' });
    const detail = await api.getProduct(9004);
    expect(detail.price).toBe(45000);
    expect(getProductDisplayState(detail)).toBe('purchasable');
  });

  test('un producto con precio no admite cotización (409 como el backend)', async () => {
    await expect(api.requestProductQuote(9001, base)).resolves.toMatchObject({ ok: false, status: 409 });
  });
});
