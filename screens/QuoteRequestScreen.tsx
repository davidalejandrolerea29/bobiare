import React, { useCallback, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import { ApiUser, RootStackParamList } from '../types/types';
import { AppBackground, GlassCard, PrimaryButton } from '../components/GlassUI';
import { colors } from '../theme';
import { getStoredUser, isAuthenticated, QuoteFieldErrors, requestProductQuote } from '../utils/api';

type QuoteRoute = RouteProp<RootStackParamList, 'QuoteRequest'>;
type Navigation = StackNavigationProp<RootStackParamList, 'QuoteRequest'>;

const LIMITS = { locality: 120, message: 2000 };

type Form = { locality: string; message: string };

export function validateQuoteForm(form: Form): QuoteFieldErrors {
  const errors: QuoteFieldErrors = {};
  const locality = form.locality.trim();
  const message = form.message.trim();
  if (locality.length > LIMITS.locality) errors.locality = `La localidad puede tener hasta ${LIMITS.locality} caracteres.`;
  if (!message) errors.message = 'Contanos qué necesitás cotizar.';
  else if (message.length > LIMITS.message) errors.message = `El mensaje puede tener hasta ${LIMITS.message} caracteres.`;
  return errors;
}

export default function QuoteRequestScreen() {
  const { product } = useRoute<QuoteRoute>().params;
  const navigation = useNavigation<Navigation>();
  const [form, setForm] = useState<Form>({ locality: '', message: '' });
  const [errors, setErrors] = useState<QuoteFieldErrors>({});
  const [notice, setNotice] = useState<{ kind: 'conflict' | 'error'; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [sentId, setSentId] = useState<number | null>(null);
  // La cotización exige cuenta: undefined = verificando, null = sin sesión.
  const [account, setAccount] = useState<ApiUser | null | undefined>(undefined);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      try {
        const loggedIn = await isAuthenticated();
        const user = loggedIn ? await getStoredUser() : null;
        if (active) setAccount(loggedIn && user ? user : null);
      } catch {
        if (active) setAccount(null);
      }
    })();
    return () => { active = false; };
  }, []));

  const goToLogin = () => navigation.navigate('Login', { returnToQuote: product });

  const update = (key: keyof Form) => (text: string) => {
    setForm(current => ({ ...current, [key]: text }));
    if (errors[key]) setErrors(current => ({ ...current, [key]: undefined }));
  };

  const goBack = () => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('ProductDetail', { product });

  const submit = async () => {
    const clientErrors = validateQuoteForm(form);
    setErrors(clientErrors);
    setNotice(null);
    if (Object.keys(clientErrors).length) return;

    setSending(true);
    const result = await requestProductQuote(product.id, form);
    setSending(false);

    if (result.ok) {
      setSentId(result.id);
      return;
    }
    if (result.kind === 'unauthenticated') {
      setAccount(null);
      setSessionNotice(result.message);
      return;
    }
    if (result.kind === 'validation') {
      setErrors(result.fieldErrors);
      if (!Object.keys(result.fieldErrors).length) setNotice({ kind: 'error', text: result.message });
      return;
    }
    if (result.kind === 'conflict') {
      setNotice({ kind: 'conflict', text: `${result.message} Revisá el artículo actualizado.` });
      return;
    }
    setNotice({ kind: 'error', text: result.message });
  };

  const input = (
    key: keyof Form,
    label: string,
    props: React.ComponentProps<typeof TextInput> = {},
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, props.multiline && styles.textarea, !!errors[key] && styles.inputError]}
        placeholderTextColor="#8C999E"
        value={form[key]}
        onChangeText={update(key)}
        maxLength={LIMITS[key]}
        {...props}
      />
      {!!errors[key] && <Text style={styles.errorText}>{errors[key]}</Text>}
    </View>
  );

  return <AppBackground>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.top}>
        <TouchableOpacity style={styles.circle} onPress={goBack}><Icon name="arrow-left" size={22} color={colors.ink}/></TouchableOpacity>
        <Text style={styles.topTitle}>Pedir cotización</Text>
        <View style={styles.circle}/>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {sentId !== null ? (
          <GlassCard style={styles.confirm}>
            <View style={styles.confirmIcon}><Icon name="check-circle-outline" size={40} color={colors.primary}/></View>
            <Text style={styles.confirmTitle}>¡Recibimos tu consulta!</Text>
            <Text style={styles.confirmText}>Tu pedido de cotización para <Text style={styles.bold}>{product.name}</Text> quedó registrado. El equipo comercial se va a contactar por email.</Text>
            <View style={styles.numberBox}><Text style={styles.numberLabel}>NÚMERO DE CONSULTA</Text><Text style={styles.number}>#{sentId}</Text></View>
            <PrimaryButton title="Volver al artículo" icon="arrow-left" onPress={goBack}/>
          </GlassCard>
        ) : account === undefined ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loading}/>
        ) : account === null ? (
          <GlassCard style={styles.confirm}>
            <View style={styles.confirmIcon}><Icon name="account-lock-outline" size={40} color={colors.primary}/></View>
            <Text style={styles.confirmTitle}>Iniciá sesión para cotizar</Text>
            <Text style={styles.confirmText}>{sessionNotice || <>Para pedir la cotización de <Text style={styles.bold}>{product.name}</Text> necesitás una cuenta. El equipo comercial te va a responder al email de tu cuenta.</>}</Text>
            <View style={styles.loginButton}><PrimaryButton title="Iniciar sesión" icon="login" onPress={goToLogin}/></View>
            <TouchableOpacity onPress={goBack}><Text style={styles.backLink}>Volver al artículo</Text></TouchableOpacity>
          </GlassCard>
        ) : (
          <>
            <GlassCard style={styles.product}>
              <Text style={styles.eyebrow}>ARTÍCULO A COTIZAR</Text>
              <Text style={styles.productName}>{product.name}</Text>
              <Text style={styles.productNote}>Contanos qué necesitás. Te vamos a responder al email de tu cuenta.</Text>
            </GlassCard>

            <View style={styles.account}>
              <Icon name="account-circle-outline" size={22} color={colors.primary}/>
              <View style={styles.accountCopy}>
                <Text style={styles.accountLabel}>COTIZÁS COMO</Text>
                <Text style={styles.accountName}>{account.name}</Text>
                <Text style={styles.accountEmail}>{account.email}</Text>
              </View>
            </View>
            {input('locality', 'Localidad (opcional)', { placeholder: 'Ej.: Formosa' })}
            {input('message', 'Mensaje *', {
              placeholder: 'Contanos qué necesitás, medidas, cantidad, estado de la pieza...',
              multiline: true,
              numberOfLines: 5,
              textAlignVertical: 'top',
            })}
            <Text style={styles.counter}>{form.message.length}/{LIMITS.message}</Text>

            {notice && (
              <View style={[styles.notice, notice.kind === 'conflict' && styles.noticeConflict]}>
                <Icon name={notice.kind === 'conflict' ? 'information-outline' : 'alert-circle-outline'} size={20} color={notice.kind === 'conflict' ? colors.primary : colors.danger}/>
                <View style={styles.noticeCopy}>
                  <Text style={styles.noticeText}>{notice.text}</Text>
                  {notice.kind === 'conflict' && (
                    <TouchableOpacity onPress={goBack}><Text style={styles.noticeLink}>Ver artículo actualizado</Text></TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            <View style={styles.submit}>
              {sending
                ? <ActivityIndicator size="large" color={colors.primary}/>
                : <PrimaryButton title="Enviar consulta" icon="send-outline" onPress={submit} disabled={notice?.kind === 'conflict'}/>}
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  </AppBackground>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { paddingHorizontal: 20, paddingTop: 54, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  circle: { width: 44, height: 44, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.7)', alignItems: 'center', justifyContent: 'center' },
  topTitle: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  content: { padding: 20, paddingBottom: 48 },
  product: { padding: 16, marginBottom: 18 },
  eyebrow: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.5 },
  productName: { color: colors.ink, fontSize: 20, fontWeight: '900', marginTop: 4 },
  productNote: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  field: { marginBottom: 14 },
  label: { color: colors.ink, fontSize: 12, fontWeight: '800', marginBottom: 6 },
  input: { minHeight: 50, borderRadius: 16, paddingHorizontal: 15, backgroundColor: 'rgba(255,255,255,.8)', borderWidth: 1, borderColor: '#fff', color: colors.ink },
  textarea: { minHeight: 120, paddingTop: 13 },
  inputError: { borderColor: colors.danger },
  errorText: { color: colors.danger, fontSize: 11, marginTop: 5, fontWeight: '700' },
  counter: { color: colors.muted, fontSize: 10, textAlign: 'right', marginTop: -8 },
  notice: { flexDirection: 'row', gap: 10, padding: 14, marginTop: 14, borderRadius: 16, backgroundColor: 'rgba(229,72,103,.10)' },
  noticeConflict: { backgroundColor: 'rgba(147,197,253,.24)' },
  noticeCopy: { flex: 1 },
  noticeText: { color: colors.ink, fontSize: 12, lineHeight: 18 },
  noticeLink: { color: colors.primary, fontWeight: '900', marginTop: 6, fontSize: 12 },
  submit: { marginTop: 20 },
  loading: { marginTop: 40 },
  loginButton: { marginTop: 20, marginBottom: 14 },
  backLink: { color: colors.primary, fontWeight: '900', fontSize: 13, textAlign: 'center' },
  account: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, marginBottom: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,.7)' },
  accountCopy: { flex: 1 },
  accountLabel: { color: colors.muted, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  accountName: { color: colors.ink, fontSize: 14, fontWeight: '900', marginTop: 2 },
  accountEmail: { color: colors.muted, fontSize: 12, marginTop: 1 },
  confirm: { padding: 22, alignItems: 'stretch' },
  confirmIcon: { alignSelf: 'center', marginBottom: 10 },
  confirmTitle: { color: colors.ink, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  confirmText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 8 },
  bold: { fontWeight: '900', color: colors.ink },
  numberBox: { alignItems: 'center', marginVertical: 18, padding: 14, borderRadius: 16, backgroundColor: 'rgba(147,197,253,.20)' },
  numberLabel: { color: colors.muted, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  number: { color: colors.primaryDark, fontSize: 26, fontWeight: '900', marginTop: 3 },
});
