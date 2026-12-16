import React, { useState, useEffect } from "react";
import { View, Text, FlatList, TouchableOpacity, TextInput, Alert, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMemory } from "../../context/MemoryContext";

const categories = ["all", "preference", "fact", "goal", "project", "decision"] as const;
type Category = typeof categories[number];

interface MemoryScreenProps {
  navigation: any;
}

export function MemoryScreen({ navigation }: MemoryScreenProps) {
  const { userId = "mobile-user" } = {};
  const { memories, loading, createMemory, updateMemory, deleteMemory, searchMemory } = useMemory(userId);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState<"all" | string>("all");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingMemory, setEditingMemory] = useState<any>(null);
  const [formContent, setFormContent] = useState("");
  const [formCategory, setFormCategory] = useState<"preference" | "fact" | "goal" | "project" | "decision">("preference");
  const [formSource, setFormSource] = useState("");

  useEffect(() => {
    // Memories are loaded via useMemory hook
  }, [userId]);

  const handleCreate = async () => {
    if (!formContent.trim()) return;
    try {
      await createMemory({
        id: `mem_${Date.now()}`,
        userId: "mobile-user",
        content: formContent.trim(),
        category: formCategory,
        source: formSource || undefined,
      });
      setShowCreateModal(false);
      setFormContent("");
      setFormCategory("preference");
      setFormSource("");
    } catch (error) {
      Alert.alert("Error", "Failed to create memory");
    }
  };

  const handleUpdate = async () => {
    if (!editingMemory || !formContent.trim()) return;
    try {
      await updateMemory("mobile-user", editingMemory.id, formContent.trim());
      setEditingMemory(null);
      setFormContent("");
    } catch (error) {
      Alert.alert("Error", "Failed to update memory");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this memory?")) return;
    try {
      await deleteMemory("mobile-user", id);
    } catch (error) {
      Alert.alert("Error", "Failed to delete memory");
    }
  };

  const startEdit = (memory: any) => {
    setEditingMemory(memory);
    setFormContent(memory.content);
    setFormCategory(memory.category);
    setFormSource(memory.source || "");
  };

  const filteredMemories = memories
    .filter(m => filterCategory === "all" || m.category === filterCategory)
    .filter(m => !searchQuery || m.content.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle}>Memory</Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity onPress={() => setShowCreateModal(true)} style={styles.addButton}>
            <Ionicons name="add" size={24} color="#007AFF" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.toolbar}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search memories..."
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        <View style={styles.categoryFilters}>
          {["all", ...["preference", "fact", "goal", "project", "decision"]].map(cat => (
            <TouchableOpacity
              key={cat}
              style={[
                styles.categoryButton,
                filterCategory === cat && styles.categoryButtonActive,
              ]}
              onPress={() => setFilterCategory(cat)}
            >
              <Text style={[
                styles.categoryButtonText,
                filterCategory === cat && styles.categoryButtonTextActive,
              ]}>
                {cat === "all" ? "All" : cat.charAt(0).toUpperCase() + cat.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>Loading memories...</Text>
        </View>
      ) : filteredMemories.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="folder-outline" size={64} color="#ccc" />
          <Text style={styles.emptyTitle}>
            {searchQuery || filterCategory !== "all" ? "No matching memories" : "No memories yet"}
          </Text>
          <Text style={styles.emptySubtext}>
            {searchQuery || filterCategory !== "all"
              ? "Try adjusting your search or filters"
              : "Create your first memory to get started"}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredMemories}
          keyExtractor={item => item.id}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.memoryCard}
              onPress={() => navigation.navigate("MemoryDetail", { memory: item })}
            >
              <View style={styles.memoryHeader}>
                <Text style={[
                  styles.memoryCategory,
                  item.category === "preference" && styles.catPreference,
                  item.category === "fact" && styles.catFact,
                  item.category === "goal" && styles.catGoal,
                  item.category === "project" && styles.catProject,
                  item.category === "decision" && styles.catDecision,
                ]}>
                  {item.category.charAt(0).toUpperCase() + item.category.slice(1)}
                </Text>
                <Text style={styles.memoryDate}>
                  {new Date(item.createdAt).toLocaleDateString()}
                </Text>
              </View>
              <Text style={styles.memoryContent} numberOfLines={3}>
                {item.content}
              </Text>
              {item.source && (
                <Text style={styles.memorySource}>
                  Source: {item.source}
                </Text>
              )}
              <View style={styles.memoryActions}>
                <TouchableOpacity
                  style={styles.actionButton}
                  onPress={() => {
                    setEditingMemory(item);
                    setFormContent(item.content);
                    setFormCategory(item.category);
                    setFormSource(item.source || "");
                  }}
                >
                  <Ionicons name="create-outline" size={20} color="#007AFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.actionButtonDanger}
                  onPress={() => handleDelete(item.id)}
                >
                  <Ionicons name="trash-outline" size={20} color="#FF3B30" />
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="folder-outline" size={64} color="#ccc" />
              <Text style={styles.emptyTitle}>
                {searchQuery || filterCategory !== "all" ? "No matching memories" : "No memories yet"}
              </Text>
              <Text style={styles.emptySubtext}>
                {searchQuery || filterCategory !== "all"
                  ? "Try adjusting your search or filters"
                  : "Create your first memory to get started"}
              </Text>
            </View>
          }
        />
      )}

      {/* Create Dialog */}
      {showCreateModal && (
        <View style={styles.modalOverlay} onClick={() => setShowCreateModal(false)}>
          <View style={styles.modal} onClick={() => {}}>
            <Text style={styles.modalTitle}>Create Memory</Text>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Category</Text>
              <TextInput
                style={styles.formInput}
                value={formCategory}
                onChangeText={setFormCategory}
                editable={false}
              />
            </View>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Content</Text>
              <TextInput
                style={[styles.formInput, { height: 120, textAlignVertical: "top" }]}
                value={formContent}
                onChangeText={setFormContent}
                placeholder="Enter memory content..."
                multiline
                required
              />
            </View>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Source (optional)</Text>
              <TextInput
                style={styles.formInput}
                value={formSource}
                onChangeText={setFormSource}
                placeholder="e.g., conversation, document, observation"
              />
            </View>
            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.cancelButton} onPress={() => setShowCreateModal(false)}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmButton} onPress={handleCreate}>
                <Text style={styles.confirmButtonText}>Create</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Edit Dialog */}
      {editingMemory && (
        <View style={styles.modalOverlay} onClick={() => setEditingMemory(null)}>
          <View style={styles.modal} onClick={() => {}}>
            <Text style={styles.modalTitle}>Edit Memory</Text>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Category</Text>
              <TextInput
                style={styles.formInput}
                value={formCategory}
                onChangeText={setFormCategory}
                editable={false}
              />
            </View>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Content</Text>
              <TextInput
                style={styles.formInput}
                value={formContent}
                onChangeText={setFormContent}
                multiline
                rows={4}
              />
            </View>
            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.cancelButton} onPress={() => setEditingMemory(null)}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmButton} onPress={handleUpdate}>
                <Text style={styles.confirmButtonText}>Save</Text>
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
    backgroundColor: "#f7f3e8",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  headerLeft: {
    flex: 1,
  },
  headerRight: {
    flex: 1,
    alignItems: "flex-end",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#2d5a27",
  },
  toolbar: {
    padding: 16,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  searchInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: "#e0e0e0",
    borderRadius: 20,
    paddingHorizontal: 16,
    fontSize: 16,
    backgroundColor: "#f5f5f5",
  },
  categoryFilters: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    flexWrap: "wrap",
  },
  categoryButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: "#f5f5f5",
    borderWidth: 1,
    borderColor: "#e0e0e0",
  },
  categoryButtonActive: {
    backgroundColor: "#2d5a27",
    borderColor: "#2d5a27",
  },
  categoryButtonText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#4a4a4a",
  },
  categoryButtonTextActive: {
    color: "#fff",
  },
  memoryCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e0e0e0",
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    marginHorizontal: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  memoryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  memoryCategory: {
    fontSize: 11,
    fontWeight: "600",
    textTransform: "capitalize",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "#e8f5e9",
    color: "#2d5a27",
  },
  catPreference: { backgroundColor: "#e8f5e9", color: "#2d5a27" },
  catFact: { backgroundColor: "#e3f2fd", color: "#1565c0" },
  catGoal: { backgroundColor: "#fff3e0", color: "#e65100" },
  catProject: { backgroundColor: "#fce4ec", color: "#c2185b" },
  catDecision: { backgroundColor: "#e8eaf6", color: "#283593" },
  memoryDate: {
    fontSize: 11,
    color: "#888",
  },
  memoryContent: {
    fontSize: 15,
    lineHeight: 22,
    color: "#333",
    marginBottom: 8,
  },
  memorySource: {
    fontSize: 11,
    color: "#888",
    fontStyle: "italic",
    marginBottom: 8,
  },
  memoryActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
  },
  actionButton: {
    padding: 8,
  },
  actionButtonDanger: {
    padding: 8,
  },
  emptyState: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#666",
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: "#999",
    textAlign: "center",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: "#888",
  },
  modalOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 500,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 20,
    color: "#1a1a1a",
  },
  formGroup: {
    marginBottom: 16,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: "500",
    marginBottom: 6,
    color: "#333",
  },
  formInput: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#fff",
  },
  modalButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 20,
  },
  cancelButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#ddd",
    backgroundColor: "#fff",
  },
  cancelButtonText: {
    color: "#666",
    fontWeight: "600",
  },
  confirmButton: {
    backgroundColor: "#2d5a27",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  confirmButtonText: {
    color: "#fff",
    fontWeight: "600",
  },
  modalOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 500,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 20,
    color: "#1a1a1a",
  },
  modalButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 20,
  },
  cancelButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#ddd",
    backgroundColor: "#fff",
  },
  cancelButtonText: {
    color: "#666",
    fontWeight: "600",
  },
  confirmButton: {
    backgroundColor: "#2d5a27",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  confirmButtonText: {
    color: "#fff",
    fontWeight: "600",
  },
};