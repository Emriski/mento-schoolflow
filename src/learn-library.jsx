import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { LearnPdfReader } from "./learn-pdf-reader.jsx";
import { LearnScriptureHub } from "./learn-scripture-hub.jsx";
import { LearnPracticalHub } from "./learn-practical-hub.jsx";
import {
  AUDIENCE_SCOPES,
  DOCUMENT_ROLES,
  EDUCATION_LEVELS,
  EXAM_TYPES,
  LEARN_MAX_FILE_SIZE_BYTES,
  LICENSE_TYPES,
  TERM_LABELS,
  buildContinueLearningList,
  buildLearnBreadcrumbs,
  buildLearnReadingStorageKey,
  buildPersonalLibraryData,
  compactReadingStateForSync,
  computeReadingProgressPercent,
  filterLearnResources,
  formatFileSize,
  getDocumentRoleLabel,
  getEducationLevelLabel,
  getLearnFirstName,
  getLicenseTypeLabel,
  isSafeSignedReadUrl,
  mergeReadingStates,
  normalizeReadingEntry,
  recordResourceProgress,
  resolveClassEducationLevel,
  toggleResourceBookmark,
  toggleResourceSaved,
  validatePdfUploadCandidate,
} from "./learn-utils.js";

function CategoryIcon({ categoryKey }) {
  if (categoryKey === "past_questions" || categoryKey === "exam") {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="9" y1="13" x2="15" y2="13" />
        <line x1="9" y1="17" x2="13" y2="17" />
      </svg>
    );
  }
  if (categoryKey === "practical_videos" || categoryKey === "lab") {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 3h6" />
        <path d="M10 3v6.2l-4.7 8.1A2 2 0 0 0 7 20.3h10a2 2 0 0 0 1.7-3L14 9.2V3" />
      </svg>
    );
  }
  if (categoryKey === "scripture" || categoryKey === "scroll") {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </svg>
    );
  }
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
    </svg>
  );
}

function getCategoryAccentKey(collectionType) {
  if (collectionType === "past_questions") return "past";
  if (collectionType === "practical_videos") return "practical";
  if (collectionType === "scripture") return "scripture";
  return "ebooks";
}

function uploadFileWithProgress(signedUrl, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.setRequestHeader("x-upsert", "false");

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        let errText = "File upload failed.";
        try {
          const parsed = JSON.parse(xhr.responseText || "{}");
          errText = parsed?.message || parsed?.error || errText;
        } catch {
          // keep generic
        }
        reject(new Error(errText));
      }
    };
    xhr.onerror = () =>
      reject(new Error("Network error while uploading PDF. Please check your connection and try again."));
    xhr.onabort = () => reject(new Error("Upload was cancelled."));
    xhr.send(file);
  });
}

function SchoolFlowLearnApp({
  portalMode = "staff",
  getAccessToken,
  getSchoolId,
  getUserName,
  getUserId,
  onNotify,
  onBootstrapData,
  onOpenAssignments,
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [data, setData] = useState(null);

  // Top-level Learn section: home | browse | personal | scripture | practical
  const [activeSection, setActiveSection] = useState("home");
  const [personalTab, setPersonalTab] = useState("saved"); // saved | bookmarks | history | recent

  // Navigation hierarchy state (for E-books, Past Questions, & custom collections)
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [selectedLevel, setSelectedLevel] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("");
  const [selectedYear, setSelectedYear] = useState("");

  // Discovery filters
  const [discoveryCollectionId, setDiscoveryCollectionId] = useState("");
  const [discoverySubject, setDiscoverySubject] = useState("");
  const [discoveryClassId, setDiscoveryClassId] = useState("");
  const [discoveryDocRole, setDiscoveryDocRole] = useState("");
  const [termFilter, setTermFilter] = useState("");
  const [examTypeFilter, setExamTypeFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // all | pending_review | my_uploads
  const [selectedResourceId, setSelectedResourceId] = useState("");

  // Per-user reading state (instant device-local cache + cross-device account sync)
  const [readingState, setReadingState] = useState({});
  const [syncStatus, setSyncStatus] = useState("idle"); // idle | syncing | synced | offline
  const syncTimerRef = useRef(null);
  const pendingSyncStateRef = useRef(null);
  const hydratedSyncScopeRef = useRef("");

  // Modals & reader state
  const [readerState, setReaderState] = useState(null); // { resource, signedUrl, canDownload, filename, initialPage }
  const [openingReaderId, setOpeningReaderId] = useState("");
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showAdminDrawer, setShowAdminDrawer] = useState(false);

  // Moderation & delete inline state (zero window.confirm)
  const [rejectingId, setRejectingId] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [busyAction, setBusyAction] = useState("");

  // Related document linking state
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkType, setLinkType] = useState("marking_scheme");

  // Upload form state
  const [uploadForm, setUploadForm] = useState({
    collectionId: "",
    title: "",
    description: "",
    educationLevel: "junior_secondary",
    classIds: [],
    subjectId: "",
    subjectName: "",
    documentRole: "primary",
    academicYear: String(new Date().getFullYear()),
    termLabel: "",
    examType: "",
    authorOrSource: "",
    licenseType: "school_authored",
    tags: "",
    audienceScope: "specific_classes",
    visibleToParents: false,
    allowDownload: false,
    linkedResourceId: "",
  });
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);

  // Edit metadata modal state
  const [editingResource, setEditingResource] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Replace PDF modal state
  const [replacingResource, setReplacingResource] = useState(null);
  const [replaceFile, setReplaceFile] = useState(null);
  const [replaceProgress, setReplaceProgress] = useState(0);
  const [replaceStatusText, setReplaceStatusText] = useState("");
  const [replaceError, setReplaceError] = useState("");
  const [replacing, setReplacing] = useState(false);

  // Admin custom collection form
  const [newCollectionForm, setNewCollectionForm] = useState({
    title: "",
    description: "",
    collectionType: "general",
  });

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const notify = useCallback(
    (msg, type = "info") => {
      if (typeof onNotify === "function") {
        onNotify(msg, type);
      }
    },
    [onNotify]
  );

  const apiCall = useCallback(
    async (method, path, body = null) => {
      const token = await getAccessToken?.();
      if (!token) {
        throw new Error("Your session has expired. Please sign in again.");
      }
      const schoolId = getSchoolId?.() || "";
      const headers = {
        Authorization: `Bearer ${token}`,
        "x-schoolflow-portal": portalMode || "staff",
      };
      if (schoolId) headers["x-schoolflow-school-id"] = schoolId;
      if (body) headers["Content-Type"] = "application/json";

      const res = await fetch(path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = json?.error || json?.message || "Request failed.";
        const err = new Error(message);
        err.status = res.status;
        err.code = json?.code || "";
        err.diagnostic = json?.diagnostic || null;
        throw err;
      }
      return json;
    },
    [getAccessToken, getSchoolId, portalMode]
  );

  const loadLibrary = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError("");
      setErrorCode("");
      try {
        const payload = await apiCall("GET", "/api/learn?view=bootstrap");
        if (!mountedRef.current) return;
        setData(payload);
        onBootstrapData?.(payload);
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err?.message || "Unable to load SchoolFlow Learn.");
        setErrorCode(err?.code || "");
      } finally {
        if (mountedRef.current && !silent) setLoading(false);
      }
    },
    [apiCall, onBootstrapData]
  );

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  // Load & persist reading progress/bookmarks/saved state scoped to schoolId + userId
  const effectiveSchoolId = data?.schoolId || getSchoolId?.() || "";
  const effectiveUserId = data?.userId || getUserId?.() || "";
  const readingStorageKey = useMemo(
    () => buildLearnReadingStorageKey(effectiveSchoolId, effectiveUserId),
    [effectiveSchoolId, effectiveUserId]
  );

  useEffect(() => {
    if (!effectiveSchoolId) return;
    try {
      const raw = window.localStorage.getItem(readingStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      setReadingState(parsed && typeof parsed === "object" ? parsed : {});
    } catch {
      setReadingState({});
    }
  }, [readingStorageKey, effectiveSchoolId]);

  const pushReadingStateToCloud = useCallback(
    async (stateSnapshot) => {
      if (!stateSnapshot || typeof stateSnapshot !== "object" || !effectiveSchoolId) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (mountedRef.current) setSyncStatus("offline");
        return;
      }
      if (mountedRef.current) setSyncStatus("syncing");
      try {
        const compact = compactReadingStateForSync(stateSnapshot, { requireUuidKeys: true });
        await apiCall("POST", "/api/learn", {
          action: "sync_reading_state",
          state: compact,
        });
        pendingSyncStateRef.current = null;
        if (mountedRef.current) setSyncStatus("synced");
      } catch {
        if (mountedRef.current) setSyncStatus("offline");
      }
    },
    [apiCall, effectiveSchoolId]
  );

  const scheduleCloudSync = useCallback(
    (nextState, { delayMs = 1500 } = {}) => {
      pendingSyncStateRef.current = nextState;
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = setTimeout(() => {
        syncTimerRef.current = null;
        const snapshot = pendingSyncStateRef.current;
        if (snapshot) {
          pushReadingStateToCloud(snapshot);
        }
      }, delayMs);
    },
    [pushReadingStateToCloud]
  );

  const flushCloudSync = useCallback(() => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const snapshot = pendingSyncStateRef.current;
    if (snapshot) {
      pushReadingStateToCloud(snapshot);
    }
  }, [pushReadingStateToCloud]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, []);

  // Merge cloud-synced reading state returned by bootstrap with local cache once per school+user
  useEffect(() => {
    if (!data?.entitled || !effectiveSchoolId) return;
    const scopeKey = `${effectiveSchoolId}:${effectiveUserId || "anon"}`;
    if (hydratedSyncScopeRef.current === scopeKey) return;
    hydratedSyncScopeRef.current = scopeKey;

    const remoteState =
      data.readingState && typeof data.readingState === "object" ? data.readingState : {};
    let localState = {};
    try {
      const raw = window.localStorage.getItem(readingStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === "object") localState = parsed;
    } catch {
      localState = {};
    }

    const merged = mergeReadingStates(localState, remoteState);
    setReadingState(merged);
    try {
      window.localStorage.setItem(readingStorageKey, JSON.stringify(merged));
    } catch {
      // ignore localStorage quota errors
    }

    const localCompact = JSON.stringify(
      compactReadingStateForSync(merged, { requireUuidKeys: true })
    );
    const remoteCompact = JSON.stringify(
      compactReadingStateForSync(remoteState, { requireUuidKeys: true })
    );
    if (localCompact !== remoteCompact && Object.keys(merged).length > 0) {
      scheduleCloudSync(merged, { delayMs: 1400 });
    } else if (Object.keys(remoteState).length > 0) {
      setSyncStatus("synced");
    }
  }, [data?.entitled, data?.readingState, effectiveSchoolId, effectiveUserId, readingStorageKey, scheduleCloudSync]);

  const updateReadingState = useCallback(
    (updater, { syncDelayMs = 1500 } = {}) => {
      setReadingState((prev) => {
        const next = updater(prev || {});
        try {
          window.localStorage.setItem(readingStorageKey, JSON.stringify(next));
        } catch {
          // ignore localStorage quota errors
        }
        if (effectiveSchoolId) {
          scheduleCloudSync(next, { delayMs: syncDelayMs });
        }
        return next;
      });
    },
    [readingStorageKey, effectiveSchoolId, scheduleCloudSync]
  );

  const role = data?.role || (portalMode === "student" ? "student" : portalMode === "parent" ? "parent" : "teacher");
  const isAdmin = role === "admin" || role === "super_admin";
  const isHeadTeacher = role === "head_teacher";
  const isLeadership = isAdmin || isHeadTeacher;
  const isTeacher = role === "teacher";
  const canUpload = isLeadership || isTeacher;
  const firstName = useMemo(
    () => getLearnFirstName(getUserName?.() || "", role),
    [getUserName, role]
  );

  const collections = useMemo(() => data?.collections || [], [data]);
  const resources = useMemo(() => data?.resources || [], [data]);
  const classes = useMemo(() => data?.classes || [], [data]);
  const subjects = useMemo(() => data?.subjects || [], [data]);
  const teacherAssignedClassIds = useMemo(
    () => new Set(data?.teacherAssignedClassIds || []),
    [data]
  );

  const collectionMap = useMemo(
    () => new Map(collections.map((c) => [c.id, c])),
    [collections]
  );

  // Core 4 primary categories + any custom collections
  const primaryCategoryCollections = useMemo(() => {
    const ebooks = collections.find((c) => c.collection_type === "ebooks") || null;
    const pastQuestions = collections.find((c) => c.collection_type === "past_questions") || null;
    const practical = collections.find((c) => c.collection_type === "practical_videos") || null;
    const scripture = collections.find((c) => c.collection_type === "scripture") || null;
    return { ebooks, pastQuestions, practical, scripture };
  }, [collections]);

  const customCollections = useMemo(
    () =>
      collections.filter(
        (c) =>
          !["ebooks", "past_questions", "practical_videos", "scripture"].includes(c.collection_type)
      ),
    [collections]
  );

  const selectedCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId) || null,
    [collections, selectedCollectionId]
  );
  const selectedClassRow = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );
  const selectedResource = useMemo(
    () => resources.find((r) => r.id === selectedResourceId) || null,
    [resources, selectedResourceId]
  );

  const isPastQuestionsCollection = selectedCollection?.collection_type === "past_questions";

  const collectionCounts = useMemo(() => {
    const map = new Map();
    for (const r of resources) {
      if (r.approval_status === "archived") continue;
      map.set(r.collection_id, (map.get(r.collection_id) || 0) + 1);
    }
    return map;
  }, [resources]);

  // Derived Continue Learning & Personal Library (strictly cross-checked against live authorized resources)
  const continueLearningItems = useMemo(
    () => buildContinueLearningList(resources, readingState, 4),
    [resources, readingState]
  );

  const personalLibrary = useMemo(
    () => buildPersonalLibraryData(resources, readingState),
    [resources, readingState]
  );

  const personalCount =
    personalLibrary.savedItems.length + personalLibrary.bookmarkedPages.length;

  // Resources for Scripture & Practical hubs
  const scriptureResources = useMemo(() => {
    const colId = primaryCategoryCollections.scripture?.id;
    if (!colId) return [];
    return resources.filter((r) => r.collection_id === colId && r.approval_status !== "archived");
  }, [resources, primaryCategoryCollections.scripture]);

  const practicalResources = useMemo(() => {
    const colId = primaryCategoryCollections.practical?.id;
    if (!colId) return [];
    return resources.filter((r) => r.collection_id === colId && r.approval_status !== "archived");
  }, [resources, primaryCategoryCollections.practical]);

  // Distinct subject list from school subjects + existing resources
  const availableSubjectNames = useMemo(() => {
    const set = new Set();
    for (const s of subjects) {
      if (s?.name) set.add(s.name.trim());
    }
    for (const r of resources) {
      if (r?.subject_name) set.add(r.subject_name.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [subjects, resources]);

  // Resources filtered for Browse / Search / Moderation / My Uploads
  const discoveryResources = useMemo(() => {
    let list = resources.filter((r) => r.approval_status !== "archived");
    if (statusFilter === "pending_review") {
      list = list.filter((r) => r.approval_status === "pending_review");
    } else if (statusFilter === "my_uploads") {
      list = effectiveUserId
        ? list.filter((r) => r.uploaded_by === effectiveUserId)
        : list.filter((r) => r.approval_status !== "approved" || r.uploaded_by);
    }
    return filterLearnResources(list, {
      collectionId: discoveryCollectionId,
      subjectName: discoverySubject,
      classId: discoveryClassId,
      documentRole: discoveryDocRole,
      query: searchQuery,
    });
  }, [
    resources,
    statusFilter,
    effectiveUserId,
    discoveryCollectionId,
    discoverySubject,
    discoveryClassId,
    discoveryDocRole,
    searchQuery,
  ]);

  // Hierarchical drill-down memos (preserved for E-books, Past Questions, & Custom Collections)
  const scopedDrillResources = useMemo(() => {
    return filterLearnResources(
      resources.filter((r) => r.approval_status !== "archived"),
      {
        collectionId: selectedCollectionId,
        educationLevel: selectedLevel,
        classId: selectedClassId,
        subjectName: selectedSubject,
        academicYear: selectedYear,
        termLabel: termFilter,
        examType: examTypeFilter,
      }
    );
  }, [
    resources,
    selectedCollectionId,
    selectedLevel,
    selectedClassId,
    selectedSubject,
    selectedYear,
    termFilter,
    examTypeFilter,
  ]);

  const levelsInCollection = useMemo(() => {
    if (!selectedCollectionId) return [];
    const inCol = resources.filter(
      (r) => r.collection_id === selectedCollectionId && r.approval_status !== "archived"
    );
    return EDUCATION_LEVELS.map((lvl) => ({
      ...lvl,
      count: inCol.filter((r) => r.education_level === lvl.key).length,
      classCount: classes.filter((c) => resolveClassEducationLevel(c) === lvl.key).length,
    })).filter((lvl) => lvl.count > 0 || (isLeadership && lvl.classCount > 0));
  }, [selectedCollectionId, resources, classes, isLeadership]);

  const classesInLevel = useMemo(() => {
    if (!selectedCollectionId || !selectedLevel) return [];
    const inLevel = resources.filter(
      (r) =>
        r.collection_id === selectedCollectionId &&
        r.education_level === selectedLevel &&
        r.approval_status !== "archived"
    );
    return classes
      .filter((c) => resolveClassEducationLevel(c) === selectedLevel)
      .map((c) => ({
        ...c,
        count: inLevel.filter(
          (r) =>
            r.audience_scope === "all_students" ||
            (Array.isArray(r.class_ids) && r.class_ids.includes(c.id))
        ).length,
      }))
      .filter((c) => {
        if (role === "student" && data?.studentClassId) {
          return c.id === data.studentClassId;
        }
        return c.count > 0 || isLeadership;
      });
  }, [
    selectedCollectionId,
    selectedLevel,
    resources,
    classes,
    role,
    data?.studentClassId,
    isLeadership,
  ]);

  const subjectsInScope = useMemo(() => {
    if (!selectedCollectionId || !selectedLevel) return [];
    const list = filterLearnResources(resources, {
      collectionId: selectedCollectionId,
      educationLevel: selectedLevel,
      classId: selectedClassId,
    }).filter((r) => r.approval_status !== "archived");

    const counts = new Map();
    for (const r of list) {
      const label = (r.subject_name || "General").trim();
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedCollectionId, selectedLevel, selectedClassId, resources]);

  const yearsInSubject = useMemo(() => {
    if (!isPastQuestionsCollection || !selectedSubject) return [];
    const list = filterLearnResources(resources, {
      collectionId: selectedCollectionId,
      educationLevel: selectedLevel,
      classId: selectedClassId,
      subjectName: selectedSubject,
    }).filter((r) => r.approval_status !== "archived");

    const counts = new Map();
    for (const r of list) {
      const yr = (r.academic_year || "Unspecified Year").trim();
      counts.set(yr, (counts.get(yr) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => b.year.localeCompare(a.year));
  }, [
    isPastQuestionsCollection,
    selectedCollectionId,
    selectedLevel,
    selectedClassId,
    selectedSubject,
    resources,
  ]);

  const breadcrumbs = useMemo(
    () =>
      buildLearnBreadcrumbs({
        collection: selectedCollection,
        levelKey: selectedLevel,
        classRow: selectedClassRow,
        subjectName: selectedSubject,
        academicYear: selectedYear,
        resourceTitle: selectedResource?.title || "",
      }),
    [
      selectedCollection,
      selectedLevel,
      selectedClassRow,
      selectedSubject,
      selectedYear,
      selectedResource,
    ]
  );

  // Recent school resources preview for Home
  const recentSchoolResources = useMemo(() => {
    return resources
      .filter((r) => r.approval_status === "approved")
      .slice(0, 6);
  }, [resources]);

  const resetDrillDown = () => {
    setSelectedCollectionId("");
    setSelectedLevel("");
    setSelectedClassId("");
    setSelectedSubject("");
    setSelectedYear("");
    setTermFilter("");
    setExamTypeFilter("");
    setSelectedResourceId("");
  };

  const navigateSection = (section, { status = "all", clearSearch = false } = {}) => {
    resetDrillDown();
    setShowAdminDrawer(false);
    setStatusFilter(status);
    if (clearSearch) {
      setSearchQuery("");
      setDiscoveryCollectionId("");
      setDiscoverySubject("");
      setDiscoveryClassId("");
      setDiscoveryDocRole("");
    }
    setActiveSection(section);
  };

  const handleBreadcrumbClick = (step) => {
    setSelectedResourceId("");
    setStatusFilter("all");
    if (step === "home") {
      resetDrillDown();
      setActiveSection("home");
    } else if (step === "collection") {
      setSelectedLevel("");
      setSelectedClassId("");
      setSelectedSubject("");
      setSelectedYear("");
      setTermFilter("");
      setExamTypeFilter("");
    } else if (step === "level") {
      setSelectedClassId("");
      setSelectedSubject("");
      setSelectedYear("");
      setTermFilter("");
      setExamTypeFilter("");
    } else if (step === "class") {
      setSelectedSubject("");
      setSelectedYear("");
      setTermFilter("");
      setExamTypeFilter("");
    } else if (step === "subject") {
      setSelectedYear("");
      setTermFilter("");
      setExamTypeFilter("");
    } else if (step === "year") {
      setSelectedResourceId("");
    }
  };

  const openResourceInReader = async (resource, explicitPage = null) => {
    if (!resource?.id) return;
    setOpeningReaderId(resource.id);
    const savedEntry = normalizeReadingEntry(readingState[resource.id]);
    const startPage = Math.max(
      1,
      Math.floor(Number(explicitPage || savedEntry.lastPage || 1))
    );
    try {
      const resp = await apiCall("POST", "/api/learn", {
        action: "read_url",
        resourceId: resource.id,
        download: false,
      });
      if (!isSafeSignedReadUrl(resp.signedUrl)) {
        throw new Error("Secure document link could not be verified.");
      }
      setReaderState({
        resource,
        signedUrl: resp.signedUrl,
        expiresIn: Number(resp.expiresIn) || 300,
        canDownload: Boolean(resp.canDownload),
        filename: resp.filename || resource.original_filename,
        initialPage: startPage,
      });
      updateReadingState((prev) =>
        recordResourceProgress(prev, resource.id, {
          page: startPage,
          totalPages: savedEntry.totalPages,
        })
      );
    } catch (err) {
      notify(err?.message || "Could not open this PDF.", "error");
    } finally {
      setOpeningReaderId("");
    }
  };

  const downloadResourcePdf = async (resource) => {
    if (!resource?.id) return;
    try {
      const resp = await apiCall("POST", "/api/learn", {
        action: "read_url",
        resourceId: resource.id,
        download: true,
      });
      if (!isSafeSignedReadUrl(resp.signedUrl)) {
        throw new Error("Download link unavailable.");
      }
      const a = document.createElement("a");
      a.href = resp.signedUrl;
      a.download = resp.filename || resource.original_filename || "resource.pdf";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      notify(err?.message || "Could not download this PDF.", "error");
    }
  };

  const handleToggleSaveResource = (resourceId) => {
    const wasSaved = Boolean(normalizeReadingEntry(readingState[resourceId]).saved);
    updateReadingState((prev) => toggleResourceSaved(prev, resourceId), { syncDelayMs: 700 });
    notify(
      wasSaved ? "Removed from Personal Library." : "Saved to Personal Library.",
      "info"
    );
  };

  const handleToggleBookmarkPage = (resourceId, page) => {
    const hadBookmark = normalizeReadingEntry(readingState[resourceId]).bookmarkedPages.includes(
      page
    );
    updateReadingState((prev) => toggleResourceBookmark(prev, resourceId, page), { syncDelayMs: 700 });
    notify(
      hadBookmark ? `Removed bookmark on page ${page}.` : `Bookmarked page ${page}.`,
      "info"
    );
  };

  const handleReaderProgressChange = useCallback(
    (page, totalPages) => {
      const resId = readerState?.resource?.id;
      if (!resId) return;
      updateReadingState(
        (prev) => recordResourceProgress(prev, resId, { page, totalPages }),
        { syncDelayMs: 2500 }
      );
    },
    [readerState?.resource?.id, updateReadingState]
  );

  const openUploadModalWithContext = (forcedCollectionId = "") => {
    const firstActiveCol =
      collections.find((c) => c.id === forcedCollectionId) ||
      collections.find((c) => c.id === selectedCollectionId && !c.is_coming_soon) ||
      collections.find((c) => !c.is_coming_soon && c.is_active !== false);
    const defaultClasses = selectedClassId
      ? [selectedClassId]
      : isTeacher
        ? [...teacherAssignedClassIds].slice(0, 1)
        : [];
    const defaultLevel =
      selectedLevel ||
      (defaultClasses[0]
        ? resolveClassEducationLevel(classes.find((c) => c.id === defaultClasses[0]))
        : "junior_secondary");

    setUploadForm({
      collectionId: firstActiveCol?.id || "",
      title: "",
      description: "",
      educationLevel: defaultLevel,
      classIds: defaultClasses,
      subjectId: "",
      subjectName: selectedSubject || "",
      documentRole:
        firstActiveCol?.collection_type === "past_questions" ? "question_paper" : "primary",
      academicYear: selectedYear || String(new Date().getFullYear()),
      termLabel: "",
      examType: "",
      authorOrSource: "",
      licenseType: "school_authored",
      tags: "",
      audienceScope: "specific_classes",
      visibleToParents: false,
      allowDownload: Boolean(data?.entitlement?.allow_student_downloads),
      linkedResourceId: "",
    });
    setUploadFile(null);
    setUploadProgress(0);
    setUploadStatusText("");
    setUploadError("");
    setShowUploadModal(true);
  };

  const handleFileChange = async (e) => {
    setUploadError("");
    const file = e.target.files?.[0] || null;
    if (!file) {
      setUploadFile(null);
      return;
    }
    try {
      const headerBuf = await file.slice(0, 5).arrayBuffer();
      const headerBytes = new Uint8Array(headerBuf);
      const check = validatePdfUploadCandidate(
        {
          filename: file.name,
          mimeType: file.type,
          fileSizeBytes: file.size,
          headerBytes,
        },
        { maxBytes: data?.entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES }
      );
      if (!check.valid) {
        setUploadFile(null);
        setUploadError(check.error);
        return;
      }
      setUploadFile(file);
      if (!uploadForm.title.trim()) {
        const cleanTitle = file.name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ").trim();
        setUploadForm((prev) => ({ ...prev, title: cleanTitle.slice(0, 120) }));
      }
    } catch {
      setUploadFile(null);
      setUploadError("Could not read the selected file. Please choose a valid PDF.");
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (uploading) return;
    setUploadError("");

    if (!uploadForm.collectionId) {
      setUploadError("Please select a library collection.");
      return;
    }
    if (uploadForm.title.trim().length < 2) {
      setUploadError("Please enter a title of at least 2 characters.");
      return;
    }
    if (uploadForm.audienceScope === "specific_classes" && !uploadForm.classIds.length) {
      setUploadError("Please choose at least one class.");
      return;
    }
    if (!uploadFile) {
      setUploadError("Please select a PDF file to upload.");
      return;
    }

    const col = collections.find((c) => c.id === uploadForm.collectionId);
    const resolvedResourceType =
      uploadForm.documentRole === "marking_scheme"
        ? "marking_scheme"
        : uploadForm.documentRole === "solution"
          ? "solution"
          : col?.collection_type === "past_questions"
            ? "past_question"
            : "pdf_book";

    setUploading(true);
    setUploadProgress(5);
    setUploadStatusText("Validating file and requesting secure upload slot…");
    try {
      const intent = await apiCall("POST", "/api/learn", {
        action: "upload_intent",
        collectionId: uploadForm.collectionId,
        filename: uploadFile.name,
        mimeType: uploadFile.type || "application/pdf",
        fileSizeBytes: uploadFile.size,
        audienceScope: uploadForm.audienceScope,
        classIds: uploadForm.classIds,
      });

      setUploadStatusText("Uploading PDF to private school storage…");
      await uploadFileWithProgress(intent.signedUploadUrl, uploadFile, (pct) => {
        setUploadProgress(Math.max(10, Math.min(92, pct)));
      });

      setUploadProgress(95);
      setUploadStatusText("Verifying PDF and saving library record…");

      const selectedSubjObj = subjects.find((s) => s.id === uploadForm.subjectId);
      const finalResp = await apiCall("POST", "/api/learn", {
        action: "finalize_upload",
        resourceId: intent.resourceId,
        storagePath: intent.storagePath,
        collectionId: uploadForm.collectionId,
        filename: uploadFile.name,
        mimeType: "application/pdf",
        fileSizeBytes: uploadFile.size,
        title: uploadForm.title.trim(),
        description: uploadForm.description.trim(),
        resourceType: resolvedResourceType,
        documentRole: uploadForm.documentRole,
        educationLevel: uploadForm.educationLevel,
        classIds: uploadForm.classIds,
        subjectId: uploadForm.subjectId || null,
        subjectName: (selectedSubjObj?.name || uploadForm.subjectName || "").trim(),
        academicYear: uploadForm.academicYear.trim(),
        termLabel: uploadForm.termLabel.trim(),
        examType: uploadForm.examType.trim(),
        authorOrSource: uploadForm.authorOrSource.trim(),
        licenseType: uploadForm.licenseType,
        tags: uploadForm.tags,
        audienceScope: uploadForm.audienceScope,
        visibleToParents: uploadForm.visibleToParents,
        allowDownload: uploadForm.allowDownload,
        linkedResourceId: uploadForm.linkedResourceId || "",
      });

      setUploadProgress(100);
      setShowUploadModal(false);
      notify(
        finalResp.approvalStatus === "approved"
          ? "Resource uploaded and published to SchoolFlow Learn."
          : "Resource uploaded and sent to school leadership for approval.",
        "success"
      );
      await loadLibrary({ silent: true });
    } catch (err) {
      setUploadError(err?.message || "Upload failed. No library record was created.");
    } finally {
      setUploading(false);
    }
  };

  const handleReviewAction = async (resourceId, decision, reason = "") => {
    setBusyAction(`review:${resourceId}`);
    try {
      await apiCall("POST", "/api/learn", {
        action: "review_resource",
        resourceId,
        decision,
        reason,
      });
      setRejectingId("");
      setRejectReason("");
      notify(
        decision === "approved"
          ? "Resource approved and visible to its assigned audience."
          : decision === "rejected"
            ? "Resource rejected."
            : "Resource status updated.",
        "success"
      );
      await loadLibrary({ silent: true });
    } catch (err) {
      notify(err?.message || "Could not update resource status.", "error");
    } finally {
      setBusyAction("");
    }
  };

  const handleDeleteResource = async (resourceId) => {
    setBusyAction(`delete:${resourceId}`);
    try {
      await apiCall("POST", "/api/learn", {
        action: "delete_resource",
        resourceId,
      });
      setConfirmDeleteId("");
      setSelectedResourceId("");
      notify("Resource deleted from SchoolFlow Learn.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      notify(err?.message || "Could not delete resource.", "error");
    } finally {
      setBusyAction("");
    }
  };

  const openEditModal = (resource) => {
    if (!resource?.id) return;
    setEditingResource(resource);
    setEditForm({
      collectionId: resource.collection_id || "",
      title: resource.title || "",
      description: resource.description || "",
      educationLevel: resource.education_level || "junior_secondary",
      classIds: Array.isArray(resource.class_ids) ? [...resource.class_ids] : [],
      subjectId: resource.subject_id || "",
      subjectName: resource.subject_name || "",
      documentRole: resource.document_role || "primary",
      academicYear: resource.academic_year || "",
      termLabel: resource.term_label || "",
      examType: resource.exam_type || "",
      authorOrSource: resource.author_or_source || "",
      licenseType: resource.license_type || "school_authored",
      tags: Array.isArray(resource.tags) ? resource.tags.join(", ") : "",
      audienceScope: resource.audience_scope || "specific_classes",
      visibleToParents: Boolean(resource.visible_to_parents),
      allowDownload: Boolean(resource.allow_download),
    });
    setEditError("");
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingResource?.id || !editForm || savingEdit) return;
    setEditError("");
    if (editForm.title.trim().length < 2) {
      setEditError("Please enter a title of at least 2 characters.");
      return;
    }
    if (editForm.audienceScope === "specific_classes" && !editForm.classIds.length) {
      setEditError("Please choose at least one class.");
      return;
    }
    const col = collections.find((c) => c.id === editForm.collectionId);
    const resolvedResourceType =
      editForm.documentRole === "marking_scheme"
        ? "marking_scheme"
        : editForm.documentRole === "solution"
          ? "solution"
          : col?.collection_type === "past_questions"
            ? "past_question"
            : "pdf_book";
    const selectedSubjObj = subjects.find((s) => s.id === editForm.subjectId);

    setSavingEdit(true);
    try {
      await apiCall("POST", "/api/learn", {
        action: "update_resource",
        resourceId: editingResource.id,
        collectionId: editForm.collectionId,
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        resourceType: resolvedResourceType,
        documentRole: editForm.documentRole,
        educationLevel: editForm.educationLevel,
        classIds: editForm.classIds,
        subjectId: editForm.subjectId || null,
        subjectName: (selectedSubjObj?.name || editForm.subjectName || "").trim(),
        academicYear: editForm.academicYear.trim(),
        termLabel: editForm.termLabel.trim(),
        examType: editForm.examType.trim(),
        authorOrSource: editForm.authorOrSource.trim(),
        licenseType: editForm.licenseType,
        tags: editForm.tags,
        audienceScope: editForm.audienceScope,
        visibleToParents: editForm.visibleToParents,
        allowDownload: isLeadership ? editForm.allowDownload : Boolean(editingResource.allow_download),
      });
      setEditingResource(null);
      setEditForm(null);
      notify("Resource details updated.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      setEditError(err?.message || "Could not update resource details.");
    } finally {
      setSavingEdit(false);
    }
  };

  const openReplaceModal = (resource) => {
    if (!resource?.id) return;
    setReplacingResource(resource);
    setReplaceFile(null);
    setReplaceProgress(0);
    setReplaceStatusText("");
    setReplaceError("");
  };

  const handleReplaceFileChange = async (e) => {
    setReplaceError("");
    const file = e.target.files?.[0] || null;
    if (!file) {
      setReplaceFile(null);
      return;
    }
    try {
      const headerBuf = await file.slice(0, 5).arrayBuffer();
      const headerBytes = new Uint8Array(headerBuf);
      const check = validatePdfUploadCandidate(
        {
          filename: file.name,
          mimeType: file.type,
          fileSizeBytes: file.size,
          headerBytes,
        },
        { maxBytes: data?.entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES }
      );
      if (!check.valid) {
        setReplaceFile(null);
        setReplaceError(check.error);
        return;
      }
      setReplaceFile(file);
    } catch {
      setReplaceFile(null);
      setReplaceError("Could not read the selected file. Please choose a valid PDF.");
    }
  };

  const handleReplaceSubmit = async (e) => {
    e.preventDefault();
    if (!replacingResource?.id || replacing) return;
    setReplaceError("");
    if (!replaceFile) {
      setReplaceError("Please choose a replacement PDF file.");
      return;
    }
    setReplacing(true);
    setReplaceProgress(5);
    setReplaceStatusText("Validating replacement PDF and reserving secure slot…");
    try {
      const intent = await apiCall("POST", "/api/learn", {
        action: "replace_intent",
        resourceId: replacingResource.id,
        filename: replaceFile.name,
        mimeType: replaceFile.type || "application/pdf",
        fileSizeBytes: replaceFile.size,
      });

      setReplaceStatusText("Uploading replacement PDF to private school storage…");
      await uploadFileWithProgress(intent.signedUploadUrl, replaceFile, (pct) => {
        setReplaceProgress(Math.max(10, Math.min(92, pct)));
      });

      setReplaceProgress(95);
      setReplaceStatusText("Verifying PDF signature and replacing file…");
      await apiCall("POST", "/api/learn", {
        action: "finalize_replace",
        resourceId: replacingResource.id,
        intentResourceId: intent.intentResourceId,
        storagePath: intent.storagePath,
        filename: replaceFile.name,
        mimeType: "application/pdf",
        fileSizeBytes: replaceFile.size,
      });

      setReplaceProgress(100);
      setReplacingResource(null);
      setReplaceFile(null);
      notify("PDF replaced securely.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      setReplaceError(err?.message || "Could not replace the PDF file.");
    } finally {
      setReplacing(false);
    }
  };

  const handleLinkResource = async (sourceId) => {
    if (!linkTargetId) return;
    setBusyAction("link");
    try {
      await apiCall("POST", "/api/learn", {
        action: "link_resource",
        sourceResourceId: sourceId,
        targetResourceId: linkTargetId,
        linkType,
      });
      setLinkTargetId("");
      notify("Related document linked.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      notify(err?.message || "Could not link documents.", "error");
    } finally {
      setBusyAction("");
    }
  };

  const handleUnlinkResource = async (linkId) => {
    setBusyAction(`unlink:${linkId}`);
    try {
      await apiCall("POST", "/api/learn", {
        action: "unlink_resource",
        linkId,
      });
      notify("Document link removed.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      notify(err?.message || "Could not remove document link.", "error");
    } finally {
      setBusyAction("");
    }
  };

  const handleSettingToggle = async (field, value) => {
    setBusyAction(`setting:${field}`);
    try {
      await apiCall("POST", "/api/learn", {
        action: "update_settings",
        [field]: value,
      });
      notify("SchoolFlow Learn settings updated.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      notify(err?.message || "Could not save setting.", "error");
    } finally {
      setBusyAction("");
    }
  };

  const handleCreateCollection = async (e) => {
    e.preventDefault();
    if (newCollectionForm.title.trim().length < 2) return;
    setBusyAction("save_collection");
    try {
      await apiCall("POST", "/api/learn", {
        action: "save_collection",
        title: newCollectionForm.title.trim(),
        description: newCollectionForm.description.trim(),
        collectionType: newCollectionForm.collectionType,
      });
      setNewCollectionForm({ title: "", description: "", collectionType: "general" });
      notify("New library collection created.", "success");
      await loadLibrary({ silent: true });
    } catch (err) {
      notify(err?.message || "Could not create collection.", "error");
    } finally {
      setBusyAction("");
    }
  };

  const handlePilotEntitlementChange = async (nextStatus) => {
    setBusyAction("pilot_entitlement");
    try {
      await apiCall("POST", "/api/learn", {
        action: "set_entitlement",
        schoolId: data?.schoolId,
        status: nextStatus,
        notes: "Staging pilot activation",
      });
      notify(`SchoolFlow Learn status set to ${nextStatus}.`, "success");
      await loadLibrary();
    } catch (err) {
      notify(err?.message || "Could not update SchoolFlow Learn entitlement.", "error");
    } finally {
      setBusyAction("");
    }
  };

  // Loading Skeleton State
  if (loading && !data) {
    return (
      <div className="sf-learn-shell" aria-busy="true" aria-label="Loading SchoolFlow Learn">
        <div className="sf-learn-skeleton-hero" />
        <div className="sf-learn-category-grid">
          <div className="sf-learn-skeleton-card" />
          <div className="sf-learn-skeleton-card" />
          <div className="sf-learn-skeleton-card" />
          <div className="sf-learn-skeleton-card" />
        </div>
      </div>
    );
  }

  // Error State
  if (error && !data) {
    const errorTitle =
      errorCode === "SUPABASE_ENVIRONMENT_MISMATCH"
        ? "Environment Configuration Mismatch"
        : errorCode === "LEARN_DB_PERMISSION_DENIED" || errorCode === "LEARN_ROLE_FORBIDDEN"
          ? "SchoolFlow Learn Access Denied"
          : errorCode === "LEARN_DB_UNREACHABLE"
            ? "SchoolFlow Learn Is Temporarily Unavailable"
            : errorCode === "LEARN_MIGRATION_PENDING" || errorCode === "LEARN_SCHEMA_MISMATCH"
              ? "SchoolFlow Learn Update Pending"
              : "Could not open SchoolFlow Learn";
    return (
      <div className="sf-learn-shell">
        <div className="sf-learn-empty-card">
          <div className="sf-learn-empty-icon" aria-hidden="true">
            <CategoryIcon categoryKey="books" />
          </div>
          <h3>{errorTitle}</h3>
          <p className="muted">{error}</p>
          <button type="button" className="sf-learn-btn-primary" onClick={() => loadLibrary()}>
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // Locked / Entitlement inactive state
  if (data && !data.entitled) {
    return (
      <div className="sf-learn-shell">
        <div className="sf-learn-locked-card">
          <div className="sf-learn-locked-icon" aria-hidden="true">
            <CategoryIcon categoryKey="books" />
          </div>
          <span className="sf-learn-kicker">Premium Add-On Module</span>
          <h2>SchoolFlow Learn — Digital Learning Library</h2>
          <p className="muted">
            SchoolFlow Learn gives your school a structured, private library for E-books, Textbooks,
            Past Questions, Practical Lessons, and Scripture Study with an in-app mobile PDF reader.
            It is provisioned separately from your Standard SchoolFlow subscription.
          </p>
          <div className="sf-learn-locked-meta">
            <span>
              Status: <strong>{data.entitlement?.status || "Inactive"}</strong>
            </span>
            <span>·</span>
            <span>
              School: <strong>{data.schoolName || "Your School"}</strong>
            </span>
          </div>
          {isAdmin ? (
            <p className="sf-learn-locked-hint">
              Contact Mento Solutions to activate SchoolFlow Learn for your school workspace.
            </p>
          ) : (
            <p className="sf-learn-locked-hint">
              Ask your school administrator about enabling SchoolFlow Learn for your school.
            </p>
          )}
          {data.isPlatformOwner ? (
            <div className="sf-learn-pilot-bar">
              <span>Platform Owner Staging Controls:</span>
              <button
                type="button"
                className="sf-learn-btn-primary"
                disabled={busyAction === "pilot_entitlement"}
                onClick={() => handlePilotEntitlementChange("active")}
              >
                {busyAction === "pilot_entitlement" ? "Activating…" : "Activate Learn for This School"}
              </button>
              <button
                type="button"
                className="sf-learn-btn-secondary"
                disabled={busyAction === "pilot_entitlement"}
                onClick={() => handlePilotEntitlementChange("trial")}
              >
                Start Learn Trial
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  // Parent access disabled by school settings
  if (data && role === "parent" && data.parentAccessEnabled === false) {
    return (
      <div className="sf-learn-shell">
        <div className="sf-learn-locked-card">
          <div className="sf-learn-locked-icon" aria-hidden="true">
            <CategoryIcon categoryKey="books" />
          </div>
          <span className="sf-learn-kicker">SchoolFlow Learn</span>
          <h2>Parent Library Access Is Not Enabled</h2>
          <p className="muted">
            Your school has not enabled parent read-only access to SchoolFlow Learn. Students can
            sign in through the Student Portal to access their assigned study resources.
          </p>
        </div>
      </div>
    );
  }

  // Reusable polished Resource Card
  const renderResourceCard = (res) => {
    const col = collectionMap.get(res.collection_id);
    const accentKey = getCategoryAccentKey(col?.collection_type);
    const readingEntry = normalizeReadingEntry(readingState[res.id]);
    const hasStarted = Boolean(readingEntry.lastOpenedAt && readingEntry.lastPage >= 1);
    const pct = computeReadingProgressPercent(readingEntry.lastPage, readingEntry.totalPages);

    const metaParts = [
      res.subject_name || "General",
      res.audience_scope === "all_students"
        ? "All Students"
        : res.audience_scope === "teachers_only"
          ? "Teachers Only"
          : res.audience_scope === "admin_only"
            ? "Leadership Only"
            : res.class_names?.length
              ? res.class_names.slice(0, 2).join(", ") +
                (res.class_names.length > 2 ? ` +${res.class_names.length - 2}` : "")
              : getEducationLevelLabel(res.education_level),
      "PDF",
      formatFileSize(res.file_size_bytes),
    ];
    if (res.academic_year && col?.collection_type === "past_questions") {
      metaParts.splice(2, 0, res.academic_year);
    }

    return (
      <article key={res.id} className="sf-learn-resource-card">
        <div className="sf-learn-resource-card-top">
          <span className={`sf-learn-card-category sf-learn-card-category--${accentKey}`}>
            {col?.title || "Library"}
            {res.document_role && res.document_role !== "primary"
              ? ` · ${getDocumentRoleLabel(res.document_role)}`
              : ""}
          </span>

          <div className="sf-learn-resource-card-top-right">
            {res.approval_status !== "approved" ? (
              <span className={`sf-learn-status sf-learn-status--${res.approval_status}`}>
                {res.approval_status.replace("_", " ")}
              </span>
            ) : null}
            <button
              type="button"
              className={`sf-learn-icon-btn ${readingEntry.saved ? "is-saved" : ""}`}
              onClick={() => handleToggleSaveResource(res.id)}
              aria-pressed={readingEntry.saved}
              aria-label={readingEntry.saved ? `Remove ${res.title} from saved` : `Save ${res.title}`}
              title={readingEntry.saved ? "Saved in Personal Library" : "Save to Personal Library"}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill={readingEntry.saved ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </button>
          </div>
        </div>

        <button
          type="button"
          className="sf-learn-resource-card-body"
          onClick={() => setSelectedResourceId(res.id)}
        >
          <h4 className="sf-learn-resource-card-title">{res.title}</h4>
          {res.description ? <p className="sf-learn-resource-desc">{res.description}</p> : null}
          <p className="sf-learn-resource-meta sf-num">{metaParts.filter(Boolean).join(" · ")}</p>
        </button>

        {hasStarted ? (
          <div className="sf-learn-card-progress">
            <div className="sf-learn-mini-progress-track">
              <div
                className="sf-learn-mini-progress-fill"
                style={{ width: `${pct || 8}%` }}
              />
            </div>
            <span className="sf-learn-card-progress-text sf-num">
              {readingEntry.totalPages > 0
                ? `Page ${readingEntry.lastPage} of ${readingEntry.totalPages} · ${pct}%`
                : `Last opened at page ${readingEntry.lastPage}`}
              {readingEntry.bookmarkedPages.length > 0
                ? ` · ${readingEntry.bookmarkedPages.length} ${
                    readingEntry.bookmarkedPages.length === 1 ? "bookmark" : "bookmarks"
                  }`
                : ""}
            </span>
          </div>
        ) : null}

        <div className="sf-learn-resource-card-actions">
          <button
            type="button"
            className="sf-learn-btn-ghost sf-learn-btn-compact"
            onClick={() => setSelectedResourceId(res.id)}
          >
            Details
          </button>
          <button
            type="button"
            className="sf-learn-btn-primary sf-learn-btn-compact"
            disabled={openingReaderId === res.id}
            onClick={() => openResourceInReader(res)}
          >
            {openingReaderId === res.id ? "Opening…" : hasStarted ? "Resume" : "Read"}
          </button>
        </div>
      </article>
    );
  };

  // Determine which drill-down stage we are on when inside a collection
  const inCollectionDrillDown = Boolean(selectedCollectionId && !selectedResource);
  let drillStage = "collections";
  if (inCollectionDrillDown) {
    if (!selectedLevel) {
      drillStage = "levels";
    } else if (!selectedClassId && classesInLevel.length > 0 && role !== "student") {
      drillStage = "classes";
    } else if (!selectedSubject) {
      drillStage = "subjects";
    } else if (isPastQuestionsCollection && !selectedYear) {
      drillStage = "years";
    } else {
      drillStage = "resources";
    }
  }

  const uploadableClasses = isTeacher
    ? classes.filter((c) => teacherAssignedClassIds.has(c.id))
    : classes;

  const selectedUploadCollection = collections.find((c) => c.id === uploadForm.collectionId);
  const uploadIsPastQuestions = selectedUploadCollection?.collection_type === "past_questions";
  const hasActiveDiscoveryFilters = Boolean(
    searchQuery.trim() ||
      discoveryCollectionId ||
      discoverySubject ||
      discoveryClassId ||
      discoveryDocRole ||
      statusFilter !== "all"
  );

  // Selected resource reading state & mutation permission
  const selectedResourceReading = selectedResource
    ? normalizeReadingEntry(readingState[selectedResource.id])
    : null;

  const canManageSelectedResource = Boolean(
    selectedResource &&
      (isLeadership ||
        (isTeacher &&
          effectiveUserId &&
          selectedResource.uploaded_by === effectiveUserId &&
          (selectedResource.approval_status === "pending_review" ||
            selectedResource.approval_status === "rejected")))
  );

  const requireTeacherApproval = Boolean(
    data?.entitlement?.require_teacher_approval ??
      !data?.entitlement?.trusted_teacher_publishing
  );

  const storageQuotaBytes =
    data?.stats?.storageQuotaBytes || data?.entitlement?.storage_quota_bytes || 0;
  const usedStorageBytes =
    data?.stats?.usedStorageBytes ?? data?.entitlement?.used_storage_bytes ?? 0;

  return (
    <div className="sf-learn-shell">
      {/* Cohesive Learn Navigation Bar */}
      <nav className="sf-learn-nav-bar" aria-label="SchoolFlow Learn sections">
        <div className="sf-learn-nav-tabs">
          <button
            type="button"
            className={`sf-learn-nav-tab ${
              activeSection === "home" && !selectedCollectionId && !selectedResource
                ? "is-active"
                : ""
            }`}
            onClick={() => navigateSection("home", { clearSearch: true })}
          >
            Home
          </button>
          <button
            type="button"
            className={`sf-learn-nav-tab ${
              activeSection === "browse" && statusFilter === "all" && !selectedResource
                ? "is-active"
                : ""
            }`}
            onClick={() => navigateSection("browse")}
          >
            Browse All
          </button>
          <button
            type="button"
            className={`sf-learn-nav-tab ${
              activeSection === "personal" && !selectedResource ? "is-active" : ""
            }`}
            onClick={() => navigateSection("personal")}
          >
            Personal Library
            {personalCount > 0 ? <span className="sf-learn-tab-count sf-num">{personalCount}</span> : null}
          </button>

          {typeof onOpenAssignments === "function" ? (
            <button
              type="button"
              className="sf-learn-nav-tab"
              onClick={() => onOpenAssignments()}
            >
              Class Assignments →
            </button>
          ) : null}

          {isLeadership && (data?.stats?.pendingReview || 0) > 0 ? (
            <button
              type="button"
              className={`sf-learn-nav-tab ${
                activeSection === "browse" && statusFilter === "pending_review" ? "is-active" : ""
              }`}
              onClick={() => navigateSection("browse", { status: "pending_review" })}
            >
              Pending Review
              <span className="sf-learn-tab-count sf-learn-tab-count--warn sf-num">
                {data.stats.pendingReview}
              </span>
            </button>
          ) : null}

          {isTeacher ? (
            <button
              type="button"
              className={`sf-learn-nav-tab ${
                activeSection === "browse" && statusFilter === "my_uploads" ? "is-active" : ""
              }`}
              onClick={() => navigateSection("browse", { status: "my_uploads" })}
            >
              My Uploads
            </button>
          ) : null}
        </div>

        <div className="sf-learn-nav-actions">
          {isLeadership ? (
            <button
              type="button"
              className={`sf-learn-btn-secondary sf-learn-btn-compact ${
                showAdminDrawer ? "is-active" : ""
              }`}
              onClick={() => setShowAdminDrawer((v) => !v)}
            >
              Manage &amp; Settings
            </button>
          ) : null}
          {canUpload ? (
            <button
              type="button"
              className="sf-learn-btn-primary sf-learn-btn-compact"
              onClick={() => openUploadModalWithContext()}
            >
              + Upload PDF
            </button>
          ) : null}
        </div>
      </nav>

      {/* Admin Settings & Custom Collections Drawer (Leadership Only) */}
      {showAdminDrawer && isLeadership ? (
        <section className="sf-learn-admin-panel" aria-label="SchoolFlow Learn settings">
          <div className="sf-learn-admin-group">
            <h4>Library Governance &amp; Permissions</h4>
            {!isAdmin ? (
              <p className="sf-learn-subtle-meta">
                School administrators manage school-wide policy toggles. You can still create custom
                collections and moderate uploads.
              </p>
            ) : null}
            <label className="sf-learn-toggle-row">
              <input
                type="checkbox"
                checked={requireTeacherApproval}
                disabled={!isAdmin || busyAction === "setting:trustedTeacherPublishing"}
                onChange={(e) =>
                  handleSettingToggle("trustedTeacherPublishing", !e.target.checked)
                }
              />
              <div>
                <strong>Require approval for teacher uploads</strong>
                <small>
                  When enabled, teacher PDFs go to Pending Review before students can read them.
                </small>
              </div>
            </label>

            <label className="sf-learn-toggle-row">
              <input
                type="checkbox"
                checked={Boolean(data?.entitlement?.allow_student_downloads)}
                disabled={!isAdmin || busyAction === "setting:allowStudentDownloads"}
                onChange={(e) => handleSettingToggle("allowStudentDownloads", e.target.checked)}
              />
              <div>
                <strong>Allow student PDF downloads by default</strong>
                <small>
                  When off, students read securely inside the in-app PDF viewer without a Download
                  button.
                </small>
              </div>
            </label>

            <label className="sf-learn-toggle-row">
              <input
                type="checkbox"
                checked={Boolean(data?.entitlement?.allow_parent_access)}
                disabled={!isAdmin || busyAction === "setting:allowParentAccess"}
                onChange={(e) => handleSettingToggle("allowParentAccess", e.target.checked)}
              />
              <div>
                <strong>Enable Parent Portal read-only access</strong>
                <small>
                  Allows parents to view approved resources explicitly marked visible to parents for
                  their children&apos;s classes.
                </small>
              </div>
            </label>
          </div>

          <div className="sf-learn-admin-group">
            <h4>Create Custom Collection</h4>
            <form className="sf-learn-collection-form" onSubmit={handleCreateCollection}>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                placeholder="e.g. Literature Readers or Scheme of Work"
                value={newCollectionForm.title}
                onChange={(e) =>
                  setNewCollectionForm((prev) => ({ ...prev, title: e.target.value }))
                }
              />
              <input
                type="text"
                maxLength={240}
                placeholder="Short description for teachers and students"
                value={newCollectionForm.description}
                onChange={(e) =>
                  setNewCollectionForm((prev) => ({ ...prev, description: e.target.value }))
                }
              />
              <button
                type="submit"
                className="sf-learn-btn-primary"
                disabled={busyAction === "save_collection"}
              >
                {busyAction === "save_collection" ? "Creating…" : "Add Collection"}
              </button>
            </form>
          </div>

          {storageQuotaBytes > 0 ? (
            <div className="sf-learn-admin-storage">
              <span className="sf-num">
                Storage used: <strong>{formatFileSize(usedStorageBytes)}</strong> of{" "}
                {formatFileSize(storageQuotaBytes)}
              </span>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* RESOURCE DETAIL VIEW */}
      {selectedResource ? (
        <article className="sf-learn-detail-card">
          <div className="sf-learn-detail-crumb-row">
            <button
              type="button"
              className="sf-learn-back-link"
              onClick={() => setSelectedResourceId("")}
            >
              ← Back to Library
            </button>
          </div>

          <div className="sf-learn-detail-head">
            <div>
              <span
                className={`sf-learn-card-category sf-learn-card-category--${getCategoryAccentKey(
                  collectionMap.get(selectedResource.collection_id)?.collection_type
                )}`}
              >
                {collectionMap.get(selectedResource.collection_id)?.title || "Library"} ·{" "}
                {getDocumentRoleLabel(selectedResource.document_role)}
              </span>
              <h3>{selectedResource.title}</h3>
            </div>
            {selectedResource.approval_status !== "approved" ? (
              <span className={`sf-learn-status sf-learn-status--${selectedResource.approval_status}`}>
                {selectedResource.approval_status.replace("_", " ")}
              </span>
            ) : null}
          </div>

          {selectedResource.description ? (
            <p className="sf-learn-detail-desc">{selectedResource.description}</p>
          ) : null}

          <dl className="sf-learn-meta-grid">
            <div>
              <dt>Subject</dt>
              <dd>{selectedResource.subject_name || "General"}</dd>
            </div>
            <div>
              <dt>Education Level</dt>
              <dd>{getEducationLevelLabel(selectedResource.education_level)}</dd>
            </div>
            <div>
              <dt>Assigned Classes</dt>
              <dd>
                {selectedResource.audience_scope === "all_students"
                  ? "All students in school"
                  : selectedResource.audience_scope === "teachers_only"
                    ? "Teachers & leadership only"
                    : selectedResource.audience_scope === "admin_only"
                      ? "Leadership only"
                      : selectedResource.class_names?.join(", ") || "Specific classes"}
              </dd>
            </div>
            <div>
              <dt>File</dt>
              <dd className="sf-num">
                PDF · {formatFileSize(selectedResource.file_size_bytes)}
              </dd>
            </div>
            {selectedResource.academic_year ? (
              <div>
                <dt>Year / Term</dt>
                <dd className="sf-num">
                  {[selectedResource.academic_year, selectedResource.term_label]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </div>
            ) : null}
            {selectedResource.exam_type ? (
              <div>
                <dt>Exam Type</dt>
                <dd>{selectedResource.exam_type}</dd>
              </div>
            ) : null}
            {selectedResource.author_or_source ? (
              <div>
                <dt>Author / Source</dt>
                <dd>{selectedResource.author_or_source}</dd>
              </div>
            ) : null}
            <div>
              <dt>Rights / Source</dt>
              <dd>{getLicenseTypeLabel(selectedResource.license_type)}</dd>
            </div>
          </dl>

          {/* Reading Progress & Quick Bookmarks Jump inside Detail Card */}
          {selectedResourceReading &&
          (selectedResourceReading.lastPage > 0 ||
            selectedResourceReading.bookmarkedPages.length > 0) ? (
            <div className="sf-learn-detail-progress-box">
              {selectedResourceReading.lastPage > 0 ? (
                <div className="sf-learn-detail-progress-row">
                  <span className="sf-num">
                    Reading progress:{" "}
                    <strong>
                      Page {selectedResourceReading.lastPage}
                      {selectedResourceReading.totalPages > 0
                        ? ` of ${selectedResourceReading.totalPages} (${computeReadingProgressPercent(
                            selectedResourceReading.lastPage,
                            selectedResourceReading.totalPages
                          )}%)`
                        : ""}
                    </strong>
                  </span>
                </div>
              ) : null}
              {selectedResourceReading.bookmarkedPages.length > 0 ? (
                <div className="sf-learn-detail-bookmarks">
                  <span>Bookmarked pages:</span>
                  <div className="sf-learn-bookmark-jumps">
                    {selectedResourceReading.bookmarkedPages.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className="sf-learn-btn-secondary sf-learn-btn-compact sf-num"
                        onClick={() => openResourceInReader(selectedResource, p)}
                      >
                        Page {p}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {selectedResource.rejection_reason ? (
            <div className="sf-learn-inline-notice sf-learn-inline-notice--warn">
              <strong>Review note:</strong> {selectedResource.rejection_reason}
            </div>
          ) : null}

          <div className="sf-learn-detail-actions">
            <button
              type="button"
              className="sf-learn-btn-primary"
              disabled={openingReaderId === selectedResource.id}
              onClick={() => openResourceInReader(selectedResource)}
            >
              {openingReaderId === selectedResource.id
                ? "Opening…"
                : selectedResourceReading?.lastPage > 1
                  ? `Resume Reading (Page ${selectedResourceReading.lastPage})`
                  : "Read in App"}
            </button>

            <button
              type="button"
              className={`sf-learn-btn-secondary ${
                selectedResourceReading?.saved ? "is-active" : ""
              }`}
              onClick={() => handleToggleSaveResource(selectedResource.id)}
            >
              {selectedResourceReading?.saved ? "Saved in Library" : "Save to Library"}
            </button>

            {selectedResource.can_download ? (
              <button
                type="button"
                className="sf-learn-btn-secondary"
                onClick={() => downloadResourcePdf(selectedResource)}
              >
                Download PDF
              </button>
            ) : null}
          </div>

          {/* Linked Past Question / Marking Scheme / Solution Documents */}
          {(selectedResource.linked_resources?.length > 0 || isLeadership) ? (
            <section className="sf-learn-linked-section">
              <h4>Linked Marking Schemes, Solutions &amp; Companion Papers</h4>
              {selectedResource.linked_resources?.length > 0 ? (
                <ul className="sf-learn-linked-list">
                  {selectedResource.linked_resources.map((lr) => {
                    const linkedObj = resources.find((r) => r.id === lr.resource_id);
                    if (!linkedObj) return null;
                    return (
                      <li key={lr.link_id} className="sf-learn-linked-row">
                        <div>
                          <strong>{linkedObj.title}</strong>
                          <span className="muted"> · {lr.link_type.replace("_", " ")}</span>
                        </div>
                        <div className="sf-learn-linked-row-actions">
                          <button
                            type="button"
                            className="sf-learn-btn-secondary sf-learn-btn-compact"
                            onClick={() => openResourceInReader(linkedObj)}
                          >
                            Read
                          </button>
                          {isLeadership ? (
                            <button
                              type="button"
                              className="sf-learn-btn-ghost sf-learn-btn-compact"
                              disabled={busyAction === `unlink:${lr.link_id}`}
                              onClick={() => handleUnlinkResource(lr.link_id)}
                            >
                              Unlink
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted">No companion marking scheme or solution linked yet.</p>
              )}

              {isLeadership ? (
                <div className="sf-learn-link-builder">
                  <select
                    value={linkTargetId}
                    onChange={(e) => setLinkTargetId(e.target.value)}
                    aria-label="Choose related document to link"
                  >
                    <option value="">Link another document…</option>
                    {resources
                      .filter(
                        (r) =>
                          r.id !== selectedResource.id &&
                          r.approval_status !== "archived" &&
                          !(selectedResource.linked_resources || []).some(
                            (lr) => lr.resource_id === r.id
                          )
                      )
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title} ({getDocumentRoleLabel(r.document_role)})
                        </option>
                      ))}
                  </select>
                  <select
                    value={linkType}
                    onChange={(e) => setLinkType(e.target.value)}
                    aria-label="Relationship type"
                  >
                    <option value="marking_scheme">Marking Scheme</option>
                    <option value="solution">Worked Solution</option>
                    <option value="edition">Related Edition</option>
                    <option value="companion">Companion Guide</option>
                  </select>
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    disabled={!linkTargetId || busyAction === "link"}
                    onClick={() => handleLinkResource(selectedResource.id)}
                  >
                    Link Document
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Resource Management, Moderation & Delete Controls */}
          {canManageSelectedResource ? (
            <section className="sf-learn-moderation-bar">
              <button
                type="button"
                className="sf-learn-btn-secondary"
                onClick={() => openEditModal(selectedResource)}
              >
                Edit Details
              </button>

              <button
                type="button"
                className="sf-learn-btn-secondary"
                onClick={() => openReplaceModal(selectedResource)}
              >
                Replace PDF
              </button>

              {isLeadership && selectedResource.approval_status !== "approved" ? (
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  disabled={busyAction === `review:${selectedResource.id}`}
                  onClick={() => handleReviewAction(selectedResource.id, "approved")}
                >
                  Approve &amp; Publish
                </button>
              ) : null}

              {isLeadership && selectedResource.approval_status === "pending_review" ? (
                <button
                  type="button"
                  className="sf-learn-btn-secondary"
                  onClick={() => setRejectingId(selectedResource.id)}
                >
                  Reject
                </button>
              ) : null}

              {isLeadership && selectedResource.approval_status === "approved" ? (
                <button
                  type="button"
                  className="sf-learn-btn-secondary"
                  disabled={busyAction === `review:${selectedResource.id}`}
                  onClick={() => handleReviewAction(selectedResource.id, "archived")}
                >
                  Archive
                </button>
              ) : null}

              {isLeadership ? (
                confirmDeleteId === selectedResource.id ? (
                  <div className="sf-learn-confirm-inline">
                    <span>Delete permanently?</span>
                    <button
                      type="button"
                      className="sf-learn-btn-danger"
                      disabled={busyAction === `delete:${selectedResource.id}`}
                      onClick={() => handleDeleteResource(selectedResource.id)}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      className="sf-learn-btn-ghost"
                      onClick={() => setConfirmDeleteId("")}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="sf-learn-btn-danger-ghost"
                    onClick={() => setConfirmDeleteId(selectedResource.id)}
                  >
                    Delete
                  </button>
                )
              ) : null}
            </section>
          ) : null}

          {rejectingId === selectedResource.id ? (
            <div className="sf-learn-reject-box">
              <label>
                <span>Reason for rejection (shown to the uploader)</span>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. Please upload the clearer scanned copy for JSS 2."
                />
              </label>
              <div className="sf-learn-reject-actions">
                <button
                  type="button"
                  className="sf-learn-btn-danger"
                  disabled={busyAction === `review:${selectedResource.id}`}
                  onClick={() =>
                    handleReviewAction(selectedResource.id, "rejected", rejectReason)
                  }
                >
                  Confirm Rejection
                </button>
                <button
                  type="button"
                  className="sf-learn-btn-ghost"
                  onClick={() => {
                    setRejectingId("");
                    setRejectReason("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </article>
      ) : activeSection === "scripture" ? (
        <LearnScriptureHub
          schoolId={effectiveSchoolId}
          userId={effectiveUserId}
          scriptureResources={scriptureResources}
          canUpload={canUpload && Boolean(primaryCategoryCollections.scripture?.id)}
          openingReaderId={openingReaderId}
          onBackHome={() => navigateSection("home")}
          onOpenResource={(res) => openResourceInReader(res)}
          onSelectResourceDetail={(id) => setSelectedResourceId(id)}
          onUploadToScripture={() =>
            openUploadModalWithContext(primaryCategoryCollections.scripture?.id || "")
          }
        />
      ) : activeSection === "practical" ? (
        <LearnPracticalHub
          practicalResources={practicalResources}
          subjects={subjects}
          classes={classes}
          canUpload={canUpload && Boolean(primaryCategoryCollections.practical?.id)}
          openingReaderId={openingReaderId}
          onBackHome={() => navigateSection("home")}
          onOpenResource={(res) => openResourceInReader(res)}
          onSelectResourceDetail={(id) => setSelectedResourceId(id)}
          onUploadToPractical={() =>
            openUploadModalWithContext(primaryCategoryCollections.practical?.id || "")
          }
        />
      ) : activeSection === "personal" ? (
        /* PERSONAL LIBRARY VIEW */
        <section className="sf-learn-personal" aria-label="Personal Library">
          <div className="sf-learn-section-header">
            <div>
              <span className="sf-learn-kicker">Your Reading Shelf</span>
              <h2 className="sf-learn-section-title">Personal Library</h2>
              <p className="sf-learn-section-desc">
                Saved resources, bookmarked pages, and reading progress synced across your devices.
                {syncStatus === "syncing" ? (
                  <span className="sf-learn-sync-note"> · Syncing…</span>
                ) : syncStatus === "synced" ? (
                  <span className="sf-learn-sync-note is-synced"> · Synced</span>
                ) : syncStatus === "offline" ? (
                  <span className="sf-learn-sync-note is-offline"> · Saved on this device</span>
                ) : null}
              </p>
            </div>
            <div className="sf-learn-segmented" role="tablist" aria-label="Personal Library sections">
              <button
                type="button"
                role="tab"
                aria-selected={personalTab === "saved"}
                className={`sf-learn-seg-btn ${personalTab === "saved" ? "is-active" : ""}`}
                onClick={() => setPersonalTab("saved")}
              >
                Saved ({personalLibrary.savedItems.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={personalTab === "bookmarks"}
                className={`sf-learn-seg-btn ${personalTab === "bookmarks" ? "is-active" : ""}`}
                onClick={() => setPersonalTab("bookmarks")}
              >
                Bookmarks ({personalLibrary.bookmarkedPages.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={personalTab === "history"}
                className={`sf-learn-seg-btn ${personalTab === "history" ? "is-active" : ""}`}
                onClick={() => setPersonalTab("history")}
              >
                Learning History ({personalLibrary.recentItems.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={personalTab === "recent"}
                className={`sf-learn-seg-btn ${personalTab === "recent" ? "is-active" : ""}`}
                onClick={() => setPersonalTab("recent")}
              >
                Recent ({personalLibrary.recentItems.length})
              </button>
            </div>
          </div>

          {personalTab === "saved" ? (
            personalLibrary.savedItems.length > 0 ? (
              <div className="sf-learn-resource-grid">
                {personalLibrary.savedItems.map((item) => renderResourceCard(item.resource))}
              </div>
            ) : (
              <div className="sf-learn-empty-card">
                <h3>No saved resources yet</h3>
                <p className="muted">
                  Tap the star icon on any textbook or past question paper to keep it handy here for
                  quick study.
                </p>
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  onClick={() => navigateSection("browse")}
                >
                  Browse Library
                </button>
              </div>
            )
          ) : null}

          {personalTab === "bookmarks" ? (
            personalLibrary.bookmarkedPages.length > 0 ? (
              <div className="sf-learn-bookmarks-list">
                {personalLibrary.bookmarkedPages.map((bm) => (
                  <div key={bm.key} className="sf-learn-bookmark-card">
                    <div className="sf-learn-bookmark-card-main">
                      <span className="sf-learn-bookmark-page sf-num">
                        Page {bm.page}
                        {bm.totalPages > 0 ? ` of ${bm.totalPages}` : ""}
                      </span>
                      <strong>{bm.resource.title}</strong>
                      <p className="sf-learn-resource-meta">
                        {[
                          bm.resource.subject_name || "General",
                          collectionMap.get(bm.resource.collection_id)?.title || "Library",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <div className="sf-learn-bookmark-card-actions">
                      <button
                        type="button"
                        className="sf-learn-btn-ghost sf-learn-btn-compact"
                        onClick={() => handleToggleBookmarkPage(bm.resource.id, bm.page)}
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        className="sf-learn-btn-primary sf-learn-btn-compact"
                        disabled={openingReaderId === bm.resource.id}
                        onClick={() => openResourceInReader(bm.resource, bm.page)}
                      >
                        Open Page {bm.page}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="sf-learn-empty-card">
                <h3>No bookmarked pages yet</h3>
                <p className="muted">
                  While reading any PDF, tap <strong>Bookmark</strong> in the reader bar to jump
                  straight back to key diagrams, formulas, or exam questions.
                </p>
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  onClick={() => navigateSection("browse")}
                >
                  Find a Document to Read
                </button>
              </div>
            )
          ) : null}

          {personalTab === "history" ? (
            personalLibrary.recentItems.length > 0 ? (
              <div className="sf-learn-history-list">
                {personalLibrary.recentItems.map((item) => {
                  const pct = item.percent || 0;
                  const lastOpened = item.lastOpenedAt
                    ? new Date(item.lastOpenedAt).toLocaleString("en-GB", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Recently opened";
                  const bmCount = Array.isArray(item.bookmarkedPages)
                    ? item.bookmarkedPages.length
                    : 0;
                  return (
                    <article key={item.resource.id} className="sf-learn-history-row">
                      <div className="sf-learn-history-main">
                        <div className="sf-learn-history-head">
                          <strong>{item.resource.title}</strong>
                          <span className="sf-learn-subtle-meta">{lastOpened}</span>
                        </div>
                        <p className="sf-learn-resource-meta">
                          {[
                            item.resource.subject_name || "General",
                            collectionMap.get(item.resource.collection_id)?.title || "Library",
                            `Page ${item.lastPage || 1}${item.totalPages ? ` of ${item.totalPages}` : ""}`,
                            bmCount > 0 ? `${bmCount} bookmark${bmCount === 1 ? "" : "s"}` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <div className="sf-learn-progress-bar" aria-label={`Reading progress ${pct}%`}>
                          <div className="sf-learn-progress-fill" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                      </div>
                      <div className="sf-learn-history-actions">
                        <span className="sf-learn-history-pct sf-num">{pct}%</span>
                        <button
                          type="button"
                          className="sf-learn-btn-primary sf-learn-btn-compact"
                          disabled={openingReaderId === item.resource.id}
                          onClick={() => openResourceInReader(item.resource, item.lastPage || 1)}
                        >
                          {openingReaderId === item.resource.id ? "Opening…" : "Resume"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="sf-learn-empty-card">
                <h3>No learning history recorded yet</h3>
                <p className="muted">
                  As you open textbooks, past examination papers, and lab guides, your chronological
                  reading history and completion progress will appear here.
                </p>
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  onClick={() => navigateSection("browse")}
                >
                  Start Reading
                </button>
              </div>
            )
          ) : null}

          {personalTab === "recent" ? (
            personalLibrary.recentItems.length > 0 ? (
              <div className="sf-learn-resource-grid">
                {personalLibrary.recentItems.map((item) => renderResourceCard(item.resource))}
              </div>
            ) : (
              <div className="sf-learn-empty-card">
                <h3>No recently opened documents</h3>
                <p className="muted">
                  Documents you open in SchoolFlow Learn will appear here with your last read page.
                </p>
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  onClick={() => navigateSection("browse")}
                >
                  Explore Library
                </button>
              </div>
            )
          ) : null}

          <p className="sf-learn-storage-caption">
            Reading progress, bookmarks, and saved lists are stored locally on this device and
            automatically verified against your school&apos;s authorized library.
          </p>
        </section>
      ) : inCollectionDrillDown ? (
        /* HIERARCHICAL COLLECTION DRILL-DOWN (E-books, Past Questions, Custom) */
        <section className="sf-learn-drilldown" aria-label={selectedCollection?.title || "Collection"}>
          <nav className="sf-learn-breadcrumbs" aria-label="Library navigation path">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  {idx > 0 ? (
                    <span className="sf-learn-crumb-sep" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className={`sf-learn-crumb-btn ${isLast ? "is-current" : ""}`}
                    disabled={isLast}
                    onClick={() => handleBreadcrumbClick(crumb.step)}
                  >
                    {crumb.label}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>

          {/* STAGE: Education Levels */}
          {drillStage === "levels" ? (
            <div className="sf-learn-folder-list">
              {levelsInCollection.length > 0 ? (
                levelsInCollection.map((lvl) => (
                  <button
                    key={lvl.key}
                    type="button"
                    className="sf-learn-folder-row"
                    onClick={() => {
                      setSelectedLevel(lvl.key);
                      if (role === "student" && data?.studentClassId) {
                        setSelectedClassId(data.studentClassId);
                      }
                    }}
                  >
                    <div className="sf-learn-folder-row-main">
                      <strong>{lvl.label}</strong>
                      <span className="muted sf-num">
                        {lvl.count} {lvl.count === 1 ? "resource" : "resources"}
                      </span>
                    </div>
                    <span className="sf-learn-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))
              ) : (
                <div className="sf-learn-empty-card">
                  <h3>No documents in {selectedCollection?.title} yet</h3>
                  <p className="muted">
                    {canUpload
                      ? "Upload the first PDF to populate this collection for your school."
                      : "Your teachers have not published materials in this collection yet."}
                  </p>
                  {canUpload ? (
                    <button
                      type="button"
                      className="sf-learn-btn-primary"
                      onClick={() => openUploadModalWithContext(selectedCollection?.id)}
                    >
                      + Upload PDF
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {/* STAGE: Classes */}
          {drillStage === "classes" ? (
            <div className="sf-learn-folder-list">
              {classesInLevel.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  className="sf-learn-folder-row"
                  onClick={() => setSelectedClassId(cls.id)}
                >
                  <div className="sf-learn-folder-row-main">
                    <strong>{cls.name}</strong>
                    <span className="muted sf-num">
                      {cls.count} {cls.count === 1 ? "resource" : "resources"}
                    </span>
                  </div>
                  <span className="sf-learn-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {/* STAGE: Subjects */}
          {drillStage === "subjects" ? (
            <div className="sf-learn-folder-list">
              {subjectsInScope.length > 0 ? (
                subjectsInScope.map((subj) => (
                  <button
                    key={subj.name}
                    type="button"
                    className="sf-learn-folder-row"
                    onClick={() => setSelectedSubject(subj.name)}
                  >
                    <div className="sf-learn-folder-row-main">
                      <strong>{subj.name}</strong>
                      <span className="muted sf-num">
                        {subj.count} {subj.count === 1 ? "resource" : "resources"}
                      </span>
                    </div>
                    <span className="sf-learn-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))
              ) : (
                <div className="sf-learn-empty-card">
                  <h3>No subjects found here yet</h3>
                  <p className="muted">
                    Resources assigned to this class and education level will appear here by
                    subject.
                  </p>
                </div>
              )}
            </div>
          ) : null}

          {/* STAGE: Academic Years (Past Questions) */}
          {drillStage === "years" ? (
            <div className="sf-learn-folder-list">
              {yearsInSubject.length > 0 ? (
                yearsInSubject.map((yr) => (
                  <button
                    key={yr.year}
                    type="button"
                    className="sf-learn-folder-row"
                    onClick={() => setSelectedYear(yr.year)}
                  >
                    <div className="sf-learn-folder-row-main">
                      <strong className="sf-num">{yr.year}</strong>
                      <span className="muted sf-num">
                        {yr.count} {yr.count === 1 ? "paper" : "papers"}
                      </span>
                    </div>
                    <span className="sf-learn-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))
              ) : (
                <div className="sf-learn-empty-card">
                  <h3>No past papers found for {selectedSubject}</h3>
                  <p className="muted">Try another subject or upload past examination papers.</p>
                </div>
              )}
            </div>
          ) : null}

          {/* STAGE: Leaf Resources */}
          {drillStage === "resources" ? (
            <div>
              {isPastQuestionsCollection ? (
                <div className="sf-learn-discovery-filters">
                  <select
                    value={termFilter}
                    onChange={(e) => setTermFilter(e.target.value)}
                    aria-label="Filter by term"
                  >
                    <option value="">All Terms</option>
                    {TERM_LABELS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={examTypeFilter}
                    onChange={(e) => setExamTypeFilter(e.target.value)}
                    aria-label="Filter by exam type"
                  >
                    <option value="">All Exam Types</option>
                    {EXAM_TYPES.map((ex) => (
                      <option key={ex} value={ex}>
                        {ex}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {scopedDrillResources.length > 0 ? (
                <div className="sf-learn-resource-grid">
                  {scopedDrillResources.map(renderResourceCard)}
                </div>
              ) : (
                <div className="sf-learn-empty-card">
                  <h3>No matching resources</h3>
                  <p className="muted">Try clearing your term or exam type filters.</p>
                </div>
              )}
            </div>
          ) : null}
        </section>
      ) : activeSection === "browse" ? (
        /* BROWSE & RESOURCE DISCOVERY VIEW */
        <section className="sf-learn-discovery" aria-label="Resource Discovery">
          <div className="sf-learn-section-header">
            <div>
              <span className="sf-learn-kicker">Resource Discovery</span>
              <h2 className="sf-learn-section-title">
                {statusFilter === "pending_review"
                  ? "Pending Approval Queue"
                  : statusFilter === "my_uploads"
                    ? "My Uploaded Resources"
                    : "Explore All Resources"}
              </h2>
              <p className="sf-learn-section-desc">
                Search by title, subject, or tag and narrow results by category, class, or document
                type.
              </p>
            </div>
            <span className="sf-learn-subtle-meta sf-num">
              {discoveryResources.length}{" "}
              {discoveryResources.length === 1 ? "resource" : "resources"}
            </span>
          </div>

          <div className="sf-learn-discovery-bar">
            <div className="sf-learn-search-input-wrap">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, subject, exam year, or tags…"
                aria-label="Search SchoolFlow Learn resources"
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="sf-learn-search-clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >
                  ×
                </button>
              ) : null}
            </div>

            <div className="sf-learn-discovery-filters">
              <select
                value={discoveryCollectionId}
                onChange={(e) => setDiscoveryCollectionId(e.target.value)}
                aria-label="Filter by category"
              >
                <option value="">All Categories</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>

              <select
                value={discoverySubject}
                onChange={(e) => setDiscoverySubject(e.target.value)}
                aria-label="Filter by subject"
              >
                <option value="">All Subjects</option>
                {availableSubjectNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              {role !== "student" ? (
                <select
                  value={discoveryClassId}
                  onChange={(e) => setDiscoveryClassId(e.target.value)}
                  aria-label="Filter by class"
                >
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                value={discoveryDocRole}
                onChange={(e) => setDiscoveryDocRole(e.target.value)}
                aria-label="Filter by resource type"
              >
                <option value="">All Document Types</option>
                {DOCUMENT_ROLES.map((dr) => (
                  <option key={dr.key} value={dr.key}>
                    {dr.label}
                  </option>
                ))}
              </select>

              {hasActiveDiscoveryFilters ? (
                <button
                  type="button"
                  className="sf-learn-btn-ghost sf-learn-btn-compact"
                  onClick={() => {
                    setSearchQuery("");
                    setDiscoveryCollectionId("");
                    setDiscoverySubject("");
                    setDiscoveryClassId("");
                    setDiscoveryDocRole("");
                    setStatusFilter("all");
                  }}
                >
                  Clear all
                </button>
              ) : null}
            </div>
          </div>

          {discoveryResources.length > 0 ? (
            <div className="sf-learn-resource-grid">
              {discoveryResources.map(renderResourceCard)}
            </div>
          ) : (
            <div className="sf-learn-empty-card">
              <h3>No matching resources</h3>
              <p className="muted">
                {hasActiveDiscoveryFilters
                  ? "Try broadening your search terms or clearing one of the active filters."
                  : canUpload
                    ? "Your school library is ready. Upload your first textbook or past paper PDF."
                    : "No resources have been published for your account yet."}
              </p>
              <div className="sf-learn-empty-actions">
                {hasActiveDiscoveryFilters ? (
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    onClick={() => {
                      setSearchQuery("");
                      setDiscoveryCollectionId("");
                      setDiscoverySubject("");
                      setDiscoveryClassId("");
                      setDiscoveryDocRole("");
                      setStatusFilter("all");
                    }}
                  >
                    Reset Filters
                  </button>
                ) : null}
                {canUpload ? (
                  <button
                    type="button"
                    className="sf-learn-btn-primary"
                    onClick={() => openUploadModalWithContext()}
                  >
                    + Upload PDF
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </section>
      ) : (
        /* LEARN HOME VIEW */
        <div className="sf-learn-home">
          {/* A. WELCOME AREA */}
          <section className="sf-learn-hero" aria-label="Welcome to SchoolFlow Learn">
            <div className="sf-learn-hero-copy">
              <span className="sf-learn-hero-context sf-num">
                {data?.schoolName || "Your School"}
                {data?.studentClassName ? ` · ${data.studentClassName}` : ""}
                {` · ${data?.stats?.totalResources || 0} ${
                  (data?.stats?.totalResources || 0) === 1 ? "resource" : "resources"
                }`}
              </span>
              <h1 className="sf-learn-hero-title">Welcome back, {firstName}</h1>
              <p className="sf-learn-hero-subtitle">
                Your school&apos;s digital learning library for curriculum textbooks, past
                examination papers, practical lessons, and scripture study.
              </p>
            </div>

            <form
              className="sf-learn-hero-search"
              onSubmit={(e) => {
                e.preventDefault();
                setActiveSection("browse");
              }}
            >
              <div className="sf-learn-search-input-wrap">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search textbooks, past papers, subjects, or topics…"
                  aria-label="Search SchoolFlow Learn"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="sf-learn-search-clear"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                  >
                    ×
                  </button>
                ) : null}
              </div>
              <button type="submit" className="sf-learn-btn-primary">
                Search Library
              </button>
            </form>
          </section>

          {/* B. CONTINUE LEARNING */}
          <section className="sf-learn-block" aria-label="Continue Learning">
            <div className="sf-learn-block-head">
              <div>
                <h2 className="sf-learn-block-title">Continue Learning</h2>
                <p className="sf-learn-block-sub">
                  Pick up right where you left off across your recently opened books and papers.
                </p>
              </div>
              {continueLearningItems.length > 0 ? (
                <button
                  type="button"
                  className="sf-learn-text-link"
                  onClick={() => {
                    setPersonalTab("recent");
                    navigateSection("personal");
                  }}
                >
                  View reading history →
                </button>
              ) : null}
            </div>

            {continueLearningItems.length > 0 ? (
              <div className="sf-learn-continue-grid">
                {continueLearningItems.map((item) => {
                  const col = collectionMap.get(item.resource.collection_id);
                  const accentKey = getCategoryAccentKey(col?.collection_type);
                  return (
                    <article key={item.resource.id} className="sf-learn-continue-card">
                      <div className="sf-learn-continue-top">
                        <span className={`sf-learn-card-category sf-learn-card-category--${accentKey}`}>
                          {item.resource.subject_name || col?.title || "Reading"}
                        </span>
                        <span className="sf-learn-continue-pct sf-num">
                          {item.totalPages > 0 ? `${item.percent}%` : `p. ${item.lastPage}`}
                        </span>
                      </div>

                      <h3 className="sf-learn-continue-title">{item.resource.title}</h3>

                      <div className="sf-learn-mini-progress-track">
                        <div
                          className="sf-learn-mini-progress-fill"
                          style={{ width: `${item.totalPages > 0 ? Math.max(6, item.percent) : 15}%` }}
                        />
                      </div>

                      <div className="sf-learn-continue-foot">
                        <span className="sf-learn-resource-meta sf-num">
                          {item.totalPages > 0
                            ? `Page ${item.lastPage} of ${item.totalPages}`
                            : `Page ${item.lastPage}`}
                        </span>
                        <button
                          type="button"
                          className="sf-learn-btn-primary sf-learn-btn-compact"
                          disabled={openingReaderId === item.resource.id}
                          onClick={() => openResourceInReader(item.resource, item.lastPage)}
                        >
                          {openingReaderId === item.resource.id ? "Opening…" : "Resume Reading"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="sf-learn-continue-empty">
                <p>
                  You haven&apos;t opened a document yet. Select a category below to start reading —
                  SchoolFlow Learn will automatically remember your page so you can resume in one
                  tap.
                </p>
              </div>
            )}
          </section>

          {/* C. FOUR DISTINCT LEARNING CATEGORIES */}
          <section className="sf-learn-block" aria-label="Learning Categories">
            <div className="sf-learn-block-head">
              <div>
                <h2 className="sf-learn-block-title">Learning Categories</h2>
                <p className="sf-learn-block-sub">
                  Enter a structured collection to navigate naturally by level, class, and subject.
                </p>
              </div>
            </div>

            <div className="sf-learn-category-grid">
              {/* 1. E-books and Textbooks */}
              <button
                type="button"
                className="sf-learn-category-card sf-learn-category-card--ebooks"
                onClick={() => {
                  if (primaryCategoryCollections.ebooks) {
                    setSelectedCollectionId(primaryCategoryCollections.ebooks.id);
                  } else {
                    navigateSection("browse");
                  }
                }}
              >
                <div className="sf-learn-category-icon sf-learn-category-icon--ebooks" aria-hidden="true">
                  <CategoryIcon categoryKey="books" />
                </div>
                <div className="sf-learn-category-body">
                  <h3>E-books &amp; Textbooks</h3>
                  <p>
                    Curriculum textbooks, class readers, and school-authored notes organized by
                    level, class, and subject.
                  </p>
                  <span className="sf-learn-category-foot sf-num">
                    {primaryCategoryCollections.ebooks
                      ? `${collectionCounts.get(primaryCategoryCollections.ebooks.id) || 0} ${
                          (collectionCounts.get(primaryCategoryCollections.ebooks.id) || 0) === 1
                            ? "resource"
                            : "resources"
                        }`
                      : "Browse textbooks"}{" "}
                    →
                  </span>
                </div>
              </button>

              {/* 2. Past Questions and Test Papers */}
              <button
                type="button"
                className="sf-learn-category-card sf-learn-category-card--past"
                onClick={() => {
                  if (primaryCategoryCollections.pastQuestions) {
                    setSelectedCollectionId(primaryCategoryCollections.pastQuestions.id);
                  } else {
                    navigateSection("browse");
                  }
                }}
              >
                <div className="sf-learn-category-icon sf-learn-category-icon--past" aria-hidden="true">
                  <CategoryIcon categoryKey="past_questions" />
                </div>
                <div className="sf-learn-category-body">
                  <h3>Past Questions &amp; Test Papers</h3>
                  <p>
                    Examination papers, marking schemes, and worked solutions organized by subject,
                    year, and term.
                  </p>
                  <span className="sf-learn-category-foot sf-num">
                    {primaryCategoryCollections.pastQuestions
                      ? `${collectionCounts.get(primaryCategoryCollections.pastQuestions.id) || 0} ${
                          (collectionCounts.get(primaryCategoryCollections.pastQuestions.id) || 0) === 1
                            ? "paper"
                            : "papers"
                        }`
                      : "Browse past papers"}{" "}
                    →
                  </span>
                </div>
              </button>

              {/* 3. Practical Lessons */}
              <button
                type="button"
                className="sf-learn-category-card sf-learn-category-card--practical"
                onClick={() => navigateSection("practical")}
              >
                <div
                  className="sf-learn-category-icon sf-learn-category-icon--practical"
                  aria-hidden="true"
                >
                  <CategoryIcon categoryKey="practical_videos" />
                </div>
                <div className="sf-learn-category-body">
                  <h3>Practical Lessons</h3>
                  <p>
                    Instructional lab demonstrations, science experiments, and practical worksheets
                    by subject and class.
                  </p>
                  <span className="sf-learn-category-foot sf-num">
                    {practicalResources.length > 0
                      ? `${practicalResources.length} lab ${
                          practicalResources.length === 1 ? "guide" : "guides"
                        } · Video hub`
                      : "Open Practical Hub"}{" "}
                    →
                  </span>
                </div>
              </button>

              {/* 4. Scripture Library */}
              <button
                type="button"
                className="sf-learn-category-card sf-learn-category-card--scripture"
                onClick={() => navigateSection("scripture")}
              >
                <div
                  className="sf-learn-category-icon sf-learn-category-icon--scripture"
                  aria-hidden="true"
                >
                  <CategoryIcon categoryKey="scripture" />
                </div>
                <div className="sf-learn-category-body">
                  <h3>Scripture Library</h3>
                  <p>
                    Dedicated Bible and Quran study navigation with distraction-free typography and
                    religious studies texts.
                  </p>
                  <span className="sf-learn-category-foot">
                    Bible &amp; Quran Study →
                  </span>
                </div>
              </button>
            </div>

            {/* Custom School Collections (if school created any) */}
            {customCollections.length > 0 ? (
              <div className="sf-learn-custom-collections">
                <h3 className="sf-learn-sub-heading">More School Collections</h3>
                <div className="sf-learn-folder-list">
                  {customCollections.map((col) => {
                    const count = collectionCounts.get(col.id) || 0;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        className="sf-learn-folder-row"
                        onClick={() => setSelectedCollectionId(col.id)}
                      >
                        <div className="sf-learn-folder-row-main">
                          <strong>{col.title}</strong>
                          <span className="muted sf-num">
                            {col.description ? `${col.description} · ` : ""}
                            {count} {count === 1 ? "resource" : "resources"}
                          </span>
                        </div>
                        <span className="sf-learn-chevron" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>

          {/* D. RECENTLY ADDED / DISCOVERY PREVIEW ON HOME */}
          <section className="sf-learn-block" aria-label="Library Resources">
            <div className="sf-learn-block-head">
              <div>
                <h2 className="sf-learn-block-title">Available in Your Library</h2>
                <p className="sf-learn-block-sub">
                  Approved textbooks, notes, and past examination papers ready to read right now.
                </p>
              </div>
              {resources.length > 0 ? (
                <button
                  type="button"
                  className="sf-learn-text-link"
                  onClick={() => navigateSection("browse")}
                >
                  Browse &amp; filter all →
                </button>
              ) : null}
            </div>

            {recentSchoolResources.length > 0 ? (
              <div className="sf-learn-resource-grid">
                {recentSchoolResources.map(renderResourceCard)}
              </div>
            ) : (
              <div className="sf-learn-empty-card">
                <h3>Your school library is ready for its first document</h3>
                <p className="muted">
                  {canUpload
                    ? "Upload a PDF textbook, class reader, or past examination paper to make it immediately readable for students."
                    : "Your teachers and school administrators have not published resources for your class yet."}
                </p>
                {canUpload ? (
                  <button
                    type="button"
                    className="sf-learn-btn-primary"
                    onClick={() => openUploadModalWithContext()}
                  >
                    + Upload First PDF
                  </button>
                ) : null}
              </div>
            )}
          </section>
        </div>
      )}

      {/* UPLOAD PDF MODAL */}
      {showUploadModal && canUpload ? (
        <div
          className="sf-learn-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Upload PDF to SchoolFlow Learn"
        >
          <div className="sf-learn-modal">
            <div className="sf-learn-modal-head">
              <h3>Upload Resource (PDF)</h3>
              <button
                type="button"
                className="sf-learn-btn-ghost sf-learn-btn-compact"
                disabled={uploading}
                onClick={() => setShowUploadModal(false)}
                aria-label="Close upload modal"
              >
                ×
              </button>
            </div>

            <form className="sf-learn-upload-form" onSubmit={handleUploadSubmit}>
              <div className="sf-learn-form-grid">
                <label>
                  <span>Library Collection *</span>
                  <select
                    required
                    value={uploadForm.collectionId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const col = collections.find((c) => c.id === nextId);
                      setUploadForm((prev) => ({
                        ...prev,
                        collectionId: nextId,
                        documentRole:
                          col?.collection_type === "past_questions" ? "question_paper" : "primary",
                      }));
                    }}
                  >
                    <option value="">Select collection…</option>
                    {collections
                      .filter((c) => c.is_active !== false && !c.is_coming_soon)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  <span>Document Role *</span>
                  <select
                    value={uploadForm.documentRole}
                    onChange={(e) =>
                      setUploadForm((prev) => ({ ...prev, documentRole: e.target.value }))
                    }
                  >
                    {DOCUMENT_ROLES.map((dr) => (
                      <option key={dr.key} value={dr.key}>
                        {dr.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                <span>Title *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={180}
                  value={uploadForm.title}
                  onChange={(e) => setUploadForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. JSS 2 Integrated Science — Term 2 Revision Guide"
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  rows={2}
                  maxLength={1200}
                  value={uploadForm.description}
                  onChange={(e) =>
                    setUploadForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Brief summary of topics covered or instructions for students"
                />
              </label>

              <div className="sf-learn-form-grid">
                <label>
                  <span>Education Level *</span>
                  <select
                    value={uploadForm.educationLevel}
                    onChange={(e) =>
                      setUploadForm((prev) => ({ ...prev, educationLevel: e.target.value }))
                    }
                  >
                    {EDUCATION_LEVELS.map((lvl) => (
                      <option key={lvl.key} value={lvl.key}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Subject</span>
                  {subjects.length > 0 ? (
                    <select
                      value={uploadForm.subjectId}
                      onChange={(e) => {
                        const subj = subjects.find((s) => s.id === e.target.value);
                        setUploadForm((prev) => ({
                          ...prev,
                          subjectId: e.target.value,
                          subjectName: subj?.name || "",
                        }));
                      }}
                    >
                      <option value="">General / All Subjects</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={uploadForm.subjectName}
                      onChange={(e) =>
                        setUploadForm((prev) => ({ ...prev, subjectName: e.target.value }))
                      }
                      placeholder="e.g. Mathematics"
                    />
                  )}
                </label>
              </div>

              {uploadIsPastQuestions ? (
                <div className="sf-learn-form-grid sf-learn-form-grid--3">
                  <label>
                    <span>Academic Year</span>
                    <input
                      type="text"
                      maxLength={20}
                      value={uploadForm.academicYear}
                      onChange={(e) =>
                        setUploadForm((prev) => ({ ...prev, academicYear: e.target.value }))
                      }
                      placeholder="2026"
                    />
                  </label>
                  <label>
                    <span>Term</span>
                    <select
                      value={uploadForm.termLabel}
                      onChange={(e) =>
                        setUploadForm((prev) => ({ ...prev, termLabel: e.target.value }))
                      }
                    >
                      <option value="">Any Term</option>
                      {TERM_LABELS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Exam Type</span>
                    <select
                      value={uploadForm.examType}
                      onChange={(e) =>
                        setUploadForm((prev) => ({ ...prev, examType: e.target.value }))
                      }
                    >
                      <option value="">Select exam…</option>
                      {EXAM_TYPES.map((ex) => (
                        <option key={ex} value={ex}>
                          {ex}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}

              <div className="sf-learn-form-grid">
                <label>
                  <span>Audience *</span>
                  <select
                    value={uploadForm.audienceScope}
                    onChange={(e) =>
                      setUploadForm((prev) => ({ ...prev, audienceScope: e.target.value }))
                    }
                  >
                    {AUDIENCE_SCOPES.filter((sc) => {
                      if (isTeacher && (sc.key === "all_students" || sc.key === "admin_only")) {
                        return false;
                      }
                      return true;
                    }).map((sc) => (
                      <option key={sc.key} value={sc.key}>
                        {sc.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Content Rights / License *</span>
                  <select
                    value={uploadForm.licenseType}
                    onChange={(e) =>
                      setUploadForm((prev) => ({ ...prev, licenseType: e.target.value }))
                    }
                  >
                    {LICENSE_TYPES.map((lt) => (
                      <option key={lt.key} value={lt.key}>
                        {lt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {uploadForm.audienceScope === "specific_classes" ? (
                <div className="sf-learn-class-picker">
                  <span>
                    Target Classes *{" "}
                    {isTeacher ? "(limited to your assigned classes)" : ""}
                  </span>
                  {uploadableClasses.length > 0 ? (
                    <div className="sf-learn-checkbox-grid">
                      {uploadableClasses.map((cls) => {
                        const checked = uploadForm.classIds.includes(cls.id);
                        return (
                          <label key={cls.id} className="sf-learn-check-item">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const nextIds = e.target.checked
                                  ? [...uploadForm.classIds, cls.id]
                                  : uploadForm.classIds.filter((id) => id !== cls.id);
                                setUploadForm((prev) => ({ ...prev, classIds: nextIds }));
                              }}
                            />
                            <span>{cls.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="sf-learn-inline-notice sf-learn-inline-notice--warn">
                      No assigned classes found for your teacher account. Contact your school
                      administrator to assign your classes.
                    </p>
                  )}
                </div>
              ) : null}

              <div className="sf-learn-form-grid">
                <label>
                  <span>Author / Source</span>
                  <input
                    type="text"
                    maxLength={140}
                    value={uploadForm.authorOrSource}
                    onChange={(e) =>
                      setUploadForm((prev) => ({ ...prev, authorOrSource: e.target.value }))
                    }
                    placeholder="e.g. Science Department"
                  />
                </label>
                <label>
                  <span>Tags (comma-separated)</span>
                  <input
                    type="text"
                    maxLength={180}
                    value={uploadForm.tags}
                    onChange={(e) => setUploadForm((prev) => ({ ...prev, tags: e.target.value }))}
                    placeholder="algebra, revision, term 2"
                  />
                </label>
              </div>

              <div className="sf-learn-upload-toggles">
                <label className="sf-learn-check-item">
                  <input
                    type="checkbox"
                    checked={uploadForm.visibleToParents}
                    onChange={(e) =>
                      setUploadForm((prev) => ({ ...prev, visibleToParents: e.target.checked }))
                    }
                  />
                  <span>Visible to linked parents (when school parent access is enabled)</span>
                </label>
                {isLeadership ? (
                  <label className="sf-learn-check-item">
                    <input
                      type="checkbox"
                      checked={uploadForm.allowDownload}
                      onChange={(e) =>
                        setUploadForm((prev) => ({ ...prev, allowDownload: e.target.checked }))
                      }
                    />
                    <span>Allow students to download this PDF</span>
                  </label>
                ) : null}
              </div>

              <label className="sf-learn-file-drop">
                <span>
                  PDF File * (Max{" "}
                  {formatFileSize(data?.entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES)})
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={uploading}
                  onChange={handleFileChange}
                />
                {uploadFile ? (
                  <small className="sf-num">
                    Selected: <strong>{uploadFile.name}</strong> ({formatFileSize(uploadFile.size)})
                  </small>
                ) : (
                  <small>Only verified PDF documents (.pdf) are accepted.</small>
                )}
              </label>

              {isTeacher && requireTeacherApproval ? (
                <p className="sf-learn-inline-notice">
                  Your school requires leadership approval for teacher uploads. This document will
                  enter Pending Review after upload.
                </p>
              ) : null}

              {uploading ? (
                <div className="sf-learn-progress-wrap" role="status" aria-live="polite">
                  <div className="sf-learn-progress-track">
                    <div
                      className="sf-learn-progress-fill"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <span className="sf-num">
                    {uploadStatusText} ({uploadProgress}%)
                  </span>
                </div>
              ) : null}

              {uploadError ? <div className="sf-learn-error-box">{uploadError}</div> : null}

              <div className="sf-learn-modal-actions">
                <button
                  type="button"
                  className="sf-learn-btn-ghost"
                  disabled={uploading}
                  onClick={() => setShowUploadModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="sf-learn-btn-primary" disabled={uploading}>
                  {uploading ? "Uploading…" : "Upload PDF"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* EDIT RESOURCE DETAILS MODAL */}
      {editingResource && editForm ? (
        <div
          className="sf-learn-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Edit library resource details"
        >
          <div className="sf-learn-modal">
            <div className="sf-learn-modal-head">
              <h3>Edit Resource Details</h3>
              <button
                type="button"
                className="sf-learn-btn-ghost sf-learn-btn-compact"
                disabled={savingEdit}
                onClick={() => {
                  setEditingResource(null);
                  setEditForm(null);
                }}
                aria-label="Close edit modal"
              >
                ×
              </button>
            </div>

            <form className="sf-learn-upload-form" onSubmit={handleEditSubmit}>
              <div className="sf-learn-form-grid">
                <label>
                  <span>Library Collection *</span>
                  <select
                    required
                    value={editForm.collectionId}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, collectionId: e.target.value }))
                    }
                  >
                    {collections
                      .filter((c) => c.is_active !== false && !c.is_coming_soon)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  <span>Document Role *</span>
                  <select
                    value={editForm.documentRole}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, documentRole: e.target.value }))
                    }
                  >
                    {DOCUMENT_ROLES.map((dr) => (
                      <option key={dr.key} value={dr.key}>
                        {dr.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                <span>Title *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={180}
                  value={editForm.title}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  rows={2}
                  maxLength={1200}
                  value={editForm.description}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </label>

              <div className="sf-learn-form-grid">
                <label>
                  <span>Education Level *</span>
                  <select
                    value={editForm.educationLevel}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, educationLevel: e.target.value }))
                    }
                  >
                    {EDUCATION_LEVELS.map((lvl) => (
                      <option key={lvl.key} value={lvl.key}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Subject</span>
                  {subjects.length > 0 ? (
                    <select
                      value={editForm.subjectId}
                      onChange={(e) => {
                        const subj = subjects.find((s) => s.id === e.target.value);
                        setEditForm((prev) => ({
                          ...prev,
                          subjectId: e.target.value,
                          subjectName: subj?.name || "",
                        }));
                      }}
                    >
                      <option value="">General / All Subjects</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={editForm.subjectName}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, subjectName: e.target.value }))
                      }
                    />
                  )}
                </label>
              </div>

              <div className="sf-learn-form-grid sf-learn-form-grid--3">
                <label>
                  <span>Academic Year</span>
                  <input
                    type="text"
                    maxLength={20}
                    value={editForm.academicYear}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, academicYear: e.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>Term</span>
                  <select
                    value={editForm.termLabel}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, termLabel: e.target.value }))
                    }
                  >
                    <option value="">Any Term</option>
                    {TERM_LABELS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Exam Type</span>
                  <select
                    value={editForm.examType}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, examType: e.target.value }))
                    }
                  >
                    <option value="">Select exam…</option>
                    {EXAM_TYPES.map((ex) => (
                      <option key={ex} value={ex}>
                        {ex}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="sf-learn-form-grid">
                <label>
                  <span>Audience *</span>
                  <select
                    value={editForm.audienceScope}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, audienceScope: e.target.value }))
                    }
                  >
                    {AUDIENCE_SCOPES.filter((sc) => {
                      if (isTeacher && (sc.key === "all_students" || sc.key === "admin_only")) {
                        return false;
                      }
                      return true;
                    }).map((sc) => (
                      <option key={sc.key} value={sc.key}>
                        {sc.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Content Rights / License *</span>
                  <select
                    value={editForm.licenseType}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, licenseType: e.target.value }))
                    }
                  >
                    {LICENSE_TYPES.map((lt) => (
                      <option key={lt.key} value={lt.key}>
                        {lt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {editForm.audienceScope === "specific_classes" ? (
                <div className="sf-learn-class-picker">
                  <span>
                    Target Classes *{" "}
                    {isTeacher ? "(limited to your assigned classes)" : ""}
                  </span>
                  <div className="sf-learn-checkbox-grid">
                    {uploadableClasses.map((cls) => {
                      const checked = editForm.classIds.includes(cls.id);
                      return (
                        <label key={cls.id} className="sf-learn-check-item">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextIds = e.target.checked
                                ? [...editForm.classIds, cls.id]
                                : editForm.classIds.filter((id) => id !== cls.id);
                              setEditForm((prev) => ({ ...prev, classIds: nextIds }));
                            }}
                          />
                          <span>{cls.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="sf-learn-form-grid">
                <label>
                  <span>Author / Source</span>
                  <input
                    type="text"
                    maxLength={140}
                    value={editForm.authorOrSource}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, authorOrSource: e.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>Tags (comma-separated)</span>
                  <input
                    type="text"
                    maxLength={180}
                    value={editForm.tags}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, tags: e.target.value }))}
                  />
                </label>
              </div>

              <div className="sf-learn-upload-toggles">
                <label className="sf-learn-check-item">
                  <input
                    type="checkbox"
                    checked={editForm.visibleToParents}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, visibleToParents: e.target.checked }))
                    }
                  />
                  <span>Visible to linked parents (when school parent access is enabled)</span>
                </label>
                {isLeadership ? (
                  <label className="sf-learn-check-item">
                    <input
                      type="checkbox"
                      checked={editForm.allowDownload}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, allowDownload: e.target.checked }))
                      }
                    />
                    <span>Allow students to download this PDF</span>
                  </label>
                ) : null}
              </div>

              {editError ? <div className="sf-learn-error-box">{editError}</div> : null}

              <div className="sf-learn-modal-actions">
                <button
                  type="button"
                  className="sf-learn-btn-ghost"
                  disabled={savingEdit}
                  onClick={() => {
                    setEditingResource(null);
                    setEditForm(null);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="sf-learn-btn-primary" disabled={savingEdit}>
                  {savingEdit ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* REPLACE PDF MODAL */}
      {replacingResource ? (
        <div
          className="sf-learn-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Replace PDF document"
        >
          <div className="sf-learn-modal">
            <div className="sf-learn-modal-head">
              <h3>Replace PDF File</h3>
              <button
                type="button"
                className="sf-learn-btn-ghost sf-learn-btn-compact"
                disabled={replacing}
                onClick={() => setReplacingResource(null)}
                aria-label="Close replace PDF modal"
              >
                ×
              </button>
            </div>

            <form className="sf-learn-upload-form" onSubmit={handleReplaceSubmit}>
              <p className="muted">
                Replacing the PDF for <strong>{replacingResource.title}</strong> keeps all
                collection, class, and linked-document associations intact and removes the previous
                private file after verification.
              </p>

              <label className="sf-learn-file-drop">
                <span>
                  New PDF File * (Max{" "}
                  {formatFileSize(data?.entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES)})
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={replacing}
                  onChange={handleReplaceFileChange}
                />
                {replaceFile ? (
                  <small className="sf-num">
                    Selected: <strong>{replaceFile.name}</strong> ({formatFileSize(replaceFile.size)})
                  </small>
                ) : (
                  <small>Only verified PDF documents (.pdf) are accepted.</small>
                )}
              </label>

              {replacing ? (
                <div className="sf-learn-progress-wrap" role="status" aria-live="polite">
                  <div className="sf-learn-progress-track">
                    <div
                      className="sf-learn-progress-fill"
                      style={{ width: `${replaceProgress}%` }}
                    />
                  </div>
                  <span className="sf-num">
                    {replaceStatusText} ({replaceProgress}%)
                  </span>
                </div>
              ) : null}

              {replaceError ? <div className="sf-learn-error-box">{replaceError}</div> : null}

              <div className="sf-learn-modal-actions">
                <button
                  type="button"
                  className="sf-learn-btn-ghost"
                  disabled={replacing}
                  onClick={() => setReplacingResource(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="sf-learn-btn-primary" disabled={replacing}>
                  {replacing ? "Replacing…" : "Replace PDF"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* FULL-SCREEN IN-APP PDF.JS READER */}
      {readerState ? (
        <LearnPdfReader
          title={readerState.resource?.title}
          subtitle={[
            readerState.resource?.subject_name,
            readerState.resource?.academic_year,
            readerState.resource?.exam_type,
          ]
            .filter(Boolean)
            .join(" · ")}
          signedUrl={readerState.signedUrl}
          expiresIn={readerState.expiresIn || 300}
          initialPage={readerState.initialPage || 1}
          bookmarkedPages={
            normalizeReadingEntry(readingState[readerState.resource?.id]).bookmarkedPages
          }
          isSaved={Boolean(normalizeReadingEntry(readingState[readerState.resource?.id]).saved)}
          canDownload={readerState.canDownload}
          syncStatus={syncStatus}
          onToggleBookmark={(page) => handleToggleBookmarkPage(readerState.resource?.id, page)}
          onToggleSave={() => handleToggleSaveResource(readerState.resource?.id)}
          onProgressChange={handleReaderProgressChange}
          onDownload={() => downloadResourcePdf(readerState.resource)}
          onClose={() => {
            flushCloudSync();
            setReaderState(null);
          }}
          onRefreshUrl={() =>
            openResourceInReader(
              readerState.resource,
              normalizeReadingEntry(readingState[readerState.resource?.id]).lastPage || 1
            )
          }
        />
      ) : null}
    </div>
  );
}

export function mountSchoolFlowLearn(container, options = {}) {
  if (!container) return () => {};
  const root = createRoot(container);
  root.render(<SchoolFlowLearnApp {...options} />);
  return () => {
    try {
      root.unmount();
    } catch {
      // ignore unmount errors
    }
  };
}
