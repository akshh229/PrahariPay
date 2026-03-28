/**
 * PrahariPay Notification Service
 * Local push notifications for P2P-received transactions.
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// ─── Configuration ───────────────────────────────────────────────────

// Show notifications even when app is in foreground
Notifications.setNotificationHandler({
    handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
        shouldShowBanner: true,
        shouldShowList: true,
    }),
});

// ─── Setup ───────────────────────────────────────────────────────────

/**
 * Request notification permissions. Call once on app startup.
 * @returns {boolean} Whether permissions were granted
 */
export const initNotifications = async () => {
    try {
        const { status: existingStatus } = await Notifications.getPermissionsAsync();

        let grantedStatus = existingStatus;
        if (existingStatus !== 'granted') {
            const { status } = await Notifications.requestPermissionsAsync();
            grantedStatus = status;
        }

        if (grantedStatus !== 'granted') {
            console.warn('[Notifications] Permission not granted');
            return false;
        }

        // Always ensure Android channel exists before scheduling notifications.
        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('payments', {
                name: 'Payment Notifications',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#e56a00',
                sound: 'default',
            });
        }

        return true;
    } catch (error) {
        console.warn('[Notifications] Init failed:', error?.message);
        return false;
    }
};

// ─── Payment Notifications ───────────────────────────────────────────

/**
 * Show a local notification for an incoming P2P payment.
 *
 * @param {{ senderId: string, amount: number, transactionId: string }} params
 */
export const showPaymentNotification = async ({ senderId, amount, transactionId }) => {
    try {
        const ready = await initNotifications();
        if (!ready) {
            return;
        }

        await Notifications.scheduleNotificationAsync({
            content: {
                title: '💸 Offline Payment Received',
                body: `₹${amount} from ${senderId}`,
                subtitle: 'PrahariPay P2P',
                data: {
                    type: 'p2p_payment',
                    transactionId,
                    senderId,
                    amount,
                },
                sound: 'default',
                ...(Platform.OS === 'android' && { channelId: 'payments' }),
            },
            trigger: null, // Immediate
        });
    } catch (error) {
        console.warn('[Notifications] Failed to show payment notification:', error?.message);
    }
};

/**
 * Show a generic notification.
 *
 * @param {{ title: string, body: string, data?: object }} params
 */
export const showNotification = async ({ title, body, data = {} }) => {
    try {
        await Notifications.scheduleNotificationAsync({
            content: {
                title,
                body,
                data,
                sound: 'default',
                ...(Platform.OS === 'android' && { channelId: 'payments' }),
            },
            trigger: null,
        });
    } catch (error) {
        console.warn('[Notifications] Failed to show notification:', error?.message);
    }
};
