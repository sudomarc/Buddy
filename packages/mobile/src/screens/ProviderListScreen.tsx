import React, { useState, useEffect } from "react";
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, Alert, StyleSheet, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useProviders } from "../context/ProvidersContext";
import { useAuth } from "../context/AuthContext";

interface ProviderListScreenProps {
  navigation: any;
  route: any;
}

export function ProviderListScreen({ navigation }: ProviderListScreenProps) {
  const { providers, selectedProvider, setSelectedProvider, refreshProviders } = useProviders();
  const { isAuthenticated } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newProviderUrl, setNewProviderUrl] = useState("");
  const [newProviderLabel, setNewProviderLabel] = useState("");

  useEffect(() => {
    if (isAuthenticated) {
      refreshProviders();
    }
  }, [isAuthenticated]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshProviders();
    setRefreshing(false);
  };

  const handleProviderPress = (provider: any) => {
    setSelectedProvider(provider);
    navigation.navigate("ProviderDetail", { providerId: provider.id });
  };

  const handleAddProvider = async () => {
    if (!newProviderUrl || !newProviderLabel) {
      Alert.alert("Error", "Please enter both label and URL");
      return;
    }
    // In a real app, this would add the provider
    Alert.alert("Success", `Added ${newProviderLabel}`);
    setShowAddModal(false);
    setNewProviderUrl("");
    setNewProviderLabel("");
    // In a real app, you'd call the API to add the provider
  };

  const renderProvider = ({ item }: { item: any }) => (
    <TouchableOpacity onPress={() => handleProviderPress(item)} style={styles.providerItem}>
      <View style={styles.providerIcon}>
        <Ionicons name={item.local ? "desktop" : "cloud"} size={24} color="#007AFF" />
      </View>
      <View style={styles.providerInfo}>
        <Text style={styles.providerName}>{item.label}</Text>
        <Text style={styles.providerUrl}>{item.baseUrl}</Text>
        <View style={styles.badges}>
          <View style={[styles.badge, item.local && styles.badgeLocal, !item.local && styles.badgeRemote]}>
            <Text style={styles.badgeText}>{item.local ? "Local" : "Remote"}</Text>
          </View>
          <View style={[styles.badge, item.requiresKey && styles.badgeKey]}>
            <Text style={styles.badgeText}>{item.requiresKey ? "API Key Required" : "No Key Needed"}</Text>
          </View>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#999" />
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Providers</Text>
        <TouchableOpacity onPress={() => setShowAddModal(true)} style={styles.addButton}>
          <Ionicons name="add" size={24} color="#007AFF" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={providers}
        renderItem={renderProvider}
        keyExtractor={(item) => item.id}
        refreshControl={
          <ActivityIndicator animating={refreshing} color="#007AFF" />
        }
        onRefresh={handleRefresh}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>No providers configured</Text>
            <Text style={styles.emptySubtext}>Tap + to add a provider</Text>
          </View>
        }
      />

      {showAddModal && (
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Add Provider</Text>
            <TextInput
              style={styles.input}
              placeholder="Provider Label (e.g., My OpenAI)"
              value={newProviderLabel}
              onChangeText={setNewProviderLabel}
              autoCapitalize="words"
            />
            <TextInput
              style={styles.input}
              placeholder="Base URL (e.g., https://api.openai.com/v1)"
              value={newProviderUrl}
              onChangeText={setNewProviderUrl}
              autoCapitalize="none"
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity onPress={() => setShowAddModal(false)} style={styles.cancelButton}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAddProvider} style={styles.confirmButton}>
                <Text style={styles.confirmButtonText}>Add</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f8f8f8",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
    backgroundColor: "#fff",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "600",
    color: "#1a1a1a",
  },
  addButton: {
    padding: 8,
  },
  providerItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  providerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#f0f0f0",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 16,
  },
  providerInfo: {
    flex: 1,
  },
  providerName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#1a1a1a",
    marginBottom: 4,
  },
  providerUrl: {
    fontSize: 13,
    color: "#666",
  },
  badges: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "#e0e0e0",
  },
  badgeLocal: {
    backgroundColor: "#e3f2fd",
  },
  badgeRemote: {
    backgroundColor: "#fff3e0",
  },
  badgeKey: {
    backgroundColor: "#fff3e0",
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "500",
    color: "#666",
  },
  emptyState: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#666",
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: "#999",
  },
  addButton: {
    padding: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 20,
  },
  modal: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 24,
    maxWidth: 400,
    width: "100%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 16,
    color: "#1a1a1a",
  },
  input: {
    borderWidth: 1,
    borderColor: "#e0e0e0",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 12,
    backgroundColor: "#fff",
  },
  modalButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 16,
  },
  cancelButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#e0e0e0",
    borderRadius: 8,
  },
  cancelButtonText: {
    color: "#666",
    fontWeight: "500",
  },
  confirmButton: {
    backgroundColor: "#007AFF",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  confirmButtonText: {
    color: "#fff",
    fontWeight: "600",
  },
};