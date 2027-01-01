import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, API_TIMEOUT_MS } from './apiConfig';
import { accessTokenFor } from './authService';
import { getTransactions, saveTransaction, updateTransactions } from './ledgerService';

const payments = axios.create({ baseURL: API_BASE_URL, timeout: API_TIMEOUT_MS });

export async function submitOnlinePayment(transaction) {
    const accountId = await AsyncStorage.getItem('user_id');
    if (!accountId || accountId !== transaction.sender_id) throw new Error('Sign in to send payments');
    const pending = (await getTransactions()).find(tx =>
        tx.status === 'pending_online' && tx.sender_id === accountId &&
        tx.receiver_id === transaction.receiver_id && tx.amount === transaction.amount &&
        (tx.invoice_id || '') === (transaction.invoice_id || '')
    );
    transaction = pending ?? transaction;
    await saveTransaction({ ...transaction, status: 'pending_online', synced: false }, accountId);
    const token = await accessTokenFor(accountId);
    const payload = {
        transaction_id: transaction.transaction_id,
        receiver_id: transaction.receiver_id,
        amount: transaction.amount,
        invoice_id: transaction.invoice_id,
    };
    try {
        const send = accessToken => payments.post('/payments', payload, { headers: { Authorization: `Bearer ${accessToken}` } });
        const { data } = await send(token).catch(async error => {
            if (error.response?.status !== 401) throw error;
            return send(await accessTokenFor(accountId, true));
        });
        if (!data.synced || data.transaction_id !== transaction.transaction_id) {
            throw new Error('Payment confirmation unavailable. Check Sync before sending again.');
        }
        await updateTransactions({ [transaction.transaction_id]: { synced: true, risk_score: data.risk_score, classification: data.classification, status: 'synced' } }, data.balance, accountId);
        return data;
    } catch (error) {
        const status = error.response?.status;
        if ([400, 403, 404, 422].includes(status) || (status === 409 && error.response?.data?.detail?.startsWith('Insufficient'))) {
            await updateTransactions({ [transaction.transaction_id]: { status: 'rejected' } }, undefined, accountId);
        }
        throw error;
    }
}
