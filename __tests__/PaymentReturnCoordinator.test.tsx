import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';
import PaymentReturnCoordinator from '../components/PaymentReturnCoordinator';
import { handlePaymentReturnUrl } from '../utils/paymentReturn';

jest.mock('../utils/paymentReturn', () => ({
  handlePaymentReturnUrl: jest.fn(),
  flushPaymentReturn: jest.fn(),
}));
jest.mock('../utils/authState', () => ({ useAuthState: () => true }));

const handle = jest.mocked(handlePaymentReturnUrl);

test('procesa el link de arranque en frío y los links recibidos con la app abierta', async () => {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('bobiare://confirmacion/42');
  let listener: ((event: { url: string }) => void) | undefined;
  const remove = jest.fn();
  jest.spyOn(Linking, 'addEventListener').mockImplementation(((_event: string, cb: any) => {
    listener = cb;
    return { remove };
  }) as any);

  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<PaymentReturnCoordinator />);
  });
  expect(handle).toHaveBeenCalledWith('bobiare://confirmacion/42');

  act(() => listener?.({ url: 'bobiare://confirmacion/43' }));
  expect(handle).toHaveBeenCalledWith('bobiare://confirmacion/43');

  act(() => renderer.unmount());
  expect(remove).toHaveBeenCalled();
});
