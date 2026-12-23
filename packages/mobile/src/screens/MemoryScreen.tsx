import React, { useState, useEffect } from "react";
import { View, Text, FlatList, TouchableOpacity, TextInput, Alert, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMemory } from "../context/MemoryContext";

const categories = ["all", "preference", "fact", "goal", "project", "decision", "person"] as const;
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
  const [formCategory, setFormCategory] = useState<"preference" | "fact" | "goal" | "project" | "decision" | "person">("preference");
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
    .filter((m: any) => filterCategory === "all" || m.category === filterCategory)
    .filter((m: any) => !searchQuery || m.content.toLowerCase().includes(searchQuery.toLowerCase()));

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
          {["all", ...["preference", "fact", "goal", "project", "decision", "person"]].map(cat => (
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
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Create Memory</Text>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Category</Text>
              <TextInput
                style={styles.formInput}
                value={formCategory}
                onChangeText={(text: string) => setFormCategory(text as any)}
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
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Edit Memory</Text>
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Category</Text>
              <TextInput
                style={styles.formInput}
                value={formCategory}
                onChangeText={(text: string) => setFormCategory(text as any)}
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
  container: {},
  header: {},
  headerLeft: {},
  headerRight: {},
  headerTitle: {},
  addButton: {},
  toolbar: {},
  searchInput: {},
  categoryFilters: {},
  categoryButton: {},
  categoryButtonActive: {},
  categoryButtonText: {},
  categoryButtonTextActive: {},
  memoryCard: {},
  memoryHeader: {},
  memoryContent: {},
  memoryCategory: {},
  memorySource: {},
  memoryDate: {},
  memoryActions: {},
  actionButton: {},
  actionButtonDanger: {},
  emptyState: {},
  emptyTitle: {},
  emptySubtext: {},
  loadingContainer: {},
  loadingText: {},
  modalOverlay: {},
  modal: {},
  modalTitle: {},
  formGroup: {},
  formLabel: {},
  formInput: {},
  modalButtons: {},
  cancelButton: {},
  cancelButtonText: {},
  confirmButton: {},
  confirmButtonText: {},
  catPreference: {},
  catFact: {},
  catGoal: {},
  catProject: {},
  catDecision: {},
}) as any;
