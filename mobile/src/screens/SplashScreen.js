import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import colors from '../theme/colors';

export default function SplashScreen({ navigation }) {
    const fadeAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        let active = true;
        const intro = Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 1500,
            useNativeDriver: true,
        });
        intro.start(async ({ finished }) => {
            if (!finished) return;
            const session = Object.fromEntries(await AsyncStorage.multiGet(['user_id', 'refresh_token']).catch(() => []));
            if (active) navigation.replace(session.user_id && session.refresh_token ? 'Main' : 'Login');
        });
        return () => {
            active = false;
            intro.stop();
        };
    }, [fadeAnim, navigation]);

    return (
        <View style={styles.container}>
            <Animated.View style={{ opacity: fadeAnim, alignItems: 'center' }}>
                <Text style={styles.shield}>🛡</Text>
                <Text style={styles.title}>PrahariPay</Text>
                <Text style={styles.subtitle}>Your Intelligent Payment Guardian</Text>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: colors.bg.app,
    },
    shield: { fontSize: 64, marginBottom: 16 },
    title: { fontSize: 32, fontWeight: 'bold', color: colors.brand.primary },
    subtitle: { fontSize: 14, color: colors.text.secondary, marginTop: 8 },
});
