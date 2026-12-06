import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * 5-Slot Thumb-Zone Bottom Tab Bar (CC-ARCH-MOB-001)
 * Minimum 48x48pt touch targets + elevated 56x56pt center Scan Camera FAB.
 */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#34D399",
        tabBarInactiveTintColor: "#94A3B8",
        tabBarStyle: {
          backgroundColor: "#0F172A",
          borderTopColor: "#1E293B",
          height: 64 + insets.bottom,
          paddingBottom: Math.max(8, insets.bottom),
          paddingTop: 6
        },
        tabBarItemStyle: { minHeight: 48, minWidth: 48 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700" }
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today", tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>◉</Text> }} />
      <Tabs.Screen name="costs" options={{ title: "Costs", tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>▤</Text> }} />
      <Tabs.Screen
        name="scan"
        options={{
          title: "Scan",
          tabBarIcon: () => (
            <View style={styles.fab}>
              <Text style={styles.fabText}>📷</Text>
            </View>
          )
        }}
      />
      <Tabs.Screen name="labor" options={{ title: "Labor", tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>▅</Text> }} />
      <Tabs.Screen name="fintech" options={{ title: "FinTech", tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>☰</Text> }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    marginTop: -24,
    backgroundColor: "#059669",
    borderWidth: 3,
    borderColor: "#0F172A",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#059669",
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 8
  },
  fabText: { fontSize: 22 }
});
