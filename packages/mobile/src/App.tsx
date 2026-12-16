import React from "react";
import { StyleSheet, Text, View, SafeAreaView } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createStackNavigator } from "@react-navigation/stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useColorScheme } from "react-native";
import { ProviderListScreen } from "./screens/ProviderListScreen";
import { ChatScreen } from "./screens/ChatScreen";
import { MemoryScreen } from "./screens/MemoryScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { ProvidersContext, ProvidersProvider } from "./context/ProvidersContext";
import { MemoryProvider, MemoryProvider } from "./context/MemoryContext";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();

function TabBarIcon({ focused, color, size, name }: { focused: boolean; color: string; size: number; name: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

function TabNavigator() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName: string;
          if (route.name === "Chat") {
            iconName = focused ? "chatbubbles" : "chatbubbles-outline";
          } else if (route.name === "Providers") {
            iconName = focused ? "cloud" : "cloud-outline";
          } else if (route.name === "Memory") {
            iconName = focused ? "brain" : "brain-outline";
          } else if (route.name === "Settings") {
            iconName = focused ? "settings" : "settings-outline";
          } else {
            iconName = "help-outline";
          }
          return <TabBarIcon focused={focused} color={color} size={size} name={iconName} />;
        },
        tabBarActiveTintColor: "#007AFF",
        tabBarInactiveTintColor: "gray",
      }}
    >
      <Tab.Screen name="Chat" component={ChatScreen} />
      <Tab.Screen name="Providers" component={ProviderListScreen} />
      <Tab.Screen name="Memory" component={MemoryScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  }
}

function AppNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: "#f8f8f8" },
        headerTintColor: "#007AFF",
        headerTitleStyle: { fontWeight: "600" },
      }}
    >
      <Stack.Screen name="Main" component={TabNavigator} options={{ headerShown: false }} />
      <Stack.Screen name="ChatDetail" component={ChatScreen} options={{ title: "Chat" }} />
      <Stack.Screen name="ProviderDetail" component={ProviderListScreen} options={{ title: "Provider" }} />
      <Stack.Screen name="MemoryDetail" component={MemoryScreen} options={{ title: "Memory" }} />
      <Stack.Screen name="SettingsDetail" component={SettingsScreen} options={{ title: "Settings" }} />
    </Stack.Navigator>
  }
}

export default function App() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider>
      <AuthProvider>
        <ProvidersProvider>
          <MemoryProvider>
            <NavigationContainer>
              <AppNavigator />
            </NavigationContainer>
          </MemoryProvider>
        </ProvidersProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
  },
});