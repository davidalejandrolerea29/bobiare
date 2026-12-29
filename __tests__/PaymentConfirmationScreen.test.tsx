import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { useRoute } from '@react-navigation/native';
import PaymentConfirmationScreen from '../screens/PaymentConfirmationScreen';
import { getOrder } from '../utils/api';
import { useAuthState } from '../utils/authState';
import { clearPendingPaymentReturn, getPendingPaymentReturn } from '../utils/paymentReturn';

const mockReset = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useRoute: jest.fn(),
  useNavigation: () => ({ reset: mockReset }),
}));
jest.mock('../utils/api', () => ({
  getOrder: jest.fn(),
  getErrorMessage: (_e: unknown, fallback: string) => fallback,
}));
jest.mock('../utils/authState', () => ({ useAuthState: jest.fn() }));
jest.mock('../utils/pushNavigation', () => ({
  navigationRef: { isReady: jest.fn(() => false), getCurrentRoute: jest.fn(), navigate: jest.fn() },
}));
jest.mock('../components/GlassUI', () => {
  const { View } = require('react-native');
  return { AppBackground: View, GlassCard: View };
});

const route = jest.mocked(useRoute);
const order = jest.mocked(getOrder);
const auth = jest.mocked(useAuthState);

function textOf(renderer: ReactTestRenderer.ReactTestRenderer) {
  return JSON.stringify(renderer.toJSON());
}

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];

async function render() {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<PaymentConfirmationScreen />);
  });
  mounted.push(renderer);
  return renderer;
}

afterEach(() => {
  act(() => { mounted.splice(0).forEach(r => r.unmount()); });
});

beforeEach(() => {
  jest.clearAllMocks();
  clearPendingPaymentReturn();
  auth.mockReturnValue(true);
});

test('los parámetros del link no pueden marcar el pago como acreditado', async () => {
  route.mockReturnValue({ key: 'pc', name: 'PaymentConfirmation', params: { orderId: '42', status: 'approved', collection_status: 'approved' } } as any);
  order.mockResolvedValue({ id: 42, status: 'pending_payment', total: 1000 } as any);

  const renderer = await render();

  expect(order).toHaveBeenCalledWith(42);
  const text = textOf(renderer);
  expect(text).toContain('Estamos verificando tu pago');
  expect(text).not.toContain('Pago acreditado');
});

test('muestra acreditado solo cuando la API lo confirma', async () => {
  route.mockReturnValue({ key: 'pc', name: 'PaymentConfirmation', params: { orderId: 42 } } as any);
  order.mockResolvedValue({ id: 42, status: 'paid', total: 1000 } as any);

  const renderer = await render();
  expect(textOf(renderer)).toContain('Pago acreditado');
});

test('un id inválido no consulta la API y muestra un aviso', async () => {
  route.mockReturnValue({ key: 'pc', name: 'PaymentConfirmation', params: { orderId: 'abc' } } as any);

  const renderer = await render();
  expect(order).not.toHaveBeenCalled();
  expect(textOf(renderer)).toContain('No pudimos abrir este pedido');
});

test('sin sesión pide login y conserva el pedido', async () => {
  auth.mockReturnValue(false);
  route.mockReturnValue({ key: 'pc', name: 'PaymentConfirmation', params: { orderId: '42' } } as any);

  await render();
  expect(order).not.toHaveBeenCalled();
  expect(mockReset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Login' }] });
  expect(getPendingPaymentReturn()).toBe(42);
});

test('un nuevo retorno al mismo pedido vuelve a consultar la API', async () => {
  route.mockReturnValue({ key: 'pc', name: 'PaymentConfirmation', params: { orderId: 42, returnRequestId: 1 } } as any);
  order.mockResolvedValue({ id: 42, status: 'pending_payment', total: 1000 } as any);
  const renderer = await render();
  expect(order).toHaveBeenCalledTimes(1);

  route.mockReturnValue({ key: 'pc', name: 'PaymentConfirmation', params: { orderId: 42, returnRequestId: 2 } } as any);
  order.mockResolvedValue({ id: 42, status: 'paid', total: 1000 } as any);
  await act(async () => {
    renderer.update(<PaymentConfirmationScreen />);
  });
  expect(order).toHaveBeenCalledTimes(2);
  expect(textOf(renderer)).toContain('Pago acreditado');
});
