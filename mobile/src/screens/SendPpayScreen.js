import React, { useMemo, useState, useRef, useEffect } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    StyleSheet,
    Text,
    TextInput,
    View,
    Animated,
    Easing,
    Keyboard,
    TouchableWithoutFeedback
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';

import AnimatedScreen from '../components/AnimatedScreen';
import AnimatedPressable from '../components/AnimatedPressable';
import { resolvePpayId, getPpayErrorMessage } from '../services/ppayService';
import { saveTransaction, getBalance, setBalance, isOfflineMode } from '../services/ledgerService';
import { broadcastTransaction } from '../services/gossip';
import { broadcastTransaction as broadcastP2P, getP2PDeliveryReadiness } from '../services/p2pService';
import { generateUUID } from '../utils/uuid';
import { signTransaction } from '../services/crypto';
import colors from '../theme/colors';

export default function SendPpayScreen({ navigation }) {
    const [receiverPpayId, setReceiverPpayId] = useState('');
    const [amount, setAmount] = useState('');
    const [note, setNote] = useState('');
    const [resolvedUser, setResolvedUser] = useState(null);
    const [resolving, setResolving] = useState(false);
    const [sending, setSending] = useState(false);
    const [p2pReadiness, setP2PReadiness] = useState(getP2PDeliveryReadiness());
    
    // UI states
    const [isSuccess, setIsSuccess] = useState(false);
    const successScale = useRef(new Animated.Value(0)).current;

    const canSend = useMemo(() => {
        const parsedAmount = Number(amount);
        return !!resolvedUser && Number.isFinite(parsedAmount) && parsedAmount > 0;
    }, [amount, resolvedUser]);

    useEffect(() => {
        const refreshReadiness = () => setP2PReadiness(getP2PDeliveryReadiness());
        refreshReadiness();
        const intervalId = setInterval(refreshReadiness, 2000);
        return () => clearInterval(intervalId);
    }, []);

    const normalizePpayId = (value) => {
        const clean = (value || '').trim().toLowerCase();
        if (!clean) return '';
        return clean.includes('@') ? clean : `${clean}@ppay`;
    };

    const handleAmountChange = (text) => {
        // Haptic feedback to feel like a premium dial pad
        if (text.length > amount.length) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        setAmount(text);
    };

    const handleResolve = async () => {
        const normalized = normalizePpayId(receiverPpayId);
        if (!normalized) return;

        try {
            setResolving(true);
            const result = await resolvePpayId(normalized);
            setResolvedUser(result);
            setReceiverPpayId(result.ppay_id || normalized);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
            setResolvedUser(null);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Could not resolve ID', getPpayErrorMessage(error, 'PrahariPay ID not found.'));
        } finally {
            setResolving(false);
        }
    };

    const buildSignaturePayload = (tx) =>
        `${tx.transaction_id}:${tx.sender_id}:${tx.receiver_id}:${tx.amount}:${tx.timestamp}`;

    const buildTransactionSignature = async (tx) => {
        try {
            const privateKey = await AsyncStorage.getItem('private_key');
            if (privateKey && typeof signTransaction === 'function') {
                const payload = buildSignaturePayload(tx);
                const signed = await signTransaction(payload, privateKey);
                if (signed) return signed;
            }
        } catch {
            // fallback below
        }
        return `simulated_sig_${Date.now()}`;
    };

    const handleSend = async () => {
        if (!canSend) return;

        const parsedAmount = Number(amount);
        const currentBalance = await getBalance();
        const offline = await isOfflineMode();
        const p2pReady = getP2PDeliveryReadiness();

        if (offline && !p2pReady.canDeliverNow) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Alert.alert(
                'Peer not reachable offline',
                'No nearby PrahariPay peer is connected right now. Connect both phones and wait for peer discovery before sending offline.'
            );
            return;
        }

        if (parsedAmount > currentBalance) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Alert.alert(
                'Insufficient Balance',
                `You need \u20B9${parsedAmount} but have \u20B9${currentBalance}`
            );
            return;
        }

        try {
            Keyboard.dismiss();
            setSending(true);
            const senderId = (await AsyncStorage.getItem('user_id')) || 'user_001';
            const nowIso = new Date().toISOString();

            const tx = {
                transaction_id: generateUUID(),
                sender_id: senderId,
                receiver_id: resolvedUser.user_id,
                merchant_id: resolvedUser.is_merchant ? resolvedUser.user_id : null,
                invoice_id: note.trim() || null,
                amount: parsedAmount,
                timestamp: nowIso,
                token_id: generateUUID(),
                signature: '',
                propagated_to_peers: 0,
                synced: false,
            };

            tx.signature = await buildTransactionSignature(tx);

            await setBalance(currentBalance - parsedAmount);
            await saveTransaction(tx);

            try {
                const gossipResult = await broadcastTransaction(tx);
                const peers = Number(gossipResult?.propagated_to_peers || gossipResult?.peers_reached || 0);
                if (peers > 0) {
                    tx.propagated_to_peers = peers;
                } else {
                    tx.propagated_to_peers = 1;
                }
            } catch {
                // gossip is best-effort
            }

            try {
                await broadcastP2P(tx);
            } catch {
                // P2P is best-effort
            }

            // Trigger success animation instead of alert
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setIsSuccess(true);
            Animated.spring(successScale, {
                toValue: 1,
                friction: 6,
                tension: 60,
                useNativeDriver: true,
            }).start();

        } catch (error) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Send failed', getPpayErrorMessage(error, 'Could not complete transfer.'));
        } finally {
            setSending(false);
        }
    };

    if (isSuccess) {
        return (
            <View style={styles.successContainer}>
                <Animated.View style={[styles.successIconWrapper, { transform: [{ scale: successScale }] }]}>
                    <Text style={styles.successIcon}>{'\u2713'}</Text>
                </Animated.View>
                <Animated.Text style={[styles.successTitle, { transform: [{ scale: successScale }] }]}>
                    {`\u20B9${amount} Sent`}
                </Animated.Text>
                <Text style={styles.successSubtitle}>
                    to {resolvedUser?.full_name || resolvedUser?.username}
                </Text>
                
                <View style={styles.successActions}>
                    <AnimatedPressable style={styles.primaryBtn} onPress={() => navigation.navigate('Main', { screen: 'Sync' })}>
                        <Text style={styles.primaryBtnText}>Sync Now</Text>
                    </AnimatedPressable>
                    <AnimatedPressable style={styles.secondaryActionBtn} onPress={() => navigation.goBack()}>
                        <Text style={styles.secondaryActionText}>Done</Text>
                    </AnimatedPressable>
                </View>
            </View>
        );
    }

    return (
        <AnimatedScreen style={styles.screenWrapper}>
            <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                <KeyboardAvoidingView 
                    style={styles.container} 
                    behavior={Platform.OS === 'ios' ? 'padding' : null}
                    keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}
                >
                    <View style={styles.amountArea}>
                        <Text style={styles.currencySymbol}>{'\u20B9'}</Text>
                        <TextInput
                            value={amount}
                            onChangeText={handleAmountChange}
                            keyboardType="decimal-pad"
                            placeholder="0"
                            placeholderTextColor={colors.border.strong}
                            style={styles.amountInput}
                            autoFocus={true}
                            selectionColor={colors.brand.primary}
                        />
                    </View>

                    <View style={styles.p2pStatusRow}>
                        <View
                            style={[
                                styles.p2pStatusBadge,
                                p2pReadiness.canDeliverNow ? styles.p2pReadyBadge : styles.p2pNotReadyBadge,
                            ]}
                        >
                            <Text style={styles.p2pStatusText}>
                                {p2pReadiness.canDeliverNow
                                    ? `P2P Ready (${p2pReadiness.nearbyPeers} peer${p2pReadiness.nearbyPeers === 1 ? '' : 's'})`
                                    : 'P2P Not Ready'}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.formArea}>
                        <View style={styles.inputGroup}>
                            <Text style={styles.label}>To</Text>
                            <View style={styles.rowInput}>
                                <TextInput
                                    value={receiverPpayId}
                                    onChangeText={(value) => {
                                        setReceiverPpayId(value);
                                        if (resolvedUser) setResolvedUser(null);
                                    }}
                                    onBlur={handleResolve}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    placeholder="handle@ppay"
                                    placeholderTextColor={colors.text.muted}
                                    style={[styles.input, { flex: 1, borderTopRightRadius: 0, borderBottomRightRadius: 0, borderRightWidth: 0 }]}
                                />
                                <AnimatedPressable 
                                    style={styles.checkBtn} 
                                    onPress={() => {
                                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                                        handleResolve();
                                    }}
                                >
                                    {resolving ? <ActivityIndicator size="small" color={colors.text.inverse} /> : <Text style={styles.checkBtnText}>Verify</Text>}
                                </AnimatedPressable>
                            </View>
                        </View>

                        {resolvedUser && (
                            <View style={styles.previewCard}>
                                <View style={styles.avatar}>
                                    <Text style={styles.avatarText}>{(resolvedUser.username || 'U').slice(0, 2).toUpperCase()}</Text>
                                </View>
                                <View style={styles.previewMeta}>
                                    <Text style={styles.previewName}>{resolvedUser.full_name || resolvedUser.username}</Text>
                                    <Text style={styles.previewId}>{resolvedUser.ppay_id}</Text>
                                </View>
                                {resolvedUser.is_merchant && <Text style={styles.badge}>Merchant</Text>}
                            </View>
                        )}

                        <View style={[styles.inputGroup, { marginTop: 16 }]}>
                            <Text style={styles.label}>For</Text>
                            <TextInput
                                value={note}
                                onChangeText={setNote}
                                placeholder="Add a note (optional)"
                                placeholderTextColor={colors.text.muted}
                                style={styles.input}
                            />
                        </View>

                        <View style={{ flex: 1 }} />

                        <AnimatedPressable
                            style={[styles.payBtn, (!canSend || sending) && styles.payBtnDisabled]}
                            onPress={() => {
                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                                handleSend();
                            }}
                            disabled={!canSend || sending}
                        >
                            {sending ? (
                                <ActivityIndicator color={colors.text.inverse} />
                            ) : (
                                <Text style={styles.payBtnText}>{`Pay \u20B9${amount || '0'}`}</Text>
                            )}
                        </AnimatedPressable>
                    </View>
                </KeyboardAvoidingView>
            </TouchableWithoutFeedback>
        </AnimatedScreen>
    );
}

const styles = StyleSheet.create({
    screenWrapper: { flex: 1, backgroundColor: colors.bg.app },
    container: { flex: 1 },
    amountArea: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 50,
        backgroundColor: colors.bg.app,
    },
    currencySymbol: {
        fontSize: 48,
        fontWeight: '600',
        color: colors.text.primary,
        marginRight: 8,
        marginTop: 4,
    },
    amountInput: {
        fontSize: 72,
        fontWeight: '800',
        color: colors.text.primary,
        minWidth: 100,
        textAlign: 'center',
    },
    formArea: {
        flex: 1,
        backgroundColor: colors.bg.card,
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        paddingHorizontal: 24,
        paddingTop: 32,
        paddingBottom: 40,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.05,
        shadowRadius: 12,
        elevation: 5,
    },
    p2pStatusRow: {
        alignItems: 'center',
        marginTop: -10,
        marginBottom: 10,
    },
    p2pStatusBadge: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
    },
    p2pReadyBadge: {
        backgroundColor: colors.status.successBg,
        borderColor: colors.status.successFg,
    },
    p2pNotReadyBadge: {
        backgroundColor: colors.status.warningBg,
        borderColor: '#f2d299',
    },
    p2pStatusText: {
        fontSize: 11,
        fontWeight: '800',
        color: colors.text.primary,
    },
    inputGroup: {
        marginBottom: 8,
    },
    label: {
        color: colors.text.secondary,
        fontSize: 14,
        fontWeight: '700',
        marginBottom: 8,
        marginLeft: 4,
    },
    rowInput: {
        flexDirection: 'row',
        alignItems: 'stretch',
    },
    input: {
        borderWidth: 1,
        borderColor: colors.border.subtle,
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingVertical: 14,
        color: colors.text.primary,
        backgroundColor: colors.bg.muted,
        fontSize: 16,
        fontWeight: '500',
    },
    checkBtn: {
        backgroundColor: colors.brand.primary,
        justifyContent: 'center',
        paddingHorizontal: 20,
        borderTopRightRadius: 14,
        borderBottomRightRadius: 14,
    },
    checkBtnText: {
        color: colors.text.inverse,
        fontWeight: '700',
        fontSize: 14,
    },
    previewCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.status.successBg,
        borderColor: '#cfead9',
        borderWidth: 1,
        borderRadius: 16,
        padding: 14,
        marginTop: 12,
    },
    avatar: {
        width: 46,
        height: 46,
        borderRadius: 14,
        backgroundColor: colors.status.successFg,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarText: { color: colors.text.inverse, fontWeight: '900', fontSize: 18 },
    previewMeta: { flex: 1, marginLeft: 14 },
    previewName: { color: colors.status.successFg, fontWeight: '700', fontSize: 16 },
    previewId: { color: colors.text.secondary, fontSize: 13, marginTop: 3 },
    badge: {
        color: colors.status.successFg,
        backgroundColor: colors.bg.card,
        borderWidth: 1,
        borderColor: '#cfead9',
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 5,
        fontSize: 11,
        fontWeight: '800',
        textTransform: 'uppercase',
    },
    payBtn: {
        borderRadius: 100,
        backgroundColor: colors.text.primary,
        alignItems: 'center',
        paddingVertical: 18,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 8,
        elevation: 4,
    },
    payBtnDisabled: { opacity: 0.3 },
    payBtnText: { color: colors.text.inverse, fontWeight: '800', fontSize: 18 },
    
    // Success Screen Styles
    successContainer: {
        flex: 1,
        backgroundColor: colors.status.successBg,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
    },
    successIconWrapper: {
        width: 100,
        height: 100,
        borderRadius: 50,
        backgroundColor: colors.status.successFg,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 24,
    },
    successIcon: {
        color: colors.text.inverse,
        fontSize: 48,
        fontWeight: 'bold',
    },
    successTitle: {
        fontSize: 32,
        fontWeight: '900',
        color: colors.text.primary,
        marginBottom: 8,
    },
    successSubtitle: {
        fontSize: 18,
        color: colors.text.secondary,
        fontWeight: '500',
        marginBottom: 60,
    },
    successActions: {
        width: '100%',
        gap: 16,
    },
    primaryBtn: {
        borderRadius: 100,
        backgroundColor: colors.status.successFg,
        alignItems: 'center',
        paddingVertical: 18,
    },
    primaryBtnText: { color: colors.text.inverse, fontWeight: '800', fontSize: 16 },
    secondaryActionBtn: {
        borderRadius: 100,
        backgroundColor: 'transparent',
        alignItems: 'center',
        paddingVertical: 18,
    },
    secondaryActionText: { color: colors.status.successFg, fontWeight: '800', fontSize: 16 },
});
