import AsyncStorage from '@react-native-async-storage/async-storage';

const LEDGER_KEY = 'praharipay_ledger';
const OFFLINE_KEY = 'praharipay_offline';
let writes = Promise.resolve();

const accountKey = (kind, accountId) => `${kind}:${accountId}`;
const currentAccount = () => AsyncStorage.getItem('user_id');
const ownsPayment = (tx, accountId) => tx.sender_id === accountId || tx.receiver_id === accountId;

async function readWallet(accountId) {
    if (!accountId) return { balance: 0, transactions: [] };
    const snapshot = await AsyncStorage.getItem(accountKey('praharipay_wallet_v2', accountId));
    if (snapshot) return JSON.parse(snapshot);

    // Legacy shared keys don't identify an account. Only import scoped entries
    // where the transaction itself ties the record to this account.
    const history = await AsyncStorage.getItem(accountKey(LEDGER_KEY, accountId));
    return {
        balance: 0,
        transactions: (history ? JSON.parse(history) : []).filter(tx => ownsPayment(tx, accountId)),
    };
}

function updateWallet(accountId, update) {
    if (!accountId) return Promise.reject(new Error('Sign in to access your wallet'));
    const write = writes.then(async () => {
        const wallet = await readWallet(accountId);
        const next = update(wallet);
        await AsyncStorage.setItem(accountKey('praharipay_wallet_v2', accountId), JSON.stringify(next));
        return next;
    });
    writes = write.catch(() => {});
    return write;
}

export const getBalance = async () => (await readWallet(await currentAccount())).balance;

export const setBalance = async (amount, accountId) => {
    if (!Number.isFinite(amount) || amount < 0) return;
    await updateWallet(accountId ?? await currentAccount(), wallet => ({ ...wallet, balance: amount }));
};

export const reconcileServerBalance = async (accountId, serverBalance) => {
    if (!Number.isFinite(serverBalance) || serverBalance < 0) return;
    await updateWallet(accountId, wallet => {
        const pendingOfflineDebits = wallet.transactions.reduce((sum, tx) => {
            if (
                tx.sender_id === accountId &&
                !tx.synced &&
                tx.status !== 'rejected' &&
                tx.status !== 'pending_online' &&
                Number.isFinite(Number(tx.amount)) &&
                Number(tx.amount) > 0
            ) {
                return sum + Number(tx.amount);
            }
            return sum;
        }, 0);
        const adjusted = Math.max(0, Math.round((serverBalance - pendingOfflineDebits) * 100) / 100);
        return { ...wallet, balance: adjusted };
    });
};

export const isOfflineMode = async () => {
    const accountId = await currentAccount();
    return !!accountId && await AsyncStorage.getItem(accountKey(OFFLINE_KEY, accountId)) === 'true';
};

export const setOfflineMode = async enabled => {
    const accountId = await currentAccount();
    if (accountId) await AsyncStorage.setItem(accountKey(OFFLINE_KEY, accountId), String(enabled));
};

export const getTransactions = async () => (await readWallet(await currentAccount())).transactions;

export const saveTransaction = async (transaction, accountId) => {
    const owner = accountId ?? await currentAccount();
    if (!owner || !ownsPayment(transaction, owner)) throw new Error('Payment does not belong to this wallet');
    await updateWallet(owner, wallet => {
        const existing = wallet.transactions.find(tx => tx.transaction_id === transaction.transaction_id);
        if (existing) return wallet;
        return { ...wallet, transactions: [...wallet.transactions, transaction] };
    });
};

export const updateTransactions = async (updatesByTxId, balance, accountId) => {
    const owner = accountId ?? await currentAccount();
    const wallet = await updateWallet(owner, current => ({
        balance: Number.isFinite(balance) && balance >= 0 ? balance : current.balance,
        transactions: current.transactions.map(tx => {
            const update = updatesByTxId[tx.transaction_id];
            return update ? { ...tx, ...update } : tx;
        }),
    }));
    return wallet.transactions;
};
export const updateTransaction = (id, fields) => updateTransactions({ [id]: fields });
export const transactionExists = async id => (await getTransactions()).some(tx => tx.transaction_id === id);



export const mergeServerWallet = async (accountId, balance, transactions) => {
    const wallet = await updateWallet(accountId, current => {
        const payments = new Map(current.transactions.map(tx => [tx.transaction_id, tx]));
        for (const tx of transactions) payments.set(tx.transaction_id, { ...tx, status: tx.synced ? 'synced' : 'pending' });
        return {
            balance: Number.isFinite(balance) && balance >= 0 ? balance : current.balance,
            transactions: Array.from(payments.values()).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
        };
    });
    return wallet.transactions;
};
