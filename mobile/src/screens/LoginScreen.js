import React, { useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { getAuthErrorMessage, loginUser } from '../services/authService';
import { API_BASE_URL } from '../services/apiConfig';
import AnimatedScreen from '../components/AnimatedScreen';
import AnimatedPressable from '../components/AnimatedPressable';
import colors from '../theme/colors';

export default function LoginScreen({ navigation }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);

    const handleLogin = async () => {
        const normalizedUsername = username.trim();

        if (!normalizedUsername || !password) {
            Alert.alert('Missing fields', 'Please enter username and password.');
            return;
        }

        setLoading(true);
        try {
            await loginUser(normalizedUsername, password);

            navigation.replace('Main');
        } catch (error) {
            Alert.alert('Login failed', getAuthErrorMessage(error, 'Unable to login'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <AnimatedScreen>
        <View style={styles.container}>
            <View style={styles.heroBackdrop}>
                <View style={styles.heroGlowLarge} />
                <View style={styles.heroGlowSmall} />

                <View style={[styles.walletCard, styles.walletCardBack]}>
                    <View style={styles.currencyPill}>
                        <Text style={styles.currencyPillText}>INR</Text>
                    </View>
                    <Text style={styles.walletLabel}>YOUR BALANCE</Text>
                    <Text style={styles.walletBalance}>₹1,02,601</Text>
                    <Text style={styles.walletSubLabel}>ACCOUNT NUMBER</Text>
                    <Text style={styles.walletSubValue}>••••• •890</Text>
                </View>


            </View>

            <View style={styles.header}>
                <Text style={styles.logo}>🛡</Text>
                <Text style={styles.title}>PrahariPay</Text>
                <Text style={styles.subtitle}>Secure Offline-First Payments</Text>
                <Text style={styles.debugText}>Backend: {API_BASE_URL}</Text>
            </View>

            <View style={styles.card}>
                <Text style={styles.cardTitle}>Welcome Back</Text>
                <Text style={styles.cardText}>Sign in to your merchant wallet</Text>

                <TextInput
                    value={username}
                    onChangeText={setUsername}
                    placeholder="Username"
                    placeholderTextColor={colors.text.muted}
                    autoCapitalize="none"
                    style={styles.input}
                />
                <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Password"
                    placeholderTextColor={colors.text.muted}
                    secureTextEntry
                    style={styles.input}
                />

                <AnimatedPressable
                    style={[styles.loginButton, loading && styles.disabledButton]}
                    onPress={handleLogin}
                    disabled={loading}
                >
                    {loading ? <ActivityIndicator color={colors.text.inverse} /> : <Text style={styles.loginText}>Authenticate</Text>}
                </AnimatedPressable>

                <TouchableOpacity onPress={() => navigation.navigate('Register')}>
                    <Text style={styles.link}>New user? Create account</Text>
                </TouchableOpacity>
            </View>
        </View>
        </AnimatedScreen>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.bg.app,
        paddingHorizontal: 20,
        justifyContent: 'center',
    },
    heroBackdrop: {
        position: 'absolute',
        width: 320,
        height: 270,
        borderRadius: 36,
        top: 72,
        alignSelf: 'center',
        overflow: 'hidden',
        backgroundColor: colors.brand.primary,
    },
    heroGlowLarge: {
        position: 'absolute',
        width: 280,
        height: 220,
        borderRadius: 140,
        backgroundColor: 'rgba(255, 213, 164, 0.45)',
        top: -18,
        left: -54,
    },
    heroGlowSmall: {
        position: 'absolute',
        width: 230,
        height: 190,
        borderRadius: 115,
        backgroundColor: 'rgba(126, 48, 10, 0.35)',
        bottom: -26,
        right: -58,
    },
    walletCard: {
        position: 'absolute',
        width: 210,
        borderRadius: 18,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)',
    },
    walletCardBack: {
        left: 55,
        top: 44,
        backgroundColor: 'rgba(60, 28, 10, 0.45)',
        transform: [{ rotate: '-3deg' }],
    },
    currencyPill: {
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.25)',
        backgroundColor: 'rgba(255,255,255,0.14)',
        marginBottom: 8,
    },
    currencyPillText: {
        color: 'rgba(255,255,255,0.9)',
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.4,
    },
    walletLabel: {
        color: 'rgba(255,255,255,0.65)',
        fontSize: 9,
        letterSpacing: 1,
        fontWeight: '700',
    },
    walletBalance: {
        color: colors.text.inverse,
        fontSize: 26,
        fontWeight: '800',
        marginTop: 2,
    },
    walletSubLabel: {
        color: 'rgba(255,255,255,0.58)',
        fontSize: 8,
        letterSpacing: 1,
        fontWeight: '700',
        marginTop: 8,
    },
    walletSubValue: {
        color: 'rgba(255,255,255,0.86)',
        fontSize: 11,
        marginTop: 2,
    },
    header: {
        alignItems: 'center',
        marginBottom: 28,
        marginTop: 20,
    },
    logo: {
        fontSize: 56,
        marginBottom: 8,
    },
    title: {
        fontSize: 30,
        fontWeight: '800',
        color: colors.text.primary,
    },
    subtitle: {
        marginTop: 6,
        color: colors.text.secondary,
        fontSize: 13,
    },
    debugText: {
        marginTop: 8,
        color: colors.text.muted,
        fontSize: 11,
        textAlign: 'center',
    },
    card: {
        backgroundColor: colors.bg.card,
        borderWidth: 1,
        borderColor: colors.border.subtle,
        borderRadius: 18,
        padding: 22,
    },
    cardTitle: {
        color: colors.text.primary,
        fontWeight: '700',
        fontSize: 20,
    },
    cardText: {
        marginTop: 4,
        color: colors.text.secondary,
        fontSize: 12,
        marginBottom: 14,
    },
    input: {
        backgroundColor: colors.bg.muted,
        borderColor: colors.border.subtle,
        borderWidth: 1,
        borderRadius: 12,
        color: colors.text.primary,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 10,
    },
    loginButton: {
        backgroundColor: colors.brand.primary,
        borderRadius: 12,
        paddingVertical: 13,
        alignItems: 'center',
        marginTop: 2,
    },
    disabledButton: {
        opacity: 0.6,
    },
    loginText: {
        color: colors.text.inverse,
        fontWeight: '800',
        fontSize: 14,
    },
    link: {
        marginTop: 12,
        color: colors.brand.primary,
        textAlign: 'center',
        fontSize: 12,
        fontWeight: '600',
    },
});
