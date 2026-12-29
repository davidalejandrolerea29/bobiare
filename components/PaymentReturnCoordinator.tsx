import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { useAuthState } from '../utils/authState';
import { flushPaymentReturn, handlePaymentReturnUrl } from '../utils/paymentReturn';

/**
 * Escucha bobiare://confirmacion/{id} tanto en arranque en frío
 * (getInitialURL) como con la app en segundo plano (evento "url").
 */
export default function PaymentReturnCoordinator() {
  const authenticated = useAuthState();

  useEffect(() => {
    let cancelled = false;
    Linking.getInitialURL()
      .then(url => {
        if (!cancelled && url) {
          handlePaymentReturnUrl(url);
        }
      })
      .catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => {
      handlePaymentReturnUrl(url);
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (authenticated === null) {
      return;
    }
    // El reset de Launch/Login puede terminar un instante después de autenticar.
    const timer = setTimeout(flushPaymentReturn, 0);
    return () => clearTimeout(timer);
  }, [authenticated]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        flushPaymentReturn();
      }
    });
    return () => subscription.remove();
  }, []);

  return null;
}
