import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { ApiRole, ApiUser, Cart, CartItem, DeliveryTime, Order, PhotoAnalysis, Product, ProductAttributeType, SelectedAttribute } from '../types/types';
import { setAuthState } from './authState';
import {
  CATALOG_MOCKS_ENABLED,
  mockCatalogData,
  mockCatalogList,
  mockProductDetail,
  mockRequestQuote,
} from './catalogMocks';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') ||
  'https://bobiare.n7softwares.com/api/v1';

export const AI_ANALYSIS_PATH =
  process.env.EXPO_PUBLIC_AI_ANALYSIS_PATH || '/ai/analyze-piece';

export const GOOGLE_AUTH_PATH =
  process.env.EXPO_PUBLIC_GOOGLE_AUTH_PATH?.trim() || '/auth/google';

export const STORAGE_KEYS = {
  accessToken: 'bobiare.access_token',
  guestToken: 'bobiare.guest_token',
  user: 'bobiare.user',
  tokenExpiresAt: 'bobiare.token_expires_at',
  catalog: 'bobiare.catalog.v1',
} as const;

const CATALOG_DETAIL_TTL = 15 * 60 * 1000;
let catalogCacheSavedAt = 0;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
});

const authApi = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
});

let refreshPromise: Promise<string | null> | null = null;
let loggingOut = false;

const persistSession = async (data: any, fallbackUser?: ApiUser) => {
  if (!data.access_token) return;
  const entries: [string, string][] = [
    [STORAGE_KEYS.accessToken, data.access_token],
    [STORAGE_KEYS.tokenExpiresAt, String(Date.now() + number(data.expires_in || 3600) * 1000)],
  ];
  const user = data.user || fallbackUser;
  if (user) entries.push([STORAGE_KEYS.user, JSON.stringify(user)]);
  await AsyncStorage.multiSet(entries);
  // La baja puede renovar el JWT para autenticarse, sin reactivar la sesión/UI.
  if (!loggingOut) {
    setAuthState(true);
  }
};

const refreshAccessToken = async () => {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const token = await AsyncStorage.getItem(STORAGE_KEYS.accessToken);
    if (!token) return null;
    try {
      const { data } = await authApi.post('/auth/refresh', undefined, {
        headers: { Authorization: `Bearer ${token}` },
      });
      await persistSession(data);
      return data.access_token as string;
    } catch {
      await AsyncStorage.multiRemove([STORAGE_KEYS.accessToken, STORAGE_KEYS.tokenExpiresAt, STORAGE_KEYS.user]);
      setAuthState(false);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
};

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  let [accessToken, guestToken, expiresAt] = await Promise.all([
    AsyncStorage.getItem(STORAGE_KEYS.accessToken),
    AsyncStorage.getItem(STORAGE_KEYS.guestToken),
    AsyncStorage.getItem(STORAGE_KEYS.tokenExpiresAt),
  ]);

  const isRefreshRequest = config.url === '/auth/refresh';
  if (accessToken && !isRefreshRequest && expiresAt && number(expiresAt) - Date.now() < 60_000) {
    accessToken = await refreshAccessToken();
  }

  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  if (guestToken) config.headers['X-Guest-Token'] = guestToken;
  return config;
});

api.interceptors.response.use(
  response => response,
  async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { _guestRetry?: boolean }) | undefined;
    if (error.response?.status !== 401 || !config) {
      return Promise.reject(error);
    }

    await AsyncStorage.multiRemove([STORAGE_KEYS.accessToken, STORAGE_KEYS.tokenExpiresAt, STORAGE_KEYS.user]);
    setAuthState(false);

    const url = config.url || '';
    const canContinueAsGuest = url.startsWith('/products') || url.startsWith('/cart');
    if (canContinueAsGuest && !config._guestRetry) {
      config._guestRetry = true;
      delete config.headers.Authorization;
      return api.request(config);
    }

    return Promise.reject(error);
  },
);

const number = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Precio que puede faltar: null/undefined/'' quedan en null (nunca 0).
 * Acepta números y strings numéricos como "125.00". Si el valor no es
 * numérico devuelve null.
 */
export const nullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};

const arrayPayload = (payload: any, keys: string[]) => {
  let value = payload;
  for (const key of keys) {
    if (Array.isArray(value)) return value;
    if (value && value[key] !== undefined) value = value[key];
  }
  return Array.isArray(value) ? value : [];
};

export const normalizeDeliveryTime = (raw: any): DeliveryTime => ({
  id: number(raw.id),
  description: raw.description || raw.name || 'Modalidad',
  business_days: number(raw.business_days) || number(String(raw.description || raw.name || '').match(/(\d+)\s*d[ií]as/i)?.[1]),
  extra_cost: number(raw.extra_cost),
});

export const normalizeProduct = (raw: any): Product => {
  let rawImages = raw.images || raw.product_images || [];
  if (typeof rawImages === 'string') {
    try {
      const parsed = JSON.parse(rawImages);
      rawImages = Array.isArray(parsed) ? parsed : [rawImages];
    } catch {
      rawImages = [rawImages];
    }
  }
  const images = (Array.isArray(rawImages) ? rawImages : [])
    .map((image: any) => (typeof image === 'string' ? image : image.url || image.path))
    .filter(Boolean);
  if (!images.length && (raw.image || raw.image_url)) images.push(raw.image || raw.image_url);

  const deliveryTimes = (raw.delivery_times || raw.deliveryTimes || [])
    .map(normalizeDeliveryTime);
  const firstTime = deliveryTimes[0];
  const attributeTypes: ProductAttributeType[] = (raw.attribute_types || raw.attributeTypes || [])
    .map((type: any) => ({
      id: number(type.id),
      name: type.name || type.description || 'Opción',
      key: type.key || 'generic',
      attributes: (type.attributes || []).map((attribute: any) => ({
        ...attribute,
        id: number(attribute.id),
        description: attribute.description || attribute.name || 'Opción',
      })),
    }))
    .filter((type: ProductAttributeType) => type.attributes.length > 0);

  return {
    id: number(raw.id),
    name: raw.name || '',
    description: raw.description || '',
    price: nullableNumber(raw.price),
    offerPrice: nullableNumber(raw.offer_price),
    fiscalConcept: raw.fiscal_concept === 'goods' || raw.fiscal_concept === 'service'
      ? raw.fiscal_concept
      : raw.fiscalConcept === 'goods' || raw.fiscalConcept === 'service'
        ? raw.fiscalConcept
        : null,
    quoteOnly: raw.quote_only === true || raw.quote_only === 1 || raw.quote_only === '1' || raw.quote_only === 'true'
      ? true
      : raw.quote_only === false || raw.quote_only === 0 || raw.quote_only === '0' || raw.quote_only === 'false'
        ? false
        : raw.quoteOnly === true
          ? true
          : raw.price === null
            ? true
            : undefined,
    image: images[0] || '',
    images,
    category: raw.category?.name || (typeof raw.categories?.[0] === 'string' ? raw.categories[0] : raw.categories?.[0]?.name || raw.categories?.[0]?.description) || raw.category_name,
    categories: raw.categories,
    deliveryTimes,
    attributeTypes,
    timeEstimate: firstTime?.business_days
      ? `${firstTime.business_days} días hábiles`
      : 'A confirmar',
  };
};

export const mergeProductSummaryWithCache = (summary: any, cached?: Product): Product => {
  const current = normalizeProduct(summary);
  if (!cached) return current;
  return {
    ...cached,
    ...current,
    image: current.image || cached.image,
    images: current.images.length ? current.images : cached.images,
    category: current.category || cached.category,
    categories: current.categories?.length ? current.categories : cached.categories,
    deliveryTimes: current.deliveryTimes.length ? current.deliveryTimes : cached.deliveryTimes,
    attributeTypes: current.attributeTypes.length ? current.attributeTypes : (cached.attributeTypes || []),
    timeEstimate: current.deliveryTimes.length ? current.timeEstimate : cached.timeEstimate,
  };
};

const readCatalogCache = async () => {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEYS.catalog);
    if (!stored) return [] as Product[];
    const parsed = JSON.parse(stored);
    catalogCacheSavedAt = number(parsed.savedAt);
    return Array.isArray(parsed.products) ? parsed.products as Product[] : [];
  } catch {
    return [] as Product[];
  }
};

const normalizeCartItem = (raw: any): CartItem => ({
  ...raw,
  id: number(raw.id),
  product_id: raw.product_id == null ? undefined : number(raw.product_id),
  product_name_snapshot: raw.product_name_snapshot || raw.product?.name || 'Servicio',
  unit_price_snapshot: number(raw.unit_price_snapshot),
  delivery_time_id: raw.delivery_time_id == null ? undefined : number(raw.delivery_time_id),
  delivery_time_snapshot: raw.delivery_time_snapshot
    ? { ...raw.delivery_time_snapshot, extra_cost: number(raw.delivery_time_snapshot.extra_cost) }
    : undefined,
  quantity: number(raw.quantity) || 1,
  subtotal: number(raw.subtotal),
  selected_attributes: Array.isArray(raw.selected_attributes) ? raw.selected_attributes : [],
  product: raw.product ? normalizeProduct(raw.product) : undefined,
});

const normalizeCart = (raw: any): Cart => ({
  ...raw,
  status: raw.status || 'cart',
  currency: raw.currency || 'ARS',
  items_subtotal: number(raw.items_subtotal),
  total: number(raw.total),
  items: (raw.items || []).map(normalizeCartItem),
});

const extractMessages = (value: unknown, depth = 0): string[] => {
  if (depth > 4 || value == null) return [];
  if (typeof value === 'string') {
    if (value.trim().startsWith('<!DOCTYPE') || value.trim().startsWith('<html')) return [];
    return value.trim() ? [value.trim()] : [];
  }
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)];
  if (Array.isArray(value)) return value.flatMap(item => extractMessages(item, depth + 1));
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !['status', 'statusCode', 'code', 'trace'].includes(key))
      .flatMap(([, item]) => extractMessages(item, depth + 1));
  }
  return [];
};

export const getErrorMessage = (error: unknown, fallback = 'Ocurrió un error') => {
  const data = (error as AxiosError<any>)?.response?.data;
  const preferred = data?.errors ?? data?.error ?? data?.message ?? data;
  const messages = [...new Set(extractMessages(preferred))];
  if (messages.length) return messages.slice(0, 3).join('\n');
  if ((error as Error)?.message === 'Network Error') {
    return 'No se pudo conectar con el servidor. Revisá tu conexión.';
  }
  if ((error as Error)?.message) return (error as Error).message;
  return fallback;
};

export const getStatusCode = (error: unknown) =>
  (error as AxiosError)?.response?.status;

export async function getCatalogData() {
  const { data } = CATALOG_MOCKS_ENABLED
    ? { data: await mockCatalogData() }
    : await api.get('/products/get-data-products');
  return {
    categories: arrayPayload(data, ['categories', 'data']).map((raw: any) => ({
      id: number(raw.id),
      name: raw.name || raw.description,
    })),
    deliveryTimes: arrayPayload(data?.delivery_times, ['data']).map(normalizeDeliveryTime),
  };
}

export async function getProducts() {
  const [{ data }, cachedProducts] = await Promise.all([
    CATALOG_MOCKS_ENABLED ? mockCatalogList().then(data => ({ data })) : api.get('/products/all-products'),
    CATALOG_MOCKS_ENABLED ? Promise.resolve([] as Product[]) : readCatalogCache(),
  ]);
  const summaries = arrayPayload(data, ['products', 'data']);
  const cachedById = new Map(cachedProducts.map(product => [product.id, product]));
  return summaries.map((summary: any) =>
    mergeProductSummaryWithCache(summary, cachedById.get(number(summary.id))));
}

export async function hydrateProducts(
  products: Product[],
  onProduct?: (product: Product) => void,
  force = false,
) {
  if (!force && catalogCacheSavedAt && Date.now() - catalogCacheSavedAt < CATALOG_DETAIL_TTL) {
    return products;
  }

  const hydrated = [...products];
  let nextIndex = 0;
  let successes = 0;
  const worker = async () => {
    while (nextIndex < products.length) {
      const index = nextIndex++;
      try {
        const detail = await getProduct(products[index].id);
        hydrated[index] = detail;
        successes += 1;
        onProduct?.(detail);
      } catch {
        // El resumen ya está visible; un detalle fallido no bloquea el catálogo.
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, products.length) }, worker));
  if (successes && !CATALOG_MOCKS_ENABLED) {
    catalogCacheSavedAt = Date.now();
    await AsyncStorage.setItem(STORAGE_KEYS.catalog, JSON.stringify({
      savedAt: catalogCacheSavedAt,
      products: hydrated,
    }));
  }
  return hydrated;
}

export async function getProduct(id: number) {
  const { data } = CATALOG_MOCKS_ENABLED
    ? { data: await mockProductDetail(id) }
    : await api.get(`/products/product/${id}`);
  const rawProduct = data.product || data.data || data;
  const selectedCategories = Array.isArray(data.categories)
    ? data.categories.filter((item: any) => item.selected !== false).map((item: any) => ({ id: item.id, name: item.name || item.description }))
    : rawProduct.categories;
  const selectedDeliveryTimes = Array.isArray(data.delivery_times)
    ? data.delivery_times.filter((item: any) => item.selected !== false)
    : rawProduct.delivery_times;
  return normalizeProduct({
    ...rawProduct,
    categories: selectedCategories,
    delivery_times: selectedDeliveryTimes,
    attribute_types: Array.isArray(data.attribute_types)
      ? data.attribute_types.map((type: any) => ({
        ...type,
        attributes: (type.attributes || []).filter((item: any) => item.selected !== false),
      }))
      : rawProduct.attribute_types,
  });
}

export async function analyzePiecePhoto(asset: {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
}): Promise<PhotoAnalysis> {
  const form = new FormData();
  form.append('image', {
    uri: asset.uri,
    name: asset.fileName || `pieza-${Date.now()}.jpg`,
    type: asset.mimeType || 'image/jpeg',
  } as any);

  const { data } = await api.post(AI_ANALYSIS_PATH, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });
  const raw = data.analysis || data.data || data;
  const rawConfidence = number(raw.confidence ?? raw.confidence_percentage);
  const suggestedRaw = raw.suggested_product || raw.product;
  const damages = raw.detected_damage || raw.detected_damages || raw.damage || [];

  return {
    pieceName: raw.piece_name || raw.piece || raw.label || 'Pieza identificada',
    confidence: Math.round(rawConfidence <= 1 ? rawConfidence * 100 : rawConfidence),
    description: raw.description || raw.summary || 'La imagen fue analizada correctamente.',
    detectedDamage: (Array.isArray(damages) ? damages : [damages]).filter(Boolean).map(String),
    suggestedService: raw.suggested_service || raw.service || suggestedRaw?.name || 'Evaluación especializada',
    suggestedProductId: number(raw.suggested_product_id || suggestedRaw?.id) || undefined,
    suggestedProduct: suggestedRaw?.id ? normalizeProduct(suggestedRaw) : undefined,
    disclaimer: raw.disclaimer,
  };
}

// La cotización exige sesión (backend work/bobiare-quote-account):
// POST /products/{product}/quotes con Authorization Bearer; el nombre y el
// correo salen de la cuenta. Se usa axios.post directo para que un 401 no
// dispare el reintento como invitado del interceptor (la URL empieza con /products).
export type QuoteRequestPayload = {
  message: string;
  locality?: string;
};

export type QuoteFieldErrors = Partial<Record<'message' | 'locality', string>>;

export type QuoteRequestResult =
  | { ok: true; status: 201; id: number }
  | {
    ok: false;
    status: number | null;
    kind: 'unauthenticated' | 'conflict' | 'validation' | 'rate_limited' | 'not_found' | 'network' | 'unknown';
    message: string;
    fieldErrors: QuoteFieldErrors;
  };

const firstMessage = (value: unknown): string | undefined => {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : undefined;
  return typeof value === 'string' ? value : undefined;
};

const SESSION_REQUIRED = 'Para pedir una cotización tenés que iniciar sesión.';
const SESSION_EXPIRED = 'Tu sesión venció. Iniciá sesión nuevamente para enviar la cotización.';

/** Token de la cuenta para cotizar, renovado si está por vencer. Null si no hay sesión. */
async function getQuoteAccessToken(): Promise<string | null> {
  if (loggingOut) return null;
  const token = await AsyncStorage.getItem(STORAGE_KEYS.accessToken);
  if (!token) return null;
  const expiresAt = Number(await AsyncStorage.getItem(STORAGE_KEYS.tokenExpiresAt));
  if (expiresAt && expiresAt - Date.now() < 60_000) {
    return refreshAccessToken();
  }
  return token;
}

/**
 * POST /products/{product}/quotes (requiere sesión).
 * 201 { id } | 401 sin sesión o sesión vencida | 409 ya no requiere cotización
 * | 422 validación | 429 límite | 404 inexistente.
 */
export async function requestProductQuote(
  productId: number,
  payload: QuoteRequestPayload,
): Promise<QuoteRequestResult> {
  const token = await getQuoteAccessToken();
  if (!token) {
    return { ok: false, status: 401, kind: 'unauthenticated', fieldErrors: {}, message: SESSION_REQUIRED };
  }

  const body: Record<string, string> = { message: payload.message.trim() };
  if (payload.locality?.trim()) body.locality = payload.locality.trim();

  try {
    const { data, status } = CATALOG_MOCKS_ENABLED
      ? { data: await mockRequestQuote(productId, body as { message: string }), status: 201 }
      : await axios.post(`${API_BASE_URL}/products/${productId}/quotes`, body, {
        timeout: 20000,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
    return { ok: true, status: 201, id: number(data?.id) || number(status && data?.data?.id) };
  } catch (error) {
    const response = (error as AxiosError<any>)?.response;
    const status = response?.status ?? null;
    const data = response?.data;
    const backendMessage = typeof data?.message === 'string' ? data.message : undefined;

    if (status === 401) {
      await AsyncStorage.multiRemove([STORAGE_KEYS.accessToken, STORAGE_KEYS.tokenExpiresAt, STORAGE_KEYS.user]);
      setAuthState(false);
      return { ok: false, status, kind: 'unauthenticated', fieldErrors: {}, message: SESSION_EXPIRED };
    }
    if (status === 422) {
      const errors = data?.errors && typeof data.errors === 'object' ? data.errors : {};
      const fieldErrors: QuoteFieldErrors = {};
      (['message', 'locality'] as const).forEach(field => {
        const message = firstMessage(errors[field]);
        if (message) fieldErrors[field] = message;
      });
      return {
        ok: false, status, kind: 'validation', fieldErrors,
        message: 'Revisá los datos marcados e intentá de nuevo.',
      };
    }
    if (status === 409) {
      return {
        ok: false, status, kind: 'conflict', fieldErrors: {},
        message: backendMessage || 'Este artículo ya no requiere cotización.',
      };
    }
    if (status === 429) {
      return {
        ok: false, status, kind: 'rate_limited', fieldErrors: {},
        message: 'Enviaste varias consultas seguidas. Podés mandar hasta 5 por minuto; esperá un momento e intentá de nuevo.',
      };
    }
    if (status === 404) {
      return {
        ok: false, status, kind: 'not_found', fieldErrors: {},
        message: 'Este artículo ya no está disponible en el catálogo.',
      };
    }
    if (status === null) {
      return {
        ok: false, status, kind: 'network', fieldErrors: {},
        message: 'No pudimos enviar tu consulta. Revisá tu conexión e intentá de nuevo.',
      };
    }
    return {
      ok: false, status, kind: 'unknown', fieldErrors: {},
      message: getErrorMessage(error, 'No pudimos enviar tu consulta. Intentá de nuevo.'),
    };
  }
}

export async function getCart() {
  const { data } = await api.get('/cart');
  if (data.guest_token) {
    await AsyncStorage.setItem(STORAGE_KEYS.guestToken, data.guest_token);
  }
  return normalizeCart(data);
}

export async function addCartItem(payload: {
  product_id: number;
  delivery_time_id: number;
  piece_description?: string;
  quantity: number;
  selected_attributes?: SelectedAttribute[];
}) {
  const { data } = await api.post('/cart/items', payload);
  const item = normalizeCartItem(data.item || data);
  const guestToken = data.guest_token || data.item?.guest_token;
  if (guestToken) await AsyncStorage.setItem(STORAGE_KEYS.guestToken, guestToken);
  return item;
}

export async function updateCartItem(id: number, quantity: number) {
  const { data } = await api.put(`/cart/items/${id}`, { quantity });
  return normalizeCartItem(data.item || data);
}

export async function removeCartItem(id: number) {
  await api.delete(`/cart/items/${id}`);
}

export async function checkout(payload: {
  shipping_address: {
    recipient_name: string;
    phone: string;
    street: string;
    city: string;
    province: string;
    postal_code: string;
  };
  notes?: string;
  name?: string;
  email?: string;
  password?: string;
  billing_document_type?: 'cuit' | 'dni';
  billing_document_number?: string;
  billing_name?: string;
  billing_iva_condition?: 'consumer_final' | 'registered' | 'monotributo' | 'exempt';
  service_start_date?: string;
  service_end_date?: string;
}) {
  const { data } = await api.post('/cart/checkout', payload);
  if (data.access_token) {
    const user = (data.user || {
      id: data.user_id,
      name: payload.name,
      email: payload.email,
    }) as ApiUser;
    await persistSession(data, user);
  }
  await AsyncStorage.removeItem(STORAGE_KEYS.guestToken);
  return { ...data, id: number(data.id), total: number(data.total) };
}

const authenticate = async (
  path: string,
  credentials: Record<string, string>,
  useGuestClient = false,
): Promise<ApiUser> => {
  const guestToken = await AsyncStorage.getItem(STORAGE_KEYS.guestToken);
  const hadGuestCart = Boolean(guestToken);
  const guestHeaders = guestToken ? { 'X-Guest-Token': guestToken } : undefined;
  let guestItems: CartItem[] = [];
  if (hadGuestCart) {
    try {
      if (useGuestClient) {
        // La sesión anterior no participa del intercambio ni de su carrito invitado.
        const { data: guestCart } = await authApi.get('/cart', { headers: guestHeaders });
        guestItems = normalizeCart(guestCart).items;
      } else {
        guestItems = (await getCart()).items;
      }
    } catch {
      // Iniciar sesión sigue siendo posible aunque no se pueda leer el carrito invitado.
    }
  }
  const { data } = useGuestClient
    ? await authApi.post(path, credentials, { headers: guestHeaders })
    : await api.post(path, credentials);
  if (typeof data?.access_token !== 'string' || !data.access_token.trim()) {
    throw new Error('El servidor no devolvió una sesión válida. Intentá nuevamente.');
  }
  await persistSession(data, data.user);
  if (guestItems.length) {
    try {
      const authenticatedCart = await getCart();
      const existingIds = new Set(authenticatedCart.items.map(item => item.id));
      for (const item of guestItems) {
        if (existingIds.has(item.id) || !item.product_id || !item.delivery_time_id) continue;
        await addCartItem({
          product_id: item.product_id,
          delivery_time_id: item.delivery_time_id,
          piece_description: item.piece_description || '',
          quantity: item.quantity,
          selected_attributes: item.selected_attributes,
        });
      }
    } catch {
      // El login ya fue exitoso; el backend puede haber asociado el carrito por su cuenta.
    }
  }
  if (hadGuestCart) await AsyncStorage.removeItem(STORAGE_KEYS.guestToken);
  if (data.user) {
    return data.user as ApiUser;
  }
  // Compatibilidad con servidores anteriores que devolvían solamente el JWT.
  return getCurrentUser();
};

export async function login(email: string, password: string) {
  return authenticate('/auth/login', { email, password });
}

export async function loginWithGoogle(firebaseIdToken: string) {
  if (typeof firebaseIdToken !== 'string' || !firebaseIdToken.trim()) {
    throw new Error('Google no devolvió una credencial válida. Intentá nuevamente.');
  }
  // El backend verifica el ID token de Firebase Auth y emite la sesión Bobiare.
  return authenticate(GOOGLE_AUTH_PATH, { id_token: firebaseIdToken.trim() }, true);
}

export async function loginWithApple(identityToken: string, rawNonce: string, fullName?: string) {
  if (typeof identityToken !== 'string' || !identityToken.trim()) {
    throw new Error('Apple no devolvió una credencial válida. Intentá nuevamente.');
  }
  // El backend verifica el identity token contra las claves públicas de Apple.
  return authenticate('/auth/apple', {
    identity_token: identityToken.trim(),
    nonce: rawNonce,
    ...(fullName ? { full_name: fullName } : {}),
  }, true);
}

export async function requestPasswordReset(email: string) {
  const { data } = await authApi.post('/auth/password/forgot', { email: email.trim().toLowerCase() });
  return data as { message?: string };
}

export async function resetPassword(email: string, code: string, password: string) {
  const { data } = await authApi.post('/auth/password/reset', {
    email: email.trim().toLowerCase(),
    code: code.trim(),
    password,
    password_confirmation: password,
  });
  return data as { message?: string };
}

/**
 * Baja definitiva de la cuenta (App Store 5.1.1(v)). El servidor anonimiza la
 * cuenta e invalida el token; acá solo se limpia la sesión local.
 */
export async function deleteAccount() {
  await api.delete('/auth/account');
  try {
    const { clearPendingPushNavigation } = require('./pushNavigation') as typeof import('./pushNavigation');
    clearPendingPushNavigation();
    try {
      const { clearPendingPaymentReturn } = require('./paymentReturn') as typeof import('./paymentReturn');
      clearPendingPaymentReturn();
    } catch {
      // Sin retorno de pago pendiente.
    }
  } catch {
    // Sin navegación push pendiente.
  }
  await AsyncStorage.multiRemove([STORAGE_KEYS.accessToken, STORAGE_KEYS.tokenExpiresAt, STORAGE_KEYS.user, STORAGE_KEYS.guestToken]);
  setAuthState(false);
  try {
    // El servidor ya borró los registros push; acá se invalida el token FCM local.
    const { removePushRegistrationForLogout } = require('./pushNotifications') as typeof import('./pushNotifications');
    await removePushRegistrationForLogout();
  } catch {
    // La cuenta ya fue eliminada aunque el dispositivo no tenga conexión con FCM.
  }
}

export async function register(name: string, email: string, password: string) {
  const { data } = await api.post('/auth/register', { name, email, password });
  return data;
}

export async function refreshSession() {
  const token = await AsyncStorage.getItem(STORAGE_KEYS.accessToken);
  const { data } = await authApi.post('/auth/refresh', undefined, { headers: { Authorization: `Bearer ${token}` } });
  await persistSession(data);
  return data as { access_token: string; token_type: string; expires_in: number; user: ApiUser };
}

export async function getRoles(): Promise<ApiRole[]> {
  const { data } = await api.get('/roles');
  const roles = Array.isArray(data) ? data : data.roles || data.data || [];
  return roles.map((role: any) => ({
    ...role,
    id: number(role.id),
    name: String(role.name),
  }));
}

export async function logout() {
  // Bloquear renovaciones push desde que comienza la baja, conservando el JWT
  // para retirar la instalación y cerrar la sesión en el servidor.
  loggingOut = true;
  setAuthState(false);
  try {
    const { removePushRegistrationForLogout } = require('./pushNotifications') as typeof import('./pushNotifications');
    await removePushRegistrationForLogout();
  } catch {
    // Cerrar la sesión aunque el dispositivo no tenga conexión con FCM.
  }
  const { clearPendingPushNavigation } = require('./pushNavigation') as typeof import('./pushNavigation');
  clearPendingPushNavigation();
  try {
    const { clearPendingPaymentReturn } = require('./paymentReturn') as typeof import('./paymentReturn');
    clearPendingPaymentReturn();
  } catch {
    // Sin retorno de pago pendiente.
  }
  try {
    await api.get('/auth/logout');
  } catch {
    // Aunque el servidor no responda, la sesión local debe cerrarse.
  } finally {
    try {
      await AsyncStorage.multiRemove([STORAGE_KEYS.accessToken, STORAGE_KEYS.tokenExpiresAt, STORAGE_KEYS.user]);
    } finally {
      setAuthState(false);
      loggingOut = false;
    }
  }
}

export async function registerPushToken(token: string) {
  await api.post('/push/installations', { token });
}

export async function unregisterPushToken(token: string) {
  await api.delete('/push/installations', { data: { token } });
}

export async function getAuthenticatedAccessToken() {
  const token = await AsyncStorage.getItem(STORAGE_KEYS.accessToken);
  if (!token) throw new Error('Iniciá sesión para descargar tu factura.');
  const expiresAt = Number(await AsyncStorage.getItem(STORAGE_KEYS.tokenExpiresAt));
  if (expiresAt && expiresAt - Date.now() < 60_000) {
    const refreshed = await refreshAccessToken();
    if (!refreshed) throw new Error('La sesión venció. Iniciá sesión nuevamente.');
    return refreshed;
  }
  return token;
}

export async function getStoredUser(): Promise<ApiUser | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.user);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ApiUser;
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<ApiUser> {
  const { data } = await api.get('/auth/me');
  const user = (data.user || data.data || data) as ApiUser;
  await AsyncStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
  if (!loggingOut) {
    setAuthState(true);
  }
  return user;
}

export async function isAuthenticated() {
  if (loggingOut) {
    return false;
  }
  const token = await AsyncStorage.getItem(STORAGE_KEYS.accessToken);
  if (!token) {
    setAuthState(false);
    return false;
  }
  try {
    await getCurrentUser();
    if (loggingOut) {
      return false;
    }
    setAuthState(true);
    return true;
  } catch {
    setAuthState(false);
    return false;
  }
}

const normalizeOrder = (raw: any): Order => ({
  ...raw,
  id: number(raw.id),
  total: number(raw.total),
  items: (raw.items || []).map(normalizeCartItem),
  payments: (raw.payments || []).map((p: any) => ({ ...p, amount: number(p.amount) })),
});

export async function getOrders() {
  const { data } = await api.get('/orders');
  return arrayPayload(data, ['orders', 'data']).map(normalizeOrder);
}

export async function getOrder(id: number) {
  const { data } = await api.get(`/orders/${id}`);
  return normalizeOrder(data.order || data.data || data);
}

export async function getOrderDetails(id: number) {
  const [order, shipments, payments] = await Promise.allSettled([
    getOrder(id),
    getShipments(id),
    getPayments(id),
  ]);
  if (order.status === 'rejected') throw order.reason;
  return {
    ...order.value,
    shipments: shipments.status === 'fulfilled' ? shipments.value : order.value.shipments,
    payments: payments.status === 'fulfilled' ? payments.value : order.value.payments,
  };
}

export async function createShipment(id: number, tracking_number: string) {
  const { data } = await api.post(`/orders/${id}/shipments`, { tracking_number });
  return data;
}

export async function getShipments(id: number) {
  const { data } = await api.get(`/orders/${id}/shipments`);
  return arrayPayload(data, ['shipments', 'data']);
}

export async function getPayments(id: number) {
  const { data } = await api.get(`/orders/${id}/payments`);
  return arrayPayload(data, ['payments', 'data']).map((payment: any) => ({
    ...payment,
    amount: number(payment.amount),
  }));
}

export async function createMercadoPagoCheckout(id: number) {
  const { data } = await api.post(`/orders/${id}/checkout-mercadopago`, { channel: 'app' });
  if (!data.init_point) throw new Error('El servidor no devolvió el enlace de Mercado Pago.');
  return data as { init_point: string; preference_id?: string };
}

export async function getAdminOrders(status?: string) {
  const { data } = await api.get('/admin/orders', {
    params: status && status !== 'all' ? { status } : undefined,
  });
  const items = arrayPayload(data, ['orders', 'data']);
  return {
    orders: items.map(normalizeOrder),
    total: number(data.total ?? data.meta?.total ?? items.length),
  };
}

export async function receiveOrder(id: number, note: string) {
  const { data } = await api.post(`/admin/orders/${id}/status`, { status: 'received', note });
  return data;
}

export async function confirmServicePeriod(id: number, start: string, end: string) {
  const { data } = await api.post(`/admin/orders/${id}/service-period`, { service_start_date: start, service_end_date: end });
  return data;
}

export default api;
