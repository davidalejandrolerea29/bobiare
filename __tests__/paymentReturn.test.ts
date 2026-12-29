import {
  clearPendingPaymentReturn,
  flushPaymentReturn,
  getPendingPaymentReturn,
  handlePaymentReturnUrl,
  parseOrderId,
  parsePaymentReturnUrl,
} from '../utils/paymentReturn';
import { navigationRef } from '../utils/pushNavigation';
import { getAuthState } from '../utils/authState';

jest.mock('../utils/pushNavigation', () => ({
  navigationRef: {
    isReady: jest.fn(),
    getCurrentRoute: jest.fn(),
    navigate: jest.fn(),
  },
}));
jest.mock('../utils/authState', () => ({ getAuthState: jest.fn() }));

const auth = jest.mocked(getAuthState);
const isReady = jest.mocked(navigationRef.isReady);
const getCurrentRoute = jest.mocked(navigationRef.getCurrentRoute);
const navigate = jest.mocked(navigationRef.navigate);

beforeEach(() => {
  jest.clearAllMocks();
  clearPendingPaymentReturn();
  auth.mockReturnValue(true);
  isReady.mockReturnValue(true);
  getCurrentRoute.mockReturnValue({ key: 'orders', name: 'Orders' } as any);
});

describe('parsePaymentReturnUrl', () => {
  test.each([
    ['bobiare://confirmacion/42', 42],
    ['bobiare://confirmacion/42/', 42],
    ['bobiare:///confirmacion/7', 7],
    ['bobiare://confirmacion/42?status=approved&collection_status=approved', 42],
    ['bobiare://confirmacion/42#x', 42],
    ['https://bobiare.n7softwares.com/confirmacion/42?status=approved', 42],
  ])('acepta %s', (url, id) => {
    expect(parsePaymentReturnUrl(url)).toBe(id);
  });

  test.each([
    'bobiare://confirmacion/abc',
    'bobiare://confirmacion/0',
    'bobiare://confirmacion/-3',
    'bobiare://confirmacion/1.5',
    'bobiare://confirmacion/',
    'bobiare://confirmacion',
    'bobiare://confirmacion/42/extra',
    'bobiare://confirmacion/%34%32%2F',
    'bobiare://confirmacion/99999999999999999999',
    'bobiare://otra/42',
    'https://evil.example/confirmacion/42',
    'https://bobiare.n7softwares.com.evil.example/confirmacion/42',
    'ftp://bobiare.n7softwares.com/confirmacion/42',
    '',
    null,
    undefined,
  ])('ignora %s', url => {
    expect(parsePaymentReturnUrl(url as any)).toBeNull();
  });

  test('parseOrderId valida ids de ruta', () => {
    expect(parseOrderId('42')).toBe(42);
    expect(parseOrderId(42)).toBe(42);
    expect(parseOrderId('0')).toBeNull();
    expect(parseOrderId('abc')).toBeNull();
    expect(parseOrderId(-1)).toBeNull();
    expect(parseOrderId(1.5)).toBeNull();
    expect(parseOrderId(undefined)).toBeNull();
  });
});

describe('navegación del retorno', () => {
  test('arranque en frío: espera a que termine Launch y abre la confirmación', () => {
    getCurrentRoute.mockReturnValue({ key: 'launch', name: 'Launch' } as any);
    auth.mockReturnValue(null);
    expect(handlePaymentReturnUrl('bobiare://confirmacion/42')).toBe(true);
    expect(navigate).not.toHaveBeenCalled();

    auth.mockReturnValue(true);
    flushPaymentReturn();
    expect(navigate).not.toHaveBeenCalled();

    getCurrentRoute.mockReturnValue({ key: 'home', name: 'ClientHome' } as any);
    flushPaymentReturn();
    expect(navigate).toHaveBeenCalledWith('PaymentConfirmation', { orderId: 42, returnRequestId: expect.any(Number) });
    expect(getPendingPaymentReturn()).toBeNull();

    flushPaymentReturn();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  test('vuelta desde segundo plano: abre el pedido con la app ya abierta', () => {
    handlePaymentReturnUrl('bobiare://confirmacion/15');
    expect(navigate).toHaveBeenCalledWith('PaymentConfirmation', { orderId: 15, returnRequestId: expect.any(Number) });
  });

  test('cada retorno genera un returnRequestId distinto para refrescar el estado', () => {
    handlePaymentReturnUrl('bobiare://confirmacion/15');
    handlePaymentReturnUrl('bobiare://confirmacion/15');
    const ids = navigate.mock.calls.map(call => ((call as any[])[1]).returnRequestId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });

  test('sin sesión: pide login y abre el pedido después de iniciar sesión', () => {
    auth.mockReturnValue(false);
    getCurrentRoute.mockReturnValue({ key: 'catalog', name: 'Catalog' } as any);
    handlePaymentReturnUrl('bobiare://confirmacion/42');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('Login');
    expect(getPendingPaymentReturn()).toBe(42);

    getCurrentRoute.mockReturnValue({ key: 'login', name: 'Login' } as any);
    flushPaymentReturn();
    expect(navigate).toHaveBeenCalledTimes(1);

    // Login publica la sesión antes de su reset.
    auth.mockReturnValue(true);
    flushPaymentReturn();
    expect(navigate).toHaveBeenCalledTimes(1);

    getCurrentRoute.mockReturnValue({ key: 'home', name: 'ClientHome' } as any);
    flushPaymentReturn();
    expect(navigate).toHaveBeenLastCalledWith('PaymentConfirmation', { orderId: 42, returnRequestId: expect.any(Number) });
  });

  test('id inválido: no navega ni deja nada pendiente', () => {
    expect(handlePaymentReturnUrl('bobiare://confirmacion/abc')).toBe(false);
    expect(handlePaymentReturnUrl('bobiare://otra/1')).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(getPendingPaymentReturn()).toBeNull();
  });

  test('los parámetros del link no se pasan a la pantalla', () => {
    handlePaymentReturnUrl('bobiare://confirmacion/42?status=approved&collection_status=approved&payment_id=9');
    expect(navigate).toHaveBeenCalledTimes(1);
    const params = (navigate.mock.calls[0] as any[])[1] as Record<string, unknown>;
    expect(Object.keys(params).sort()).toEqual(['orderId', 'returnRequestId']);
    expect(params.orderId).toBe(42);
  });
});
