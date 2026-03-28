import React, { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, Animated, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { getTransactions } from '../services/ledgerService';
import { getStoreName } from '../services/storeNames';
import AnimatedScreen from '../components/AnimatedScreen';
import AnimatedPressable from '../components/AnimatedPressable';
import colors from '../theme/colors';

export default function LedgerScreen() {
    const [transactions, setTransactions] = useState([]);
    const [refreshing, setRefreshing] = useState(false);

    const loadData = async () => {
        const txs = await getTransactions();
        setTransactions([...txs].reverse());
    };

    useFocusEffect(
        useCallback(() => {
            loadData();

            const intervalId = setInterval(() => {
                loadData();
            }, 2000);

            return () => clearInterval(intervalId);
        }, [])
    );

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        await loadData();
        setRefreshing(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }, []);

    const getRiskColor = (classification) => {
        switch (classification) {
            case 'Valid': return colors.risk.valid;
            case 'Likely Honest Conflict': return colors.risk.honest;
            case 'Suspicious': return colors.risk.suspicious;
            case 'Likely Fraud': return colors.risk.fraud;
            default: return colors.risk.neutral;
        }
    };

    const renderItem = ({ item, index }) => {
        const isExpense = item.amount > 0;
        
        return (
            <AnimatedPressable style={styles.txCard} onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            }}>
                <View style={styles.txIconContainer}>
                    <Text style={styles.txIcon}>{isExpense ? '??' : '??'}</Text>
                </View>
                <View style={styles.txDetails}>
                    <Text style={styles.txMerchant}>{getStoreName(item.merchant_id || item.receiver_id)}</Text>
                    <Text style={styles.txTime}>
                        {new Date(item.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </Text>
                    {item.classification && (
                        <View style={styles.badgeWrap}>
                            <View style={[styles.badge, { backgroundColor: getRiskColor(item.classification) + '1A' }]}>
                                <Text style={[styles.badgeText, { color: getRiskColor(item.classification) }]}>
                                    {item.classification}
                                </Text>
                            </View>
                        </View>
                    )}
                </View>
                <View style={styles.txRight}>
                    <Text style={[styles.txAmount, { color: isExpense ? colors.text.primary : colors.status.successFg }]}>
                        {isExpense ? '-' : '+'}?{Math.abs(item.amount)}
                    </Text>
                    <View style={styles.syncStatusWrap}>
                        <View style={[styles.dot, { backgroundColor: item.synced ? colors.risk.valid : colors.risk.honest }]} />
                        <Text style={styles.syncStatusText}>{item.synced ? 'Synced' : 'Pending'}</Text>
                    </View>
                </View>
            </AnimatedPressable>
        );
    };

    return (
        <AnimatedScreen style={styles.wrapper}>
            <View style={styles.header}>
                <Text style={styles.title}>Ledger</Text>
                <Text style={styles.subtitle}>Your transaction history</Text>
            </View>

            <View style={styles.summaryContainer}>
                <View style={styles.summaryCard}>
                    <Text style={styles.summaryLabel}>Total Tx</Text>
                    <Text style={styles.summaryValue}>{transactions.length}</Text>
                </View>
                <View style={styles.summaryCard}>
                    <Text style={styles.summaryLabel}>Pending</Text>
                    <Text style={[styles.summaryValue, { color: colors.risk.honest }]}>
                        {transactions.filter((tx) => !tx.synced).length}        
                    </Text>
                </View>
            </View>

            <View style={styles.listContainer}>
                {transactions.length === 0 ? (
                    <View style={styles.emptyCard}>
                        <View style={styles.emptyIconWrap}>
                            <Text style={styles.emptyIcon}>??</Text>
                        </View>
                        <Text style={styles.emptyTitle}>No History</Text>  
                        <Text style={styles.empty}>Your local ledger entries will appear here after your first offline or online payment.</Text>
                    </View>
                ) : (
                    <FlatList
                        data={transactions}
                        keyExtractor={(item) => item.transaction_id}
                        renderItem={renderItem}
                        contentContainerStyle={styles.listContent}
                        showsVerticalScrollIndicator={false}
                        refreshControl={
                            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand.primary} />
                        }
                    />
                )}
            </View>
        </AnimatedScreen>
    );
}

const styles = StyleSheet.create({
    wrapper: { flex: 1, backgroundColor: colors.bg.app },
    header: { paddingHorizontal: 24, paddingTop: 52, paddingBottom: 16 },
    title: { fontSize: 32, fontWeight: '800', color: colors.text.primary, marginBottom: 4 },
    subtitle: { color: colors.text.secondary, fontSize: 14, fontWeight: '500' }, 
    summaryContainer: {
        flexDirection: 'row',
        paddingHorizontal: 24,
        marginBottom: 24,
        gap: 12,
    },
    summaryCard: {
        flex: 1,
        backgroundColor: colors.bg.card,
        borderRadius: 20,
        paddingVertical: 16,
        paddingHorizontal: 16,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.03,
        shadowRadius: 8,
        elevation: 2,
    },
    summaryLabel: { color: colors.text.secondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    summaryValue: { color: colors.text.primary, fontSize: 24, fontWeight: '900', marginTop: 8 },
    listContainer: {
        flex: 1,
        backgroundColor: colors.bg.card,
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.05,
        shadowRadius: 12,
        elevation: 5,
        paddingTop: 16,
        overflow: 'hidden',
    },
    listContent: { paddingBottom: 40, paddingHorizontal: 20, paddingTop: 8 },
    emptyCard: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
        marginTop: 40,
    },
    emptyIconWrap: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: colors.bg.muted,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    emptyIcon: { fontSize: 32 },
    emptyTitle: { color: colors.text.primary, fontWeight: '800', fontSize: 20, marginBottom: 8 },
    empty: { color: colors.text.secondary, lineHeight: 22, textAlign: 'center', fontSize: 14 },
    txCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.bg.card,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderBottomColor: colors.border.subtle,
    },
    txIconContainer: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: colors.bg.muted,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 16,
    },
    txIcon: { fontSize: 20 },
    txDetails: { flex: 1, justifyContent: 'center' },
    txMerchant: { color: colors.text.primary, fontSize: 16, fontWeight: '700', marginBottom: 4 },
    txTime: { color: colors.text.secondary, fontSize: 12, fontWeight: '500' },       
    badgeWrap: { flexDirection: 'row', marginTop: 6 },
    badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },      
    badgeText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
    txRight: { alignItems: 'flex-end', justifyContent: 'center' },
    txAmount: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
    syncStatusWrap: { flexDirection: 'row', alignItems: 'center' },
    dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
    syncStatusText: { color: colors.text.secondary, fontSize: 11, fontWeight: '600' }
});
