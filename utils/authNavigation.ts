import type {NavigationProp} from '@react-navigation/native';
import {Platform} from 'react-native';
import type {ApiUser, Product, RootStackParamList} from '../types/types';
import Toast from './notify';

export function finishLogin(
  navigation: NavigationProp<RootStackParamList>,
  user: ApiUser,
  returnTo: boolean | {returnToCheckout?: boolean; returnToQuote?: Product} = false,
) {
  const returnToCheckout = typeof returnTo === 'boolean' ? returnTo : !!returnTo?.returnToCheckout;
  const returnToQuote = typeof returnTo === 'boolean' ? undefined : returnTo?.returnToQuote;
  Toast.show({
    type: 'success',
    text1: `Bienvenido${user.name ? `, ${user.name}` : ''}`,
    visibilityTime: 3000,
  });

  if (returnToCheckout) {
    navigation.reset({index: 1, routes: [{name: 'Cart'}, {name: 'Checkout'}]});
    return;
  }

  if (returnToQuote) {
    navigation.reset({
      index: 2,
      routes: [
        {name: 'Catalog'},
        {name: 'ProductDetail', params: {product: returnToQuote}},
        {name: 'QuoteRequest', params: {product: returnToQuote}},
      ],
    });
    return;
  }

  const roleObject = typeof user.role === 'object' ? user.role : undefined;
  const role = user.rol_id ?? user.role_id ?? roleObject?.id;
  const roleName = String(roleObject?.name ?? user.role ?? '').toLowerCase();
  const isStaff =
    [1, 2, 3, 4].includes(role ?? -1) ||
    [
      'admin',
      'administrator',
      'administrador',
      'gerente general',
      'stock',
      'finanzas',
    ].includes(roleName);
  navigation.reset({
    index: 0,
    routes: [
      {
        name: isStaff
          ? 'AdminDashboard'
          : Platform.OS === 'ios'
          ? 'MainTabs'
          : 'ClientHome',
      },
    ],
  });
}
