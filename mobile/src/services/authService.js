import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, API_TIMEOUT_MS } from './apiConfig';
import { reconcileServerBalance } from './ledgerService';

const authClient = axios.create({
    baseURL: API_BASE_URL,
    timeout: API_TIMEOUT_MS,
});

export const getAuthErrorMessage = (error, fallbackMessage) => {
    if (!error) {
        return fallbackMessage;
    }

    if (axios.isAxiosError(error)) {
        const rawMessage = String(error.message || '');
        const lowerMessage = rawMessage.toLowerCase();

        // Android blocks plain HTTP by default unless cleartext is explicitly allowed.
        if (lowerMessage.includes('cleartext') || lowerMessage.includes('err_cleartext_not_permitted')) {
            return 'Android blocked HTTP traffic (cleartext). Ensure android:usesCleartextTraffic="true" is set in AndroidManifest.xml and rebuild the dev app, or use HTTPS.';
        }

        if (error.code === 'ECONNABORTED') {
            return 'Request timed out. Check backend/network and try again.';
        }

        if (!error.response) {
            const code = error.code ? ` code=${error.code}.` : '';
            const message = rawMessage ? ` message=${rawMessage}.` : '';
            return `Cannot reach backend at ${API_BASE_URL}.${code}${message} Ensure backend is running, phone and laptop are on the same LAN, and Windows firewall allows inbound on port 8000.`;
        }

        const detail = error.response.data?.detail;

        if (Array.isArray(detail) && detail.length > 0) {
            const firstDetail = detail[0];
            if (typeof firstDetail?.msg === 'string' && firstDetail.msg.trim().length > 0) {
                return firstDetail.msg;
            }
        }

        if (typeof detail === 'string' && detail.trim().length > 0) {
            return detail;
        }
    }

    return fallbackMessage;
};

export const loginUser = async (username, password) => {
    const response = await authClient.post('/auth/login', { username, password });
    await AsyncStorage.setItem('access_token', response.data.access_token);
    await AsyncStorage.setItem('refresh_token', response.data.refresh_token);
    await AsyncStorage.setItem('user_id', response.data.user_id);
    await AsyncStorage.setItem('username', response.data.username);

    try {
        const profile = await authClient.get('/auth/profile', {
            headers: { Authorization: `Bearer ${response.data.access_token}` },
        });
        if (typeof profile?.data?.balance === 'number') {
            await reconcileServerBalance(response.data.user_id, profile.data.balance);
        }
    } catch {
        // keep login successful even if profile refresh fails
    }

    return response.data;
};

export const registerUser = async (username, password, isMerchant = true) => {
    const response = await authClient.post('/auth/register', {
        username,
        password,
        is_merchant: isMerchant,
    });
    return response.data;
};

export const logoutUser = async () => {
    await AsyncStorage.multiRemove(['access_token', 'refresh_token', 'user_id', 'username']);
};

export const getCurrentUsername = async () => {
    return AsyncStorage.getItem('username');
};



let refreshInFlight;
export async function accessTokenFor(accountId, forceRefresh = false) {
    const values = Object.fromEntries(await AsyncStorage.multiGet(['user_id', 'access_token', 'refresh_token']));
    if (values.user_id !== accountId || !values.refresh_token) throw new Error('Sign in to continue');
    if (values.access_token && !forceRefresh) return values.access_token;
    if (refreshInFlight?.refreshToken === values.refresh_token) return refreshInFlight.promise;

    const request = {
        refreshToken: values.refresh_token,
        promise: authClient.post('/auth/refresh', { refresh_token: values.refresh_token }).then(async ({ data }) => {
            const stored = await AsyncStorage.getItem('refresh_token');
            if (stored !== values.refresh_token || data.user_id !== accountId) throw new Error('Account changed');
            await AsyncStorage.multiSet([['access_token', data.access_token], ['refresh_token', data.refresh_token]]);
            return data.access_token;
        }),
    };
    refreshInFlight = request;
    try {
        return await request.promise;
    } finally {
        if (refreshInFlight === request) refreshInFlight = undefined;
    }
}
