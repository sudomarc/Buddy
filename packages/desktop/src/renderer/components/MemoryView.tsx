import React, { useState, useEffect } from "react";

interface MemoryRecord {
  id: string;
  userId: string;
  content: string;
  category: string;
  createdAt: string;
  updatedAt: string;
  source?: string;
}

interface MemoryViewProps {
  userId: string;
}

const categories = ["preference", "fact", "goal", "project", "decision", "person"] as const;
type Category = typeof categories[number];
type FilterCategory = Category | "all";

export function MemoryView({ userId }: MemoryViewProps) {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState<FilterCategory>("all");
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingMemory, setEditingMemory] = useState<MemoryRecord | null>(null);
  const [formContent, setFormContent] = useState("");
  const [formCategory, setFormCategory] = useState<Category>("preference");
  const [formSource, setFormSource] = useState("");

  useEffect(() => {
    loadMemories();
  }, [userId]);

  const loadMemories = async () => {
    setLoading(true);
    try {
      const data = await window.buddyApi.memory.list(userId);
      setMemories(data);
    } catch (error) {
      console.error("Failed to load memories:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formContent.trim()) return;
    try {
      await window.buddyApi.memory.create({
        id: crypto.randomUUID(),
        userId,
        content: formContent.trim(),
        category: formCategory,
        source: formSource || undefined,
      });
      setShowCreateDialog(false);
      setFormContent("");
      setFormCategory("preference");
      setFormSource("");
      loadMemories();
    } catch (error) {
      console.error("Failed to create memory:", error);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMemory || !formContent.trim()) return;
    try {
      await window.buddyApi.memory.update(userId, editingMemory.id, formContent.trim());
      setEditingMemory(null);
      setFormContent("");
      loadMemories();
    } catch (error) {
      console.error("Failed to update memory:", error);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this memory?")) return;
    try {
      await window.buddyApi.memory.delete(userId, id);
      loadMemories();
    } catch (error) {
      console.error("Failed to delete memory:", error);
    }
  };

  const startEdit = (memory: MemoryRecord) => {
    setEditingMemory(memory);
    setFormContent(memory.content);
    setFormCategory(memory.category as Category);
    setFormSource(memory.source || "");
  };

  const filteredMemories = memories
    .filter(m => filterCategory === "all" || m.category === filterCategory)
    .filter(m => !searchQuery || m.content.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div style={{ padding: "24px", maxWidth: "900px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "24px" }}>
        <div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, marginBottom: "8px" }}>Memory</h1>
          <p style={{ color: "var(--text-muted)" }}>Manage persistent user memories</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreateDialog(true)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Add Memory
        </button>
      </div>

      <div style={{ display: "flex", gap: "16px", marginBottom: "16px", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: "200px" }}>
          <input
            className="form-input"
            type="text"
            placeholder="Search memories..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          {(["all", ...categories] as FilterCategory[]).map(cat => (
            <button
              key={cat}
              className={`btn ${filterCategory === cat ? "btn-primary" : ""}`}
              onClick={() => setFilterCategory(cat)}
              style={{ textTransform: "capitalize" }}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="empty-state" style={{ flex: 1 }}>
          <div className="spinner" style={{ margin: "0 auto 16px" }} />
          <div>Loading memories...</div>
        </div>
      ) : filteredMemories.length === 0 ? (
        <div className="empty-state" style={{ flex: 1 }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: "64px", height: "64px", marginBottom: "16px", opacity: "0.5" }}>
            <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
            <line x1="8" y1="2" x2="8" y2="6"/>
            <line x1="12" y1="2" x2="12" y2="6"/>
            <line x1="16" y1="2" x2="16" y2="6"/>
          </svg>
          <div className="empty-state-title">{searchQuery || filterCategory !== "all" ? "No matching memories" : "No memories yet"}</div>
          <div className="empty-state-text">
            {searchQuery || filterCategory !== "all"
              ? "Try adjusting your search or filters"
              : "Create your first memory to get started"}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "12px" }}>
          {filteredMemories.map(memory => (
            <div key={memory.id} className="card" style={{ display: "flex", flexDirection: "column" }}>
              <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                      <span className="badge badge-info" style={{ textTransform: "capitalize" }}>{memory.category}</span>
                      <span style={{ fontSize: "0.6875rem", color: "var(--text-muted)" }}>
                        {new Date(memory.createdAt).toLocaleDateString()}
                        {memory.source && <span style={{ marginLeft: "8px" }}>· {memory.source}</span>}
                      </span>
                    </div>
                    <p style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0 }}>{memory.content}</p>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexShrink: 0 }}>
                    <button
                      className="btn btn-sm"
                      onClick={() => startEdit(memory)}
                      title="Edit"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5a2.121 2.121 0 0 1 3 3z"/></svg>
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => handleDelete(memory.id)}
                      title="Delete"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                  </div>
                </div>
                {memory.updatedAt !== memory.createdAt && (
                  <div style={{ fontSize: "0.6875rem", color: "var(--text-muted)" }}>
                    Updated: {new Date(memory.updatedAt).toLocaleString()}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      {showCreateDialog && (
        <div className="modal-overlay" onClick={() => setShowCreateDialog(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: "500px" }}>
            <h3>Create Memory</h3>
            <form onSubmit={handleCreate}>
              <div className="form-group">
                <label className="form-label">Category</label>
                <select className="form-select" value={formCategory} onChange={e => setFormCategory(e.target.value as Category)} required>
                  {categories.map(cat => <option key={cat} value={cat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Content</label>
                <textarea
                  className="form-input"
                  value={formContent}
                  onChange={e => setFormContent(e.target.value)}
                  placeholder="Enter memory content..."
                  rows={4}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Source (optional)</label>
                <input
                  className="form-input"
                  type="text"
                  value={formSource}
                  onChange={e => setFormSource(e.target.value)}
                  placeholder="e.g., conversation, document, observation"
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "20px" }}>
                <button type="button" className="btn" onClick={() => setShowCreateDialog(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Dialog */}
      {editingMemory && (
        <div className="modal-overlay" onClick={() => setEditingMemory(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: "500px" }}>
            <h3>Edit Memory</h3>
            <form onSubmit={handleUpdate}>
              <div className="form-group">
                <label className="form-label">Category</label>
                <select className="form-select" value={formCategory} onChange={e => setFormCategory(e.target.value as Category)} required>
                  {categories.map(cat => <option key={cat} value={cat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Content</label>
                <textarea
                  className="form-input"
                  value={formContent}
                  onChange={e => setFormContent(e.target.value)}
                  rows={4}
                  required
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "20px" }}>
                <button type="button" className="btn" onClick={() => setEditingMemory(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <style>{`
        .modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
          z-index: 1000;
        }
        .modal {
          background: var(--bg-secondary);
          border: 1px solid var(--border-color);
          border-radius: var(--radius-lg);
          padding: 24px;
          width: 100%;
          max-width: 500px;
          box-shadow: var(--shadow-lg);
        }
        .modal h3 { margin: 0 0 20px; font-size: 1.125rem; font-weight: 600; }
      `}
      </style>
    </div>
  );
}