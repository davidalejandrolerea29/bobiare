import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import Toast from '../utils/notify';
import { DeliveryTime, RootStackParamList, SelectedAttribute } from '../types/types';
import { AppBackground, GlassCard, PrimaryButton } from '../components/GlassUI';
import { colors, formatPrice } from '../theme';
import { getEffectivePrice, getProductDisplayState, isStoreProduct } from '../utils/catalog';
import { addCartItem, getCatalogData, getErrorMessage, getProduct } from '../utils/api';

type DetailRoute = RouteProp<RootStackParamList, 'ProductDetail'>;
type Navigation = StackNavigationProp<RootStackParamList, 'ProductDetail'>;

export default function ProductDetailScreen() {
  const initial = useRoute<DetailRoute>().params.product;
  const navigation = useNavigation<Navigation>();
  const scrollRef = useRef<ScrollView>(null);
  const [product, setProduct] = useState(initial);
  const [deliveryTimes, setDeliveryTimes] = useState<DeliveryTime[]>(initial.deliveryTimes);
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<number | null>(initial.deliveryTimes[0]?.id ?? null);
  const [description, setDescription] = useState('');
  const [selectedAttributes, setSelectedAttributes] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(false);
  const [quantity, setQuantity] = useState(1);

  const loadedOnce = useRef(false);
  const reloadProduct = useCallback(() => {
    Promise.all([getProduct(initial.id), getCatalogData()])
      .then(([detail, data]) => {
        setProduct(detail);
        const options = detail.deliveryTimes.length ? detail.deliveryTimes : data.deliveryTimes;
        setDeliveryTimes(options);
        setSelectedDeliveryId(current => current ?? options[0]?.id ?? null);
      })
      .catch(() => undefined);
  }, [initial.id]);

  useEffect(() => {
    reloadProduct();
  }, [reloadProduct]);

  // Al volver desde la cotización (por ejemplo, tras un 409) se refresca el producto.
  useFocusEffect(useCallback(() => {
    if (loadedOnce.current) reloadProduct();
    loadedOnce.current = true;
  }, [reloadProduct]));

  const selectedDelivery = deliveryTimes.find(time => time.id === selectedDeliveryId);
  const displayState = getProductDisplayState(product);
  const storeProduct = isStoreProduct(product);
  const basePrice = getEffectivePrice(product) ?? 0;
  const finalPrice = useMemo(
    () => storeProduct ? basePrice * quantity : basePrice + (selectedDelivery?.extra_cost || 0),
    [basePrice, selectedDelivery, storeProduct, quantity],
  );

  const toggleAttribute = (typeId: number, attributeId: number) => {
    setSelectedAttributes(current => ({ ...current, [typeId]: attributeId }));
  };

  const collectAttributes = (): SelectedAttribute[] => product.attributeTypes.flatMap(type => {
    const attribute = type.attributes.find(item => item.id === selectedAttributes[type.id]);
    return attribute ? [{
      attribute_type_id: type.id,
      attribute_id: attribute.id,
      description: attribute.description,
      hex_value: attribute.hex_value,
    }] : [];
  });

  // Producto de tienda: sin plazo visible ni descripción de pieza. El backend
  // exige delivery_time_id, así que se envía el primer plazo disponible.
  const addStoreProduct = async () => {
    const deliveryId = selectedDeliveryId ?? deliveryTimes[0]?.id ?? null;
    if (!deliveryId) {
      Toast.show({ type: 'error', text1: 'No pudimos preparar la compra. Intentá de nuevo en unos segundos.' });
      return;
    }
    setLoading(true);
    try {
      await addCartItem({
        product_id: product.id,
        delivery_time_id: deliveryId,
        quantity,
        selected_attributes: collectAttributes(),
      });
      Toast.show({ type: 'success', text1: 'Producto agregado al carrito' });
      navigation.navigate('Cart');
    } catch (error) {
      Toast.show({ type: 'error', text1: getErrorMessage(error, 'No se pudo agregar al carrito') });
    } finally {
      setLoading(false);
    }
  };

  const add = async () => {
    if (!selectedDeliveryId) {
      Toast.show({ type: 'error', text1: 'Elegí un plazo de entrega' });
      return;
    }
    if (!description.trim()) {
      Toast.show({ type: 'error', text1: 'Describí la pieza que vas a enviar' });
      return;
    }
    setLoading(true);
    try {
      const attributes: SelectedAttribute[] = product.attributeTypes.flatMap(type => {
        const attribute = type.attributes.find(item => item.id === selectedAttributes[type.id]);
        return attribute ? [{
          attribute_type_id: type.id,
          attribute_id: attribute.id,
          description: attribute.description,
          hex_value: attribute.hex_value,
        }] : [];
      });
      await addCartItem({
        product_id: product.id,
        delivery_time_id: selectedDeliveryId,
        piece_description: description.trim(),
        quantity: 1,
        selected_attributes: attributes,
      });
      Toast.show({ type: 'success', text1: 'Producto agregado al carrito' });
      navigation.navigate('Cart');
    } catch (error) {
      Toast.show({ type: 'error', text1: getErrorMessage(error, 'No se pudo agregar al carrito') });
    } finally {
      setLoading(false);
    }
  };
  const goBack = () => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Catalog');

  return <AppBackground>
    <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <ScrollView ref={scrollRef} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={styles.top}><TouchableOpacity style={styles.circle} onPress={goBack}><Icon name="arrow-left" size={22} color={colors.ink}/></TouchableOpacity><Text style={styles.topTitle}>{displayState === 'quote' ? 'Cotización' : storeProduct ? 'Detalle del producto' : 'Detalle del servicio'}</Text>{displayState === 'purchasable' ? <TouchableOpacity style={styles.circle} onPress={() => navigation.navigate('Cart')}><Icon name="cart-outline" size={22} color={colors.ink}/></TouchableOpacity> : <View style={styles.circle}/>}</View>
      <View style={styles.imageWrap}>{product.image ? <Image source={{ uri: product.image }} style={styles.image}/> : <View style={[styles.image, styles.placeholder]}><Icon name="image-outline" size={48} color={colors.muted}/></View>}{product.category && <View style={styles.tag}><Text style={styles.tagText}>{product.category}</Text></View>}</View>
      <Text style={styles.name}>{product.name}</Text><Text style={styles.description}>{product.description}</Text>
            {displayState === 'quote' ? <>
        <View style={styles.quoteBox}>
          <View style={styles.quoteIcon}><Icon name="message-text-outline" size={24} color={colors.primary}/></View>
          <View style={styles.quoteCopy}>
            <Text style={styles.quoteTitle}>A cotizar</Text>
            <Text style={styles.quoteText}>Este artículo no tiene precio publicado. Contanos qué necesitás y el equipo comercial te va a responder.</Text>
          </View>
        </View>
        <PrimaryButton title="Cotizar" icon="message-text-outline" onPress={() => navigation.navigate('QuoteRequest', { product })}/>
      </> : displayState === 'unavailable' ? <>
        <View style={styles.quoteBox}>
          <View style={styles.quoteIcon}><Icon name="information-outline" size={24} color={colors.muted}/></View>
          <View style={styles.quoteCopy}>
            <Text style={styles.quoteTitle}>No disponible</Text>
            <Text style={styles.quoteText}>Este artículo no está disponible para compra directa por ahora.</Text>
          </View>
        </View>
      </> : storeProduct ? <>
        <View style={styles.priceRow}>
          <View><Text style={styles.from}>{product.offerPrice ? 'PRECIO DE OFERTA' : 'PRECIO'}</Text><Text style={styles.price}>{formatPrice(basePrice)}</Text></View>
          <View style={styles.quantity}>
            <TouchableOpacity accessibilityLabel="Restar cantidad" style={styles.quantityButton} disabled={quantity <= 1} onPress={() => setQuantity(q => Math.max(1, q - 1))}><Icon name="minus" size={18} color={quantity <= 1 ? colors.muted : colors.primary}/></TouchableOpacity>
            <Text style={styles.quantityValue}>{quantity}</Text>
            <TouchableOpacity accessibilityLabel="Sumar cantidad" style={styles.quantityButton} onPress={() => setQuantity(q => Math.min(99, q + 1))}><Icon name="plus" size={18} color={colors.primary}/></TouchableOpacity>
          </View>
        </View>
        {product.attributeTypes.map(type => <GlassCard key={type.id} style={[styles.section, styles.attributeSection]}>
          <Text style={styles.sectionTitle}>{type.name}</Text>
          <View style={styles.attributeOptions}>{type.attributes.map(attribute => {
            const active = selectedAttributes[type.id] === attribute.id;
            return <TouchableOpacity key={attribute.id} accessibilityRole="radio" accessibilityState={{ checked: active }} onPress={() => toggleAttribute(type.id, attribute.id)} style={[styles.attributeOption, active && styles.attributeOptionActive]}>
              {type.key === 'color_picker' && <View style={[styles.swatch, { backgroundColor: attribute.hex_value || '#D5DEDC' }]}>{active && <Icon name="check" size={14} color="#fff"/>}</View>}
              <Text style={[styles.attributeText, active && styles.attributeTextActive]}>{attribute.description}</Text>
            </TouchableOpacity>;
          })}</View>
        </GlassCard>)}
        {quantity > 1 && <Text style={styles.storeSubtotal}>Subtotal: {formatPrice(finalPrice)}</Text>}
        <View style={styles.storeButton}>{loading ? <ActivityIndicator size="large" color={colors.primary}/> : <PrimaryButton title="Agregar al carrito" icon="cart-plus" onPress={addStoreProduct}/>}</View>
      </> : <>
<View style={styles.priceRow}><View><Text style={styles.from}>{product.offerPrice ? 'PRECIO DE OFERTA' : 'PRECIO DESDE'}</Text><Text style={styles.price}>{formatPrice(finalPrice)}</Text></View>{selectedDelivery && <View style={styles.time}><Icon name="clock-outline" size={19} color={colors.primary}/><View><Text style={styles.timeLabel}>TIEMPO ESTIMADO</Text><Text style={styles.timeValue}>{selectedDelivery.business_days} días hábiles</Text></View></View>}</View>
      <GlassCard style={styles.section}><Text style={styles.sectionTitle}>Plazo del servicio</Text><View style={styles.options}>{deliveryTimes.map(option => <TouchableOpacity key={option.id} onPress={() => setSelectedDeliveryId(option.id)} style={[styles.option, selectedDeliveryId === option.id && styles.optionActive]}><View style={[styles.radio, selectedDeliveryId === option.id && styles.radioActive]}>{selectedDeliveryId === option.id && <View style={styles.radioInner}/>}</View><View style={styles.optionCopy}><Text style={styles.optionTitle}>{option.description}</Text><Text style={styles.optionNote}>{option.business_days} días hábiles</Text></View><Text style={styles.extra}>{option.extra_cost ? `+ ${formatPrice(option.extra_cost)}` : 'Sin adicional'}</Text></TouchableOpacity>)}</View>{!deliveryTimes.length && <Text style={styles.muted}>No hay plazos disponibles para este servicio.</Text>}</GlassCard>
      {product.attributeTypes.map(type => <GlassCard key={type.id} style={[styles.section, styles.attributeSection]}>
        <Text style={styles.sectionTitle}>{type.name}</Text>
        <View style={styles.attributeOptions}>{type.attributes.map(attribute => {
          const active = selectedAttributes[type.id] === attribute.id;
          return <TouchableOpacity key={attribute.id} accessibilityRole="radio" accessibilityState={{ checked: active }} onPress={() => toggleAttribute(type.id, attribute.id)} style={[styles.attributeOption, active && styles.attributeOptionActive]}>
            {type.key === 'color_picker' && <View style={[styles.swatch, { backgroundColor: attribute.hex_value || '#D5DEDC' }]}>{active && <Icon name="check" size={14} color="#fff"/>}</View>}
            <Text style={[styles.attributeText, active && styles.attributeTextActive]}>{attribute.description}</Text>
          </TouchableOpacity>;
        })}</View>
      </GlassCard>)}
      <Text style={styles.sectionTitleOutside}>Contanos sobre tu pieza</Text>
      <TextInput style={styles.textarea} multiline numberOfLines={4} textAlignVertical="top" placeholder="Ej.: tanque de Honda XR250, óxido leve y una abolladura..." placeholderTextColor="#8C999E" value={description} onChangeText={setDescription} onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250)}/>
      <GlassCard style={styles.notice}><Icon name="information-outline" size={22} color={colors.primary}/><Text style={styles.noticeText}>El precio final lo calcula el servidor usando el precio vigente y el adicional del plazo elegido.</Text></GlassCard>
      {loading ? <ActivityIndicator size="large" color={colors.primary}/> : <PrimaryButton title="Agregar al carrito" icon="cart-plus" onPress={add}/>}
      </>}
    </ScrollView>
    </KeyboardAvoidingView>
  </AppBackground>;
}

const styles = StyleSheet.create({
  quoteBox: { flexDirection: 'row', gap: 12, padding: 16, marginTop: 20, marginBottom: 18, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.76)', borderWidth: 1, borderColor: '#fff' }, quoteIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(147,197,253,.28)', alignItems: 'center', justifyContent: 'center' }, quoteCopy: { flex: 1 }, quoteTitle: { color: colors.ink, fontSize: 18, fontWeight: '900' }, quoteText: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  quantity: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 5, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.8)', borderWidth: 1, borderColor: '#fff' }, quantityButton: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(147,197,253,.22)' }, quantityValue: { minWidth: 22, textAlign: 'center', color: colors.ink, fontSize: 16, fontWeight: '900' }, storeSubtotal: { color: colors.ink, fontSize: 14, fontWeight: '800', textAlign: 'right', marginTop: 16 }, storeButton: { marginTop: 20 },
  keyboard: { flex: 1 },
  content: { padding: 20, paddingTop: 24, paddingBottom: 35 }, top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }, circle: { width: 45, height: 45, borderRadius: 16, backgroundColor: 'rgba(255,255,255,.72)', borderWidth: 1, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }, topTitle: { color: colors.ink, fontWeight: '900' },
  imageWrap: { height: 290, borderRadius: 28, backgroundColor: '#DEE9E5', overflow: 'hidden' }, image: { width: '100%', height: '100%' }, placeholder: { alignItems: 'center', justifyContent: 'center' }, tag: { position: 'absolute', left: 14, top: 14, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: 'rgba(255,255,255,.86)' }, tagText: { color: colors.primary, fontSize: 10, fontWeight: '900' },
  name: { fontSize: 27, color: colors.ink, fontWeight: '900', letterSpacing: -.8, marginTop: 19 }, description: { color: colors.muted, marginTop: 4, lineHeight: 20 }, priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 20 }, from: { color: colors.muted, fontSize: 9, letterSpacing: .8, fontWeight: '900' }, price: { fontSize: 23, color: colors.primary, fontWeight: '900', marginTop: 2 }, time: { flexDirection: 'row', gap: 8, alignItems: 'center' }, timeLabel: { color: colors.muted, fontSize: 8, fontWeight: '900' }, timeValue: { color: colors.ink, fontSize: 11, fontWeight: '800', marginTop: 2 },
  section: { padding: 17 }, sectionTitle: { color: colors.ink, fontSize: 16, fontWeight: '900', marginBottom: 13 }, options: { gap: 9 }, option: { minHeight: 64, borderRadius: 16, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13 }, optionActive: { borderColor: colors.primary, backgroundColor: 'rgba(147,197,253,.20)' }, radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#A4AFB2', alignItems: 'center', justifyContent: 'center', marginRight: 11 }, radioActive: { borderColor: colors.primary }, radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }, optionCopy: { flex: 1 }, optionTitle: { color: colors.ink, fontWeight: '800' }, optionNote: { color: colors.muted, fontSize: 11, marginTop: 2 }, extra: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  attributeSection: { marginTop: 14 }, attributeOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 }, attributeOption: { minHeight: 42, borderRadius: 13, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,.5)' }, attributeOptionActive: { borderColor: colors.primary, backgroundColor: 'rgba(147,197,253,.20)' }, attributeText: { color: colors.ink, fontSize: 12, fontWeight: '700' }, attributeTextActive: { color: colors.primaryDark }, swatch: { width: 25, height: 25, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(0,0,0,.10)', alignItems: 'center', justifyContent: 'center' },
  sectionTitleOutside: { color: colors.ink, fontSize: 16, fontWeight: '900', marginTop: 21, marginBottom: 12 }, textarea: { minHeight: 110, padding: 15, borderRadius: 17, backgroundColor: 'rgba(255,255,255,.76)', borderWidth: 1, borderColor: '#fff', color: colors.ink },
  notice: { flexDirection: 'row', gap: 10, padding: 14, marginVertical: 20, borderRadius: 17 }, noticeText: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 16 }, muted: { color: colors.muted },
});
