import React, { useEffect, useRef } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Text, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initP2P, stopP2P } from './src/services/p2pService';
import { initNotifications } from './src/services/notificationService';

import SplashScreen from './src/screens/SplashScreen';
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import ScanQRScreen from './src/screens/ScanQRScreen';
import LedgerScreen from './src/screens/LedgerScreen';
import SyncScreen from './src/screens/SyncScreen';
import InsightsScreen from './src/screens/InsightsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SendPpayScreen from './src/screens/SendPpayScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: '#F3F1EA',
          borderTopColor: '#E4DFD3',
          paddingBottom: 6,
          paddingTop: 6,
          height: 62,
        },
        tabBarActiveTintColor: '#E56A00',
        tabBarInactiveTintColor: '#8F897D',
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ tabBarLabel: 'Home', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>🏠</Text> }}
      />
      <Tab.Screen
        name="ScanQR"
        component={ScanQRScreen}
        options={{
          tabBarLabel: 'Scan',
          tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>📷</Text>,
        }}
      />
      <Tab.Screen
        name="Ledger"
        component={LedgerScreen}
        options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>📒</Text> }}
      />
      <Tab.Screen
        name="Sync"
        component={SyncScreen}
        options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>🔄</Text> }}
      />
      <Tab.Screen
        name="Insights"
        component={InsightsScreen}
        options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>📊</Text> }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>⚙️</Text> }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  const p2pInitializedRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);

  // Initialize notifications once on app start
  useEffect(() => {
    initNotifications();
  }, []);

  // Handle app state changes for P2P lifecycle
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        // App came to foreground — restart P2P if user is logged in
        const userId = await AsyncStorage.getItem('user_id');
        if (userId && !p2pInitializedRef.current) {
          await initP2P(userId);
          p2pInitializedRef.current = true;
        }
      } else if (nextState === 'background') {
        // App going to background — stop P2P after grace period
        setTimeout(async () => {
          if (AppState.currentState === 'background') {
            await stopP2P();
            p2pInitializedRef.current = false;
          }
        }, 30000); // 30s grace period
      }
      appStateRef.current = nextState;
    });

    return () => subscription?.remove();
  }, []);

  // Start P2P when navigating to Main (post-login)
  const handleNavigationStateChange = async (state) => {
    if (!state || p2pInitializedRef.current) return;

    // Check if we're on the Main screen (user is logged in)
    const currentRoute = getActiveRouteName(state);
    if (currentRoute && currentRoute !== 'Login' && currentRoute !== 'Register' && currentRoute !== 'Splash') {
      const userId = await AsyncStorage.getItem('user_id');
      if (userId) {
        await initP2P(userId);
        p2pInitializedRef.current = true;
      }
    }
  };

  return (
    <NavigationContainer onStateChange={handleNavigationStateChange}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen name="SendPpay" component={SendPpayScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

// Helper to get the active route name from navigation state
function getActiveRouteName(state) {
  if (!state) return null;
  const route = state.routes[state.index];
  if (route.state) {
    return getActiveRouteName(route.state);
  }
  return route.name;
}
