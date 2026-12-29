const mockPost = jest.fn();

jest.mock('axios', () => {
  const instance = {
    post: (...args: unknown[]) => mockPost(...args),
    get: jest.fn(),
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
  };
  return { __esModule: true, default: { create: () => instance } };
});

import { createMercadoPagoCheckout } from '../utils/api';

describe('createMercadoPagoCheckout', () => {
  beforeEach(() => mockPost.mockReset());

  test('envía channel app en el cuerpo para pedir el retorno a la app', async () => {
    mockPost.mockResolvedValue({ data: { init_point: 'https://mp.example/checkout', preference_id: 'p1' } });

    const preference = await createMercadoPagoCheckout(42);

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/orders/42/checkout-mercadopago', { channel: 'app' });
    expect(preference.init_point).toBe('https://mp.example/checkout');
  });
});
