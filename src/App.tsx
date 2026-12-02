import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Search,
  Plus,
  Trash2,
  Edit3,
  RefreshCw,
  Briefcase,
  User,
  BookOpen,
  Layers,
  Flag,
  Check
} from 'lucide-react';
import {
  Category,
  Priority,
  MAX_TITLE_LENGTH
} from './standaloneHtmlTemplate';

export interface TodoItem {
  id: string;
  title: string;
  category: Category;
  priority: Priority;
  is_completed: boolean;
  created_at: string;
}

type FilterStatus = 'all' | 'active' | 'completed';

const MUTATION_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest'
};

export default function App() {
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [connectionState, setConnectionState] = useState<'checking' | 'connected' | 'setup_required'>('checking');
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Form states
  const [newTitle, setNewTitle] = useState<string>('');
  const [newCategory, setNewCategory] = useState<Category>('Work');
  const [newPriority, setNewPriority] = useState<Priority>('Medium');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  // Filter & Search states
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'All' | Category>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | Priority>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Inline Edit states
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');
  const [editingPriority, setEditingPriority] = useState<Priority>('Medium');
  const editInputRef = useRef<HTMLInputElement | null>(null);

  // READ (GET): Fetch tasks via hardened server-side API route
  const fetchTodos = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/todos', {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        const msg = errBody.error || 'Unable to load tasks right now.';
        setConnectionState('setup_required');
        setErrorMessage(msg);
        setLoading(false);
        return;
      }

      const data = await response.json();
      setTodos(Array.isArray(data) ? data : []);
      setConnectionState('connected');
      setErrorMessage('');
    } catch {
      setConnectionState('setup_required');
      setErrorMessage('Unable to reach the workspace server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTodos();
  }, []);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  // CREATE (POST)
  const handleCreateTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed || trimmed.length > MAX_TITLE_LENGTH || isSubmitting) return;

    setIsSubmitting(true);
    const selectedPriority = newPriority;

    try {
      const response = await fetch('/api/todos', {
        method: 'POST',
        headers: MUTATION_HEADERS,
        body: JSON.stringify({
          title: trimmed,
          category: newCategory,
          priority: selectedPriority
        })
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        setErrorMessage(errBody.error || 'Could not save task.');
        setConnectionState('setup_required');
        return;
      }

      const createdItem = (await response.json()) as TodoItem;
      if (createdItem && createdItem.id) {
        setTodos((prev) => [createdItem, ...prev]);
      } else {
        await fetchTodos();
      }
      setNewTitle('');
      setConnectionState('connected');
      setErrorMessage('');
    } catch {
      setConnectionState('setup_required');
      setErrorMessage('Network error while saving task.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // UPDATE Checkbox Toggle (PATCH) with Optimistic UI
  const handleToggleComplete = async (todo: TodoItem) => {
    const nextCompleted = !todo.is_completed;

    setTodos((prev) =>
      prev.map((item) => (item.id === todo.id ? { ...item, is_completed: nextCompleted } : item))
    );

    try {
      const response = await fetch(`/api/todos/${encodeURIComponent(todo.id)}`, {
        method: 'PATCH',
        headers: MUTATION_HEADERS,
        body: JSON.stringify({ is_completed: nextCompleted })
      });

      if (!response.ok) {
        setTodos((prev) =>
          prev.map((item) => (item.id === todo.id ? { ...item, is_completed: todo.is_completed } : item))
        );
      }
    } catch {
      setTodos((prev) =>
        prev.map((item) => (item.id === todo.id ? { ...item, is_completed: todo.is_completed } : item))
      );
    }
  };

  // UPDATE Inline Edit (PATCH)
  const startEditing = (todo: TodoItem) => {
    setEditingId(todo.id);
    setEditingTitle(todo.title);
    setEditingPriority(todo.priority);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditingTitle('');
  };

  const saveEditing = async (todo: TodoItem) => {
    const trimmed = editingTitle.trim();
    if (!trimmed || trimmed.length > MAX_TITLE_LENGTH) {
      cancelEditing();
      return;
    }

    const previousTitle = todo.title;
    const previousPriority = todo.priority;
    const nextPriority = editingPriority;

    setEditingId(null);
    setEditingTitle('');

    setTodos((prev) =>
      prev.map((item) =>
        item.id === todo.id ? { ...item, title: trimmed, priority: nextPriority } : item
      )
    );

    try {
      const response = await fetch(`/api/todos/${encodeURIComponent(todo.id)}`, {
        method: 'PATCH',
        headers: MUTATION_HEADERS,
        body: JSON.stringify({ title: trimmed, priority: nextPriority })
      });

      if (!response.ok) {
        setTodos((prev) =>
          prev.map((item) =>
            item.id === todo.id
              ? { ...item, title: previousTitle, priority: previousPriority }
              : item
          )
        );
      }
    } catch {
      setTodos((prev) =>
        prev.map((item) =>
          item.id === todo.id
            ? { ...item, title: previousTitle, priority: previousPriority }
            : item
        )
      );
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, todo: TodoItem) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEditing(todo);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEditing();
    }
  };

  // DELETE Single Task (DELETE)
  const handleDeleteTodo = async (todo: TodoItem) => {
    const previousTodos = [...todos];
    setTodos((prev) => prev.filter((item) => item.id !== todo.id));

    try {
      const response = await fetch(`/api/todos/${encodeURIComponent(todo.id)}`, {
        method: 'DELETE',
        headers: MUTATION_HEADERS
      });

      if (!response.ok) {
        setTodos(previousTodos);
      }
    } catch {
      setTodos(previousTodos);
    }
  };

  // DELETE Bulk Completed (DELETE /api/todos?completed=true)
  const handleClearCompleted = async () => {
    const completedItems = todos.filter((t) => t.is_completed);
    if (completedItems.length === 0) return;

    const previousTodos = [...todos];
    setTodos((prev) => prev.filter((t) => !t.is_completed));

    try {
      const response = await fetch('/api/todos?completed=true', {
        method: 'DELETE',
        headers: MUTATION_HEADERS
      });

      if (!response.ok) {
        setTodos(previousTodos);
      }
    } catch {
      setTodos(previousTodos);
    }
  };

  // Computed counts and filtered list
  const activeCount = useMemo(() => todos.filter((t) => !t.is_completed).length, [todos]);
  const completedCount = useMemo(() => todos.filter((t) => t.is_completed).length, [todos]);
  const highPriorityActiveCount = useMemo(
    () => todos.filter((t) => !t.is_completed && t.priority === 'High').length,
    [todos]
  );
  const completionRate = useMemo(
    () => (todos.length > 0 ? Math.round((completedCount / todos.length) * 100) : 0),
    [todos.length, completedCount]
  );

  const categoryCounts = useMemo(() => {
    return {
      All: todos.length,
      Work: todos.filter((t) => t.category === 'Work').length,
      Personal: todos.filter((t) => t.category === 'Personal').length,
      Study: todos.filter((t) => t.category === 'Study').length
    };
  }, [todos]);

  const priorityCounts = useMemo(() => {
    return {
      All: todos.length,
      High: todos.filter((t) => t.priority === 'High').length,
      Medium: todos.filter((t) => t.priority === 'Medium').length,
      Low: todos.filter((t) => t.priority === 'Low').length
    };
  }, [todos]);

  const filteredTodos = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return todos.filter((todo) => {
      if (statusFilter === 'active' && todo.is_completed) return false;
      if (statusFilter === 'completed' && !todo.is_completed) return false;
      if (categoryFilter !== 'All' && todo.category !== categoryFilter) return false;
      if (priorityFilter !== 'All' && todo.priority !== priorityFilter) return false;
      if (q) {
        const matchTitle = (todo.title || '').toLowerCase().includes(q);
        const matchCategory = (todo.category || '').toLowerCase().includes(q);
        const matchPriority = (todo.priority || '').toLowerCase().includes(q);
        return matchTitle || matchCategory || matchPriority;
      }
      return true;
    });
  }, [todos, statusFilter, categoryFilter, priorityFilter, searchQuery]);

  const formatTimestamp = (iso: string) => {
    if (!iso) return 'Just now';
    try {
      return new Date(iso).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return iso;
    }
  };

  const getCategoryIcon = (cat: 'All' | Category) => {
    switch (cat) {
      case 'Work':
        return <Briefcase className="w-3.5 h-3.5" />;
      case 'Personal':
        return <User className="w-3.5 h-3.5" />;
      case 'Study':
        return <BookOpen className="w-3.5 h-3.5" />;
      default:
        return <Layers className="w-3.5 h-3.5" />;
    }
  };

  const getPriorityTextStyle = (priority: Priority) => {
    switch (priority) {
      case 'High':
        return 'text-red-600 font-semibold';
      case 'Medium':
        return 'text-amber-600 font-semibold';
      case 'Low':
        return 'text-slate-500 font-medium';
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="flex items-center justify-between gap-8 px-6 lg:px-10 py-4 bg-white border-b border-slate-200/80">
        {/* Zone 1: Brand Title */}
        <a
          href="#workspace"
          onClick={(e) => {
            e.preventDefault();
            setCategoryFilter('All');
            setPriorityFilter('All');
            setStatusFilter('all');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          SupaTasks
        </a>

        {/* Zone 2: 4 Clean Single-Line Navigation Links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          {(['All', 'Work', 'Personal', 'Study'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              {cat === 'All' ? 'All Tasks' : cat}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => titleInputRef.current?.focus()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Task</span>
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-10 py-8 lg:py-10">
        {/* Top Workspace Header & Metrics Strip */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-slate-200/80">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {connectionState === 'connected' && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Workspace Synced</span>
                </span>
              )}
              {connectionState === 'setup_required' && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-red-600">
                  <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  <span>Connection Issue</span>
                </span>
              )}
              {connectionState === 'checking' && (
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-400 shrink-0" />
                  <span>Syncing tasks...</span>
                </span>
              )}
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <button
                type="button"
                onClick={fetchTodos}
                className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {categoryFilter === 'All' ? 'Daily Focus & Priorities' : `${categoryFilter} Workspace`}
            </h1>
          </div>

          {/* Tabular Progress Strip */}
          <div className="flex items-center gap-6 sm:gap-8">
            <div>
              <div className="text-xs font-medium text-slate-500">Active</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {activeCount}
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <div className="text-xs font-medium text-slate-500">High Priority</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-red-600 mt-0.5">
                {highPriorityActiveCount}
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <div className="text-xs font-medium text-slate-500">Completed</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {completedCount}
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <div className="text-xs font-medium text-slate-500">Progress</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {completionRate}%
              </div>
            </div>
          </div>
        </div>

        {/* Workspace Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-8 items-start">
          {/* Left Navigation Sidebar */}
          <aside className="lg:col-span-3 space-y-6">
            {/* Categories Filter */}
            <div className="bg-white border border-slate-200/90 rounded-xl p-4">
              <h2 className="text-xs font-semibold text-slate-500 px-2 mb-2.5">Categories</h2>
              <div className="space-y-1">
                {(['All', 'Work', 'Personal', 'Study'] as const).map((cat) => {
                  const isSelected = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        {getCategoryIcon(cat)}
                        <span>{cat === 'All' ? 'All Categories' : cat}</span>
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          isSelected ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {categoryCounts[cat]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Priority Level Filter */}
            <div className="bg-white border border-slate-200/90 rounded-xl p-4">
              <h2 className="text-xs font-semibold text-slate-500 px-2 mb-2.5">Priority Level</h2>
              <div className="space-y-1">
                {(['All', 'High', 'Medium', 'Low'] as const).map((prio) => {
                  const isSelected = priorityFilter === prio;
                  return (
                    <button
                      key={prio}
                      type="button"
                      onClick={() => setPriorityFilter(prio)}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Flag
                          className={`w-3.5 h-3.5 ${
                            isSelected
                              ? 'text-white'
                              : prio === 'High'
                              ? 'text-red-500'
                              : prio === 'Medium'
                              ? 'text-amber-500'
                              : 'text-slate-400'
                          }`}
                        />
                        <span>{prio === 'All' ? 'All Priorities' : `${prio} Priority`}</span>
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          isSelected ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {priorityCounts[prio]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Completion Progress Card */}
            <div className="bg-white border border-slate-200/90 rounded-xl p-5 space-y-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">Daily Completion</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {completedCount} / {todos.length}
                </span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-slate-900 transition-all duration-300"
                  style={{ width: `${completionRate}%` }}
                />
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Double-click any task or click Edit to update its title and priority inline.
              </p>
            </div>
          </aside>

          {/* Main Task Stream */}
          <main className="lg:col-span-9 space-y-5">
            {/* Connection Error Banner */}
            {connectionState === 'setup_required' && errorMessage && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={fetchTodos}
                  className="px-3 py-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Create Task Form with Category and Priority Selection */}
            <section className="bg-white border border-slate-200/90 rounded-xl p-5">
              <form onSubmit={handleCreateTodo} className="space-y-4">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex-1">
                    <label htmlFor="task-title-input" className="sr-only">
                      Task Title
                    </label>
                    <input
                      ref={titleInputRef}
                      id="task-title-input"
                      type="text"
                      required
                      maxLength={MAX_TITLE_LENGTH}
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="What needs to be accomplished?"
                      className="w-full px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900 transition-colors"
                    />
                  </div>

                  {/* Category Dropdown */}
                  <div className="sm:w-36">
                    <label htmlFor="task-category-select" className="sr-only">
                      Category
                    </label>
                    <select
                      id="task-category-select"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as Category)}
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 transition-colors cursor-pointer"
                    >
                      <option value="Work">Work</option>
                      <option value="Personal">Personal</option>
                      <option value="Study">Study</option>
                    </select>
                  </div>

                  {/* Priority Dropdown */}
                  <div className="sm:w-40">
                    <label htmlFor="task-priority-select" className="sr-only">
                      Priority
                    </label>
                    <select
                      id="task-priority-select"
                      value={newPriority}
                      onChange={(e) => setNewPriority(e.target.value as Priority)}
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 transition-colors cursor-pointer"
                    >
                      <option value="Low">Low Priority</option>
                      <option value="Medium">Medium Priority</option>
                      <option value="High">High Priority</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || !newTitle.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{isSubmitting ? 'Adding...' : 'Add Task'}</span>
                  </button>
                </div>

                {/* Quick Segmented Priority Selector */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-500">Quick Priority:</span>
                    <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                      {(['Low', 'Medium', 'High'] as const).map((p) => {
                        const active = newPriority === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setNewPriority(p)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                              active
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {p}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <span className="text-slate-400 hidden sm:inline">
                    Max {MAX_TITLE_LENGTH} characters · Press Enter to add
                  </span>
                </div>
              </form>
            </section>

            {/* Filter Bar: Status Tabs, Search Input & Counter */}
            <section className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
              {/* Segmented Status Filter Tabs */}
              <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-lg w-fit">
                {(['all', 'active', 'completed'] as const).map((tab) => {
                  const isActive = statusFilter === tab;
                  const label = tab === 'all' ? 'All' : tab === 'active' ? 'Active' : 'Completed';
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Keyword Search Bar */}
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  maxLength={100}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by task title, category, or priority..."
                  className="w-full pl-9 pr-3.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 transition-colors"
                />
              </div>

              {/* Active/Total Task Counter & Clear Completed Button */}
              <div className="flex items-center justify-between md:justify-end gap-4 text-xs">
                <span className="font-mono tabular-nums font-medium text-slate-600 whitespace-nowrap">
                  {activeCount} active / {todos.length} total
                </span>
                <button
                  type="button"
                  onClick={handleClearCompleted}
                  disabled={completedCount === 0}
                  className="font-semibold text-red-600 hover:text-red-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Clear Completed
                </button>
              </div>
            </section>

            {/* Task List */}
            <section className="bg-white border border-slate-200/90 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {loading ? (
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-12 bg-slate-100/80 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : filteredTodos.length === 0 ? (
                <div className="p-14 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">
                    {todos.length === 0
                      ? 'Your task workspace is empty'
                      : 'No matching tasks found'}
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                    {todos.length === 0
                      ? 'Create a task above with a category and priority level to organize your schedule.'
                      : 'Try clearing your search filter or switching priority and category views.'}
                  </p>
                  {(statusFilter !== 'all' ||
                    categoryFilter !== 'All' ||
                    priorityFilter !== 'All' ||
                    searchQuery) && (
                    <div className="pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setStatusFilter('all');
                          setCategoryFilter('All');
                          setPriorityFilter('All');
                          setSearchQuery('');
                        }}
                        className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                      >
                        Reset All Filters
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                filteredTodos.map((todo) => {
                  const isEditing = editingId === todo.id;
                  return (
                    <div
                      key={todo.id}
                      className="group px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/90 transition-colors"
                    >
                      <div className="flex items-center gap-3.5 flex-1 min-w-0">
                        {/* Custom Accessible Checkbox Button */}
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={todo.is_completed}
                          onClick={() => handleToggleComplete(todo)}
                          aria-label={`Mark "${todo.title}" as ${
                            todo.is_completed ? 'incomplete' : 'completed'
                          }`}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                            todo.is_completed
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-300 hover:border-slate-500 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>

                        {isEditing ? (
                          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 min-w-0">
                            <input
                              ref={editInputRef}
                              type="text"
                              maxLength={MAX_TITLE_LENGTH}
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => handleEditKeyDown(e, todo)}
                              className="flex-1 min-w-[180px] px-3 py-1.5 text-sm bg-white border border-slate-900 rounded-md text-slate-900 focus:outline-none"
                            />
                            <select
                              value={editingPriority}
                              onChange={(e) => setEditingPriority(e.target.value as Priority)}
                              aria-label="Edit Priority"
                              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-slate-900"
                            >
                              <option value="Low">Low Priority</option>
                              <option value="Medium">Medium Priority</option>
                              <option value="High">High Priority</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => saveEditing(todo)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditing}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="min-w-0 flex-1">
                            <p
                              onDoubleClick={() => startEditing(todo)}
                              className={`text-sm font-medium truncate transition-colors ${
                                todo.is_completed
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-900'
                              }`}
                            >
                              {todo.title}
                            </p>
                            {/* Clean Unboxed Metadata with Typographic Separators */}
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                              <span className="font-medium text-slate-600">
                                {todo.category || 'Work'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className={getPriorityTextStyle(todo.priority || 'Medium')}>
                                {todo.priority || 'Medium'} Priority
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatTimestamp(todo.created_at)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditing(todo)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTodo(todo)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
