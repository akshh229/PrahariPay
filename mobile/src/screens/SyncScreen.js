import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Animated, Easing, Modal } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { getTransactions, updateTransactions } from '../services/ledgerService'; 
import { getSyncErrorMessage, syncTransactions } from '../services/syncService';
import { broadcastP2PReceivedToBackend } from '../services/gossip';
import { getP2PStatus } from '../services/p2pService';
import { API_BASE_URL } from '../services/apiConfig';
import AnimatedScreen from '../components/AnimatedScreen';
import AnimatedPressable from '../components/AnimatedPressable';
import colors from '../theme/colors';

const appOwnership = Constants?.appOwnership || Constants?.executionEnvironment;
const isExpoGo = appOwnership === 'expo' || appOwnership === 'storeClient';

export default function SyncScreen({ navigation }) {
    const [syncing, setSyncing] = useState(false);
    const [pendingCount, setPendingCount] = useState(0);
    const [currentUserId, setCurrentUserId] = useState('unknown');
    const [p2pStatus, setP2PStatus] = useState({ active: false, nearbyPeers: 0, stats: {} });
    
    // UI states
    const [syncFeedback, setSyncFeedback] = useState(null); // { type: 'success' | 'empty' | 'error', message: '' }
    const successScale = useState(new Animated.Value(0))[0];

    useEffect(() => {
        const loadPending = async () => {
            const allTx = await getTransactions();
            setPendingCount(allTx.filter((tx) => !tx.synced).length);
        };
        const loadUser = async () => {
            const uid = await AsyncStorage.getItem('user_id');
            setCurrentUserId(uid || 'unknown');
        };
        loadPending();
        loadUser();
        setP2PStatus(getP2PStatus());
    }, []);

    const showFullFeedback = (type, message) => {
        setSyncFeedback({ type, message });
        Haptics.notificationAsync(
            type === 'success' ? Haptics.NotificationFeedbackType.Success :
            type === 'error' ? Haptics.NotificationFeedbackType.Error :
            Haptics.NotificationFeedbackType.Warning
        );
        successScale.setValue(0);
        Animated.spring(successScale, {
            toValue: 1,
            friction: 6,
            tension: 50,
            useNativeDriver: true,
        }).start();
    };

    const closeFeedback = () => {
        setSyncFeedback(null);
    };

    const runSyncBatch = async (transactions, opts = { announceEmpty: true }) => {
        if (!transactions || transactions.length === 0) {
            if (opts.announceEmpty) {
                showFullFeedback('empty', 'Everything is up to date.');
            }
            return;
        }

        const response = await syncTransactions(transactions);
        if (response && response.results) {
            const updatesByTxId = {};
            for (const result of response.results) {
                updatesByTxId[result.transaction_id] = {
                    synced: true,
                    risk_score: result.risk_score,
                    classification: result.classification,
                };
            }

            const updatedLedger = await updateTransactions(updatesByTxId);
            setPendingCount(updatedLedger.filter((tx) => !tx.synced).length);

            const p2pTxs = transactions.filter((tx) => tx.received_via_p2p);    
            if (p2pTxs.length > 0) {
                await broadcastP2PReceivedToBackend(p2pTxs);
            }

            showFullFeedback('success', `${response.results.length} transactions synced successfully.`);
        }
    };

    const handleResyncRecent = async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setSyncFeedback(null);
        setSyncing(true);
        try {
            const allTx = await getTransactions();
            const recent = [...allTx]
                .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                .slice(0, 50);

            await runSyncBatch(recent, { announceEmpty: true });
        } catch (e) {
            showFullFeedback('error', getSyncErrorMessage(e));
        }
        setSyncing(false);
    };

    const handleSync = async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        setSyncing(true);
        try {
            const allTx = await getTransactions();
            const unsynced = allTx.filter((tx) => !tx.synced);

            if (unsynced.length === 0) {
                showFullFeedback('empty', 'No offline transactions left to sync.');
                setSyncing(false);
                return;
            }

            await runSyncBatch(unsynced, { announceEmpty: false });
        } catch (e) {
            showFullFeedback('error', getSyncErrorMessage(e));
        }
        setSyncing(false);
    };

    return (
        <AnimatedScreen style={styles.wrapper}>
            <View style={styles.header}>
                <Text style={styles.title}>Network Sync</Text>
                <Text style={styles.subtitle}>Securely settle offline transactions</Text>
            </View>

            {isExpoGo && (
                <View style={styles.p2pNotice}>
                    <Text style={styles.p2pNoticeTitle}>P2P mesh unavailable on Expo Go</Text>
                    <Text style={styles.p2pNoticeText}>
                        Offline Bluetooth mesh sync requires a development build or production app.
                    </Text>
                </View>
            )}

            <View style={styles.content}>
                <View style={styles.statusCard}>
                    <View style={[styles.statusIconWrap, pendingCount > 0 ? styles.statusWarning : styles.statusSuccess]}>
                        <Text style={styles.statusIcon}>{pendingCount > 0 ? '\u21BB' : '\u2713'}</Text>
                    </View>
                    <Text style={styles.statusCount}>{pendingCount}</Text>
                    <Text style={styles.statusLabel}>Pending Sync</Text>
                    
                    {pendingCount > 0 && (
                        <Text style={styles.statusHelper}>
                            Connect to the internet and sync to settle these transactions on the main node.
                        </Text>
                    )}
                </View>

                <AnimatedPressable 
                    style={[styles.syncBtn, syncing && styles.syncBtnDisabled]} 
                    onPress={handleSync}
                    disabled={syncing}
                >
                    {syncing ? (
                        <ActivityIndicator color={colors.text.inverse} size="small" />
                    ) : (
                        <Text style={styles.syncBtnText}>Sync Now</Text>
                    )}
                </AnimatedPressable>

                <AnimatedPressable style={styles.resyncBtn} onPress={handleResyncRecent}>
                    <Text style={styles.resyncBtnText}>Verify Recent (Online)</Text>
                </AnimatedPressable>
            </View>

            <Modal visible={!!syncFeedback} transparent animationType="fade">
                <View style={styles.feedbackOverlay}>
                    <Animated.View style={[styles.feedbackCard, { transform: [{ scale: successScale }] }]}>
                        <View style={[
                            styles.feedbackIconWrap, 
                            syncFeedback?.type === 'success' && { backgroundColor: colors.status.successFg },
                            syncFeedback?.type === 'error' && { backgroundColor: colors.status.dangerFg },
                            syncFeedback?.type === 'empty' && { backgroundColor: colors.status.infoFg },
                        ]}>
                            <Text style={styles.feedbackIcon}>
                                {syncFeedback?.type === 'success'
                                    ? '\u2713'
                                    : syncFeedback?.type === 'error'
                                        ? '!'
                                        : 'i'}
                            </Text>
                        </View>
                        <Text style={styles.feedbackTitle}>
                            {syncFeedback?.type === 'success' ? 'Sync Complete' : syncFeedback?.type === 'error' ? 'Sync Failed' : 'All Set'}
                        </Text>
                        <Text style={styles.feedbackMsg}>{syncFeedback?.message}</Text>
                        
                        <AnimatedPressable style={styles.feedbackBtn} onPress={closeFeedback}>
                            <Text style={styles.feedbackBtnText}>Got it</Text>
                        </AnimatedPressable>
                    </Animated.View>
                </View>
            </Modal>
        </AnimatedScreen>
    );
}

const styles = StyleSheet.create({
    wrapper: { flex: 1, backgroundColor: colors.bg.app },
    header: { paddingHorizontal: 24, paddingTop: 52, paddingBottom: 16 },
    title: { fontSize: 32, fontWeight: '800', color: colors.text.primary, marginBottom: 4 },
    subtitle: { color: colors.text.secondary, fontSize: 14, fontWeight: '500' },
    p2pNotice: {
        marginHorizontal: 24,
        backgroundColor: colors.status.warningBg,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderWidth: 1,
        borderColor: '#f2d299',
    },
    p2pNoticeTitle: {
        color: '#8a4b00',
        fontSize: 13,
        fontWeight: '800',
        marginBottom: 4,
    },
    p2pNoticeText: {
        color: '#8a4b00',
        fontSize: 12,
        lineHeight: 18,
        fontWeight: '600',
    },
    content: { flex: 1, paddingHorizontal: 24, justifyContent: 'center' },
    statusCard: {
        backgroundColor: colors.bg.card,
        borderRadius: 30,
        padding: 40,
        alignItems: 'center',
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.05,
        shadowRadius: 20,
        elevation: 6,
        marginBottom: 40,
    },
    statusIconWrap: {
        width: 80,
        height: 80,
        borderRadius: 40,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    statusSuccess: { backgroundColor: colors.status.successBg },
    statusWarning: { backgroundColor: colors.status.warningBg },
    statusIcon: { fontSize: 36 },
    statusCount: { fontSize: 64, fontWeight: '900', color: colors.text.primary, lineHeight: 70 },
    statusLabel: { fontSize: 16, fontWeight: '700', color: colors.text.secondary, textTransform: 'uppercase', letterSpacing: 1 },
    statusHelper: { textAlign: 'center', color: colors.text.secondary, marginTop: 16, fontSize: 13, lineHeight: 20 },
    syncBtn: {
        backgroundColor: colors.brand.primary,
        borderRadius: 16,
        paddingVertical: 18,
        alignItems: 'center',
        shadowColor: colors.brand.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 5,
        marginBottom: 16,
    },
    syncBtnDisabled: { opacity: 0.6 },
    syncBtnText: { color: colors.text.inverse, fontSize: 18, fontWeight: '800' },
    resyncBtn: {
        backgroundColor: 'transparent',
        borderRadius: 16,
        paddingVertical: 16,
        alignItems: 'center',
        borderWidth: 2,
        borderColor: colors.border.strong,
    },
    resyncBtnText: { color: colors.text.primary, fontSize: 16, fontWeight: '700' },
    
    // Feedback Modal Styles
    feedbackOverlay: {
        flex: 1,
        backgroundColor: colors.bg.overlayStrong,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
    },
    feedbackCard: {
        backgroundColor: colors.bg.card,
        borderRadius: 30,
        padding: 32,
        width: '100%',
        alignItems: 'center',
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.2,
        shadowRadius: 20,
        elevation: 10,
    },
    feedbackIconWrap: {
        width: 70,
        height: 70,
        borderRadius: 35,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    feedbackIcon: { color: colors.text.inverse, fontSize: 32, fontWeight: 'bold' },
    feedbackTitle: { fontSize: 24, fontWeight: '800', color: colors.text.primary, marginBottom: 10 },
    feedbackMsg: { fontSize: 16, color: colors.text.secondary, textAlign: 'center', marginBottom: 30, lineHeight: 22 },
    feedbackBtn: {
        backgroundColor: colors.bg.muted,
        borderRadius: 14,
        width: '100%',
        paddingVertical: 16,
        alignItems: 'center',
    },
    feedbackBtnText: { color: colors.text.primary, fontSize: 16, fontWeight: '800' },
});
