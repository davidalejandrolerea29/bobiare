import { getAuthState } from './authState';

/**
 * Retorno desde Mercado Pago: bobiare://confirmacion/{id}
 * (también https://bobiare.n7softwares.com/confirmacion/{id}).
 *
 * El link solo indica QUÉ pedido abrir. Nunca se lee el estado del pago desde
 * la URL: los parámetros de consulta (status, collection_status, etc.) se
 * descartan y PaymentConfirmationScreen consulta el pedido a la API con la
 * sesión del usuario.
 */

import { navigationRef } from './pushNavigation';

let pendingOrderId: number | null = null;
let nextReturnRequestId = 1;
let loginRequestedFor: number | null = null;
const authRoutes = new Set(['Launch', 'Login', 'Register', 'ForgotPassword']);

const APP_PREFIXES = ['bobiare://'];
const WEB_HOSTS = ['bobiare.n7softwares.com'];

export function parseOrderId(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !/^[1-9]\d{0,15}$/.test(value)) {
    return null;
  }
  const orderId = Number(value);
  return Number.isSafeInteger(orderId) && orderId > 0 ? orderId : null;
}

/**
 * Devuelve el id del pedido si la URL es un retorno de pago válido; si no, null.
 * Ignora por completo la query y el fragmento.
 */
export function parsePaymentReturnUrl(url: unknown): number | null {
  if (typeof url !== 'string') {
    return null;
  }
  const trimmed = url.trim();
  let rest: string | null = null;

  const appPrefix = APP_PREFIXES.find(prefix => trimmed.toLowerCase().startsWith(prefix));
  if (appPrefix) {
    rest = trimmed.slice(appPrefix.length);
    // bobiare:///confirmacion/1 -> quitar barras iniciales
    rest = rest.replace(/^\/+/, '');
  } else {
    const web = /^https:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(trimmed);
    if (web && WEB_HOSTS.includes(web[1].toLowerCase())) {
      rest = (web[2] || '').replace(/^\/+/, '');
    }
  }
  if (rest === null) {
    return null;
  }

  const path = rest.split(/[?#]/)[0].replace(/\/+$/, '');
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const match = /^confirmacion\/([^/]+)$/.exec(decoded);
  if (!match) {
    return null;
  }
  return parseOrderId(match[1]);
}

/** Guarda un pedido pendiente de retorno (p. ej. si la sesión venció al consultarlo). */
export function rememberPaymentReturn(value: unknown) {
  const orderId = parseOrderId(value);
  if (orderId === null) {
    return;
  }
  pendingOrderId = orderId;
  loginRequestedFor = null;
  flushPaymentReturn();
}

/** Procesa una URL entrante. Devuelve true si era un retorno de pago válido. */
export function handlePaymentReturnUrl(url: unknown): boolean {
  const orderId = parsePaymentReturnUrl(url);
  if (orderId === null) {
    return false;
  }
  pendingOrderId = orderId;
  loginRequestedFor = null;
  flushPaymentReturn();
  return true;
}

export function clearPendingPaymentReturn() {
  pendingOrderId = null;
  loginRequestedFor = null;
}

export function getPendingPaymentReturn() {
  return pendingOrderId;
}

export function flushPaymentReturn() {
  if (!pendingOrderId || !navigationRef.isReady()) {
    return;
  }
  const auth = getAuthState();
  if (auth === null) {
    // Launch todavía está verificando la sesión.
    return;
  }
  const currentRoute = navigationRef.getCurrentRoute()?.name;
  if (!currentRoute || currentRoute === 'Launch') {
    // Launch hace su propio reset; esperar a que termine.
    return;
  }

  if (auth === false) {
    // Pedir inicio de sesión y conservar el pedido para abrirlo después.
    if (authRoutes.has(currentRoute) || loginRequestedFor === pendingOrderId) {
      return;
    }
    loginRequestedFor = pendingOrderId;
    navigationRef.navigate('Login');
    return;
  }

  // La sesión se publica antes de que Launch/Login terminen su reset.
  if (authRoutes.has(currentRoute)) {
    return;
  }

  const orderId = pendingOrderId;
  pendingOrderId = null;
  loginRequestedFor = null;
  navigationRef.navigate('PaymentConfirmation', { orderId, returnRequestId: nextReturnRequestId++ });
}
