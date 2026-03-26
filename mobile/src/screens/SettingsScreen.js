import React, { useEffect, useState } from 'react';
import {
    Alert,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import AnimatedScreen from '../components/AnimatedScreen';
import AnimatedPressable from '../components/AnimatedPressable';
import { getP2PStatus, initP2P, stopP2P, loadPersistedStats } from '../services/p2pService';
import colors from '../theme/colors';

export default function SettingsScreen({ navigation }) {
    const [username, setUsername] = useState('Merchant');
    const [offline, setOffline] = useState(true);
    const [aiGuard, setAiGuard] = useState(true);
    const [notifications, setNotifications] = useState(true);
    const [p2pEnabled, setP2pEnabled] = useState(false);
    const [p2pStats, setP2pStats] = useState({ messagesSent: 0, messagesReceived: 0, nearbyPeers: 0 });

    useEffect(() => {
        const load = async () => {
            const storedName = await AsyncStorage.getItem('username');
            if (storedName) setUsername(storedName);

            // Load P2P status
            const status = getP2PStatus();
            setP2pEnabled(status.active);
            setP2pStats({
                messagesSent: status.stats.messagesSent,
                messagesReceived: status.stats.messagesReceived,
                nearbyPeers: status.nearbyPeers,
            });
            await loadPersistedStats();
        };
        load();
    }, []);

    const handleLogout = async () => {
        await stopP2P();
        await AsyncStorage.multiRemove(['access_token', 'refresh_token', 'user_id', 'username']);
        navigation.replace('Login');
    };

    const handleP2PToggle = async (val) => {
        if (val) {
            const userId = await AsyncStorage.getItem('user_id');
            if (userId) {
                await initP2P(userId);
                setP2pEnabled(true);
            }
        } else {
            await stopP2P();
            setP2pEnabled(false);
        }
    };

    return (
        <AnimatedScreen>
        <ScrollView style={styles.container} contentContainerStyle={styles.content}>
            <Text style={styles.title}>Settings & Security</Text>
            <Text style={styles.subtitle}>Manage app controls and account safety</Text>

            <View style={styles.profileCard}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{username.slice(0, 2).toUpperCase()}</Text></View>
                <View>
                    <Text style={styles.profileName}>{username}</Text>
                    <Text style={styles.profileMeta}>Trust score: 98 • Guardian verified</Text>
                </View>
            </View>

            <View style={styles.card}>
                <Text style={styles.cardTitle}>Security Controls</Text>
                <SettingToggle label="Offline transacting" value={offline} onChange={setOffline} />
                <SettingToggle label="AI fraud guard" value={aiGuard} onChange={setAiGuard} />
                <SettingToggle label="Notifications" value={notifications} onChange={setNotifications} isLast />
            </View>

            <View style={styles.card}>
                <Text style={styles.cardTitle}>Quick Actions</Text>
                <AnimatedPressable style={styles.actionButton} onPress={() => Alert.alert('Coming soon', 'Key rotation flow will be added next part.')}>
                    <Text style={styles.actionText}>Rotate Keys</Text>
                </AnimatedPressable>
                <AnimatedPressable style={styles.actionButton} onPress={() => navigation.navigate('Sync')}>
                    <Text style={styles.actionText}>Open Sync Center</Text>
                </AnimatedPressable>
            </View>

            <View style={styles.card}>
                <Text style={styles.cardTitle}>P2P Mesh Network</Text>
                <SettingToggle label="Enable P2P sync" value={p2pEnabled} onChange={handleP2PToggle} />
                <View style={styles.p2pStatsRow}>
                    <View style={styles.p2pStat}>
                        <Text style={styles.p2pStatValue}>{p2pStats.nearbyPeers}</Text>
                        <Text style={styles.p2pStatLabel}>Nearby</Text>
                    </View>
                    <View style={styles.p2pStat}>
                        <Text style={styles.p2pStatValue}>{p2pStats.messagesSent}</Text>
                        <Text style={styles.p2pStatLabel}>Sent</Text>
                    </View>
                    <View style={styles.p2pStat}>
                        <Text style={styles.p2pStatValue}>{p2pStats.messagesReceived}</Text>
                        <Text style={styles.p2pStatLabel}>Received</Text>
                    </View>
                </View>
            </View>

            <AnimatedPressable style={styles.logoutButton} onPress={handleLogout}>
                <Text style={styles.logoutText}>Log Out</Text>
            </AnimatedPressable>
        </ScrollView>
        </AnimatedScreen>
    );
}

function SettingToggle({ label, value, onChange, isLast = false }) {
    return (
        <View style={[styles.toggleRow, isLast && styles.toggleRowLast]}>
            <Text style={styles.toggleLabel}>{label}</Text>
            <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ false: colors.border.strong, true: colors.brand.primary }}
                thumbColor={colors.text.inverse}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg.app },
    content: { padding: 20, paddingTop: 50, paddingBottom: 30 },
    title: { color: colors.text.primary, fontSize: 26, fontWeight: '800' },
    subtitle: { color: colors.text.secondary, marginTop: 4, marginBottom: 16 },
    profileCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: colors.bg.card,
        borderRadius: 16,
        borderColor: colors.border.subtle,
        borderWidth: 1,
        padding: 14,
        marginBottom: 12,
    },
    avatar: {
        width: 46,
        height: 46,
        borderRadius: 14,
        backgroundColor: colors.brand.primary,
        justifyContent: 'center',
        alignItems: 'center',
    },
    avatarText: { color: colors.text.inverse, fontWeight: '900' },
    profileName: { color: colors.text.primary, fontSize: 16, fontWeight: '700' },
    profileMeta: { color: colors.text.secondary, fontSize: 11, marginTop: 2 },
    card: {
        backgroundColor: colors.bg.card,
        borderRadius: 14,
        borderColor: colors.border.subtle,
        borderWidth: 1,
        padding: 14,
        marginBottom: 12,
    },
    cardTitle: { color: colors.text.primary, fontWeight: '700', marginBottom: 10 },
    toggleRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomColor: colors.border.subtle,
        borderBottomWidth: 1,
    },
    toggleRowLast: {
        borderBottomWidth: 0,
        paddingBottom: 0,
    },
    toggleLabel: { color: colors.text.secondary, fontSize: 13, fontWeight: '600' },
    actionButton: {
        borderRadius: 10,
        borderColor: colors.border.subtle,
        borderWidth: 1,
        backgroundColor: colors.bg.muted,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 8,
    },
    actionText: { color: colors.text.primary, fontSize: 13, fontWeight: '600' },
    logoutButton: {
        backgroundColor: colors.status.dangerFg,
        borderRadius: 12,
        alignItems: 'center',
        paddingVertical: 12,
        marginTop: 8,
    },
    logoutText: { color: colors.text.inverse, fontWeight: '800' },
    p2pStatsRow: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        marginTop: 10,
        paddingTop: 10,
        borderTopWidth: 1,
        borderTopColor: colors.border.subtle,
    },
    p2pStat: { alignItems: 'center' },
    p2pStatValue: { color: colors.brand.primary, fontSize: 20, fontWeight: '800' },
    p2pStatLabel: { color: colors.text.muted, fontSize: 10, fontWeight: '600', marginTop: 2 },
});
