import React, { useRef } from 'react';
import { Animated, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';

export default function AnimatedPressable({ children, style, onPress, disabled }) {
    const scale = useRef(new Animated.Value(1)).current;

    const animateTo = (value) => {
        Animated.spring(scale, {
            toValue: value,
            friction: 5,
            tension: 140,
            useNativeDriver: true,
        }).start();
    };

    const handlePressIn = () => {
        animateTo(0.95);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    };

    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            onPressIn={handlePressIn}
            onPressOut={() => animateTo(1)}
        >
            <Animated.View style={[style, { transform: [{ scale }] }]}>
                {children}
            </Animated.View>
        </Pressable>
    );
}
