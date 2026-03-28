import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Alert, TouchableOpacity, Animated, Easing } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { saveTransaction, getBalance, setBalance, isOfflineMode } from '../services/ledgerService';
import { syncSingleTransaction } from '../services/syncService';
import { broadcastTransaction as broadcastP2P, getP2PDeliveryReadiness } from '../services/p2pService';
import { generateUUID } from '../utils/uuid';
import AnimatedScreen from '../components/AnimatedScreen';
import AnimatedPressable from '../components/AnimatedPressable';
import * as Haptics from 'expo-haptics';
import colors from '../theme/colors';

const tryJsonParse = (value) => {
    if (typeof value !== 'string') {
        return null;
    }
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
};

const parseQrPayload = (rawData) => {
    if (typeof rawData !== 'string' || rawData.trim().length === 0) {
        return null;
    }

    const trimmed = rawData.trim();

    const directJson = tryJsonParse(trimmed);
    if (directJson) return directJson;

    try {
        const decoded = decodeURIComponent(trimmed);
        const decodedJson = tryJsonParse(decoded);
        if (decodedJson) return decodedJson;
    } catch {
        // ignore decode errors
    }

    try {
        const url = new URL(trimmed);
        const payloadParam =
            url.searchParams.get('payload') ||
            url.searchParams.get('data') ||
            url.searchParams.get('qr');

        if (payloadParam) {
            const payloadJson = tryJsonParse(payloadParam) || tryJsonParse(decodeURIComponent(payloadParam));
            if (payloadJson) return payloadJson;
        }
    } catch {
        // not a URL, ignore
    }

    const merchantMatch = trimmed.match(/merchant[_-]?id\s*[:=]\s*['\"]?([a-zA-Z0-9_-]+)['\"]?/i);
    const amountMatch = trimmed.match(/amount\s*[:=]\s*['\"]?([0-9]+(?:\.[0-9]+)?)['\"]?/i);
    const invoiceMatch = trimmed.match(/invoice[_-]?(?:id|ref)\s*[:=]\s*['\"]?([a-zA-Z0-9._-]+)['\"]?/i);

    if (merchantMatch && amountMatch) {
        return {
            merchant_id: merchantMatch[1],
            amount: Number(amountMatch[1]),
            invoice_id: invoiceMatch?.[1] || '',
        };
    }

    return null;
};

export default function ScanQRScreen({ navigation }) {
    const [permission, requestPermission] = useCameraPermissions();
    const [scanned, setScanned] = useState(false);
    const [paymentAnimVisible, setPaymentAnimVisible] = useState(false);
    const [paymentAnimAmount, setPaymentAnimAmount] = useState(0);
    const [paymentAnimReceiver, setPaymentAnimReceiver] = useState('');
    
    // Animation states
    const transferProgress = useState(new Animated.Value(0))[0];
    const receiverPulse = useState(new Animated.Value(1))[0];
    const scanLineAnim = useState(new Animated.Value(0))[0];
    const cornerPulse = useState(new Animated.Value(1))[0];
    const checkScale = useState(new Animated.Value(0))[0];

    useEffect(() => {
        if (!permission?.granted) {
            requestPermission();
        }

        // Loop scan beam animation
        Animated.loop(
            Animated.sequence([
                Animated.timing(scanLineAnim, {
                    toValue: 246, // Height of the box minus line height
                    duration: 1800,
                    easing: Easing.inOut(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.timing(scanLineAnim, {
                    toValue: 0,
                    duration: 1800,
                    easing: Easing.inOut(Easing.quad),
                    useNativeDriver: true,
                }),
            ])
        ).start();

        // Loop corner pulsing
        Animated.loop(
            Animated.sequence([
                Animated.timing(cornerPulse, {
                    toValue: 0.3,
                    duration: 1000,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(cornerPulse, {
                    toValue: 1,
                    duration: 1000,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ])
        ).start();
    }, [permission]);

    const playPaymentAnimation = (amount, receiver) =>
        new Promise((resolve) => {
            setPaymentAnimAmount(amount);
            setPaymentAnimReceiver(receiver);
            setPaymentAnimVisible(true);
            transferProgress.setValue(0);
            receiverPulse.setValue(1);
            checkScale.setValue(0);

            Animated.sequence([
                Animated.timing(transferProgress, {
                    toValue: 1,
                    duration: 950,
                    easing: Easing.out(Easing.cubic),
                    useNativeDriver: true,
                }),
                Animated.spring(checkScale, {
                    toValue: 1,
                    friction: 5,
                    tension: 80,
                    useNativeDriver: true,
                }),
            ]).start(() => {
                setTimeout(() => {
                    setPaymentAnimVisible(false);
                    resolve();
                }, 800);
            });
        });

    const handleBarCodeScanned = async ({ data }) => {
        if (scanned) return;
        setScanned(true);

        try {
            const rawText = typeof data === 'string' ? data : JSON.stringify(data);
            const payload = parseQrPayload(rawText);
            if (!payload) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                const preview = (rawText || '').replace(/\s+/g, ' ').slice(0, 140);
                Alert.alert('Invalid QR', `Scanned format not supported.\n\nData: ${preview || 'empty'}`);
                setScanned(false);
                return;
            }

            const merchantId = payload.merchant_id || payload.merchantId;
            const rawAmount = payload.amount ?? payload.data?.amount;
            const invoiceId = payload.invoice_id || payload.invoiceId || payload.data?.invoice_ref || '';
            const parsedAmount = Number(rawAmount);

            if (!merchantId || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                Alert.alert('Invalid QR', 'This QR code is not a valid PrahariPay payment.');
                setScanned(false);
                return;
            }

            const currentBalance = await getBalance();
            const offline = await isOfflineMode();
            const p2pReady = getP2PDeliveryReadiness();

            if (offline && !p2pReady.canDeliverNow) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                Alert.alert(
                    'Peer not reachable offline',
                    'No nearby PrahariPay peer is connected right now. Connect both phones and wait for peer discovery before sending offline.'
                );
                setScanned(false);
                return;
            }

            if (parsedAmount > currentBalance) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                Alert.alert('Insufficient Balance', `You need ₹${parsedAmount} but have ₹${currentBalance}`);
                setScanned(false);
                return;
            }

            // Valid QR parsed
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

            const senderId = (await AsyncStorage.getItem('user_id')) || 'user_001';

            const transaction = {
                transaction_id: generateUUID(),
                sender_id: senderId,
                receiver_id: merchantId,
                merchant_id: merchantId,
                invoice_id: invoiceId,
                amount: parsedAmount,
                timestamp: new Date().toISOString(),
                token_id: generateUUID(),
                signature: 'simulated_sig_' + Date.now(),
                propagated_to_peers: 0,
                synced: false,
            };

            // Debit locally
            await setBalance(currentBalance - parsedAmount);
            await saveTransaction(transaction);

            // Broadcast to nearby peers via P2P mesh (best-effort)
            try {
                await broadcastP2P(transaction);
            } catch (e) {
                console.warn('P2P broadcast failed (best-effort):', e?.message);
            }

            if (!offline) {
                // Online: sync immediately
                try {
                    await syncSingleTransaction(transaction);
                    await playPaymentAnimation(parsedAmount, merchantId);
                    Alert.alert(
                        '✅ Payment Sent',
                        `₹${parsedAmount} paid to ${merchantId}\nSynced immediately.`,
                        [{ text: 'OK', onPress: () => navigation.goBack() }]
                    );
                } catch (e) {
                    await playPaymentAnimation(parsedAmount, merchantId);
                    Alert.alert(
                        '⚠️ Payment Saved Locally',
                        `₹${parsedAmount} debited. Sync failed, will retry later.`,
                        [{ text: 'OK', onPress: () => navigation.goBack() }]
                    );
                }
            } else {
                await playPaymentAnimation(parsedAmount, merchantId);
                Alert.alert(
                    '📴 Offline Payment Stored',
                    `₹${parsedAmount} to ${merchantId}\nWill sync when online.`,
                    [{ text: 'OK', onPress: () => navigation.goBack() }]
                );
            }
        } catch (e) {
            Alert.alert('Error', `Could not parse QR code data.\n${e?.message || ''}`);
            setScanned(false);
        }
    };

    if (!permission?.granted) {
        return (
            <AnimatedScreen>
            <View style={styles.container}>
                <View style={styles.permissionCard}>
                    <Text style={styles.permissionTitle}>Camera Access Required</Text>
                    <Text style={styles.text}>Grant camera permission to scan merchant QR codes securely.</Text>
                    <AnimatedPressable style={styles.btn} onPress={requestPermission}>
                        <Text style={styles.btnText}>Grant Permission</Text>
                    </AnimatedPressable>
                </View>
            </View>
            </AnimatedScreen>
        );
    }

    return (
        <AnimatedScreen>
        <View style={styles.container}>
            <View style={styles.topPanel}>
                <Text style={styles.topTitle}>Scan to Pay</Text>
                <Text style={styles.topHint}>Align merchant QR within the frame</Text>
            </View>
            <CameraView
                style={styles.camera}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={scanned ? undefined : handleBarCodeScanned}
            />

            <View pointerEvents="none" style={styles.frameWrap}>
                <View style={styles.scanFrame}>
                    <Animated.View style={[styles.corner, styles.topLeft, { opacity: cornerPulse }]} />
                    <Animated.View style={[styles.corner, styles.topRight, { opacity: cornerPulse }]} />
                    <Animated.View style={[styles.corner, styles.bottomLeft, { opacity: cornerPulse }]} />
                    <Animated.View style={[styles.corner, styles.bottomRight, { opacity: cornerPulse }]} />
                    
                    <Animated.View 
                        style={[
                            styles.scanLine, 
                            { transform: [{ translateY: scanLineAnim }] }
                        ]} 
                    />
                </View>
            </View>

            <View style={styles.overlay}>
                <Text style={styles.hint}>{scanned ? 'Scan complete. Confirm and continue.' : 'Point camera at merchant QR code'}</Text>
                {scanned && (
                    <AnimatedPressable style={styles.btn} onPress={() => setScanned(false)}>
                        <Text style={styles.btnText}>Scan Again</Text>
                    </AnimatedPressable>
                )}
            </View>

            {paymentAnimVisible && (
                <View style={styles.paymentOverlay}>
                    <View style={styles.paymentCard}>
                        {/* Success spring checkmark is mounted but scales up at the end */}
                        <Animated.View style={[styles.successBadgeWrap, { transform: [{ scale: checkScale }] }]}>
                            <View style={styles.successBadge}>
                                <Text style={styles.successIcon}>✓</Text>
                            </View>
                        </Animated.View>

                        <Text style={styles.paymentTitle}>Processing Payment</Text>
                        <Text style={styles.paymentAmount}>₹{paymentAnimAmount}</Text>
                        <Text style={styles.paymentReceiver}>To: {paymentAnimReceiver}</Text>

                        <View style={styles.progressBarContainer}>
                            <Animated.View
                                style={[
                                    styles.progressBarFill,
                                    {
                                        transform: [
                                            {
                                                translateX: transferProgress.interpolate({
                                                    inputRange: [0, 1],
                                                    outputRange: [-240, 0], // assuming bar width 240
                                                }),
                                            },
                                        ],
                                    },
                                ]}
                            />
                        </View>
                    </View>
                </View>
            )}
        </View>
        </AnimatedScreen>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg.app },
    topPanel: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 2,
        paddingTop: 52,
        paddingBottom: 12,
        paddingHorizontal: 18,
        backgroundColor: colors.bg.overlaySoft,
    },
    topTitle: { color: colors.text.primary, fontWeight: '800', fontSize: 22 },
    topHint: { color: colors.text.secondary, marginTop: 4, fontSize: 12 },
    camera: { flex: 1 },
    frameWrap: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    scanFrame: {
        width: 250,
        height: 250,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderWidth: 1,
        borderColor: 'rgba(111,107,98,0.15)',
        overflow: 'hidden',
    },
    scanLine: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        height: 4,
        backgroundColor: colors.brand.primary,
        shadowColor: colors.brand.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.8,
        shadowRadius: 8,
        elevation: 8,
    },
    corner: {
        position: 'absolute',
        width: 28,
        height: 28,
        borderColor: colors.brand.primary,
        borderWidth: 4,
        zIndex: 10,
    },
    topLeft: { top: -2, left: -2, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 12 },
    topRight: { top: -2, right: -2, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 12 },
    bottomLeft: { bottom: -2, left: -2, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 12 },
    bottomRight: { bottom: -2, right: -2, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 12 },
    overlay: {
        position: 'absolute',
        bottom: 36,
        left: 0,
        right: 0,
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    hint: {
        color: colors.text.primary,
        fontSize: 14,
        marginBottom: 10,
        backgroundColor: '#fffaf2',
        borderWidth: 1,
        borderColor: colors.border.subtle,
        paddingHorizontal: 16,
        paddingVertical: 11,
        borderRadius: 999,
        textAlign: 'center',
    },
    permissionCard: {
        marginTop: 180,
        marginHorizontal: 20,
        borderRadius: 16,
        backgroundColor: colors.bg.card,
        borderWidth: 1,
        borderColor: colors.border.subtle,
        padding: 18,
    },
    permissionTitle: { color: colors.text.primary, fontWeight: '800', fontSize: 18, marginBottom: 8 },
    text: { color: colors.text.secondary, fontSize: 14, lineHeight: 20 },
    btn: { backgroundColor: colors.brand.primary, paddingHorizontal: 24, paddingVertical: 11, borderRadius: 12, marginTop: 10 },
    btnText: { color: colors.text.inverse, fontWeight: 'bold', fontSize: 14 },
    paymentOverlay: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        backgroundColor: colors.bg.overlayStrong,
        justifyContent: 'center',
        paddingHorizontal: 18,
    },
    paymentCard: {
        borderRadius: 24,
        backgroundColor: colors.bg.card,
        borderWidth: 1,
        borderColor: colors.border.subtle,
        padding: 32,
        alignItems: 'center',
        width: 300,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.1,
        shadowRadius: 20,
        elevation: 10,
    },
    paymentTitle: { color: colors.text.secondary, fontSize: 13, fontWeight: '700', marginTop: 16 },
    paymentAmount: { color: colors.brand.primary, fontSize: 40, fontWeight: '900', marginTop: 4 },
    paymentReceiver: { color: colors.text.primary, fontSize: 15, fontWeight: '600', marginTop: 4 },
    progressBarContainer: {
        width: 240,
        height: 6,
        backgroundColor: colors.border.strong,
        borderRadius: 999,
        marginTop: 24,
        overflow: 'hidden',
    },
    progressBarFill: {
        width: 240,
        height: '100%',
        backgroundColor: colors.brand.primary,
        borderRadius: 999,
        position: 'absolute',
        left: 0,
        top: 0,
    },
    successBadgeWrap: {
        position: 'absolute',
        top: -30,
        alignSelf: 'center',
        zIndex: 10,
    },
    successBadge: {
        width: 60,
        height: 60,
        borderRadius: 30,
        backgroundColor: colors.status.successBg,
        borderWidth: 3,
        borderColor: '#caebd7',
        alignItems: 'center',
        justifyContent: 'center',
    },
    successIcon: {
        color: colors.status.successFg,
        fontSize: 32,
        fontWeight: '900',
    },
});
