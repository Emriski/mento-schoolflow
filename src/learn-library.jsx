import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { LearnPdfReader } from "./learn-pdf-reader.jsx";
import { LearnScriptureReader } from "./learn-scripture.jsx";
import { LearnClassroomHub } from "./learn-classroom.jsx";
import {
  AUDIENCE_SCOPES,
  DOCUMENT_ROLES,
  EDUCATION_LEVELS,
  EXAM_TYPES,
  LEARN_MAX_FILE_SIZE_BYTES,
  LEARN_MAX_VIDEO_FILE_SIZE_BYTES,
  LICENSE_TYPES,
  TERM_LABELS,
  buildLearnBreadcrumbs,
  filterLearnResources,
  formatFileSize,
  getDocumentRoleLabel,
  getEducationLevelLabel,
  getLicenseTypeLabel,
  resolveClassEducationLevel,
  validateMp4UploadCandidate,
  validatePdfUploadCandidate,
} from "./learn-utils.js";

function CollectionIcon({ iconKey }) {
  if (iconKey === "exam") {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="9" y1="13" x2="15" y2="13" />
        <line x1="9" y1="17" x2="13" y2="17" />
      </svg>
    );
  }
  if (iconKey === "lab") {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 3h6" />
        <path d="M10 3v6.2l-4.7 8.1A2 2 0 0 0 7 20.3h10a2 2 0 0 0 1.7-3L14 9.2V3" />
      </svg>
    );
  }
  if (iconKey === "scroll") {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4" />
        <path d="M19 17V5a2 2 0 0 0-2-2H4" />
      </svg>
    );
  }
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
    </svg>
  );
}

function uploadFileWithProgress(signedUrl, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", file.type || (String(file.name || "").toLowerCase().endsWith(".mp4") ? "video/mp4" : "application/pdf"));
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
    xhr.onerror = () => reject(new Error("Network error while uploading PDF. Please check your connection and try again."));
    xhr.onabort = () => reject(new Error("Upload was cancelled."));
    xhr.send(file);
  });
}

function SchoolFlowLearnApp({
  portalMode = "staff",
  getAccessToken,
  getSchoolId,
  db,
  currentUserName = "",
  onNotify,
  onBootstrapData,
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  // Navigation hierarchy state
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [selectedLevel, setSelectedLevel] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [termFilter, setTermFilter] = useState("");
  const [examTypeFilter, setExamTypeFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // all | pending_review | my_uploads
  const [selectedResourceId, setSelectedResourceId] = useState("");

  // Modals & reader state
  const [readerState, setReaderState] = useState(null); // { resource, signedUrl, canDownload, filename }
  const [openingReaderId, setOpeningReaderId] = useState("");
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showAdminDrawer, setShowAdminDrawer] = useState(false);

  // Moderation & delete inline state (zero window.confirm)
  const [rejectingId, setRejectingId] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkType, setLinkType] = useState("marking_scheme");
  const [busyAction, setBusyAction] = useState("");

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

  // Collection creation form state
  const [newCollectionForm, setNewCollectionForm] = useState({
    title: "",
    description: "",
    collectionType: "general",
  });

  const notify = useCallback(
    (msg, type = "info") => {
      if (typeof onNotify === "function") onNotify(msg, type);
    },
    [onNotify]
  );

  const apiCall = useCallback(
    async (method, path, body) => {
      const token = await getAccessToken?.();
      if (!token) throw new Error("Your sign-in session has expired. Please sign in again.");
      const schoolId = typeof getSchoolId === "function" ? getSchoolId() : "";
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "X-SchoolFlow-Portal": portalMode,
      };
      if (schoolId) headers["X-SchoolFlow-School-Id"] = schoolId;
      if (body !== undefined) headers["Content-Type"] = "application/json";

      const res = await fetch(path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || "SchoolFlow Learn request failed.");
      }
      return json;
    },
    [getAccessToken, getSchoolId, portalMode]
  );

  const loadLibrary = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const payload = await apiCall("GET", "/api/learn?view=bootstrap");
        setData(payload);
        if (typeof onBootstrapData === "function") onBootstrapData(payload);
      } catch (err) {
        setError(err?.message || "Unable to load SchoolFlow Learn.");
      } finally {
        setLoading(false);
      }
    },
    [apiCall, onBootstrapData]
  );

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  const role = data?.role || (portalMode === "student" ? "student" : portalMode === "parent" ? "parent" : "teacher");
  const isLeadership = role === "admin" || role === "head_teacher";
  const isAdmin = role === "admin";
  const isTeacher = role === "teacher";
  const canUpload = isLeadership || isTeacher;

  const collections = useMemo(() => data?.collections || [], [data]);
  const resources = useMemo(() => data?.resources || [], [data]);
  const classes = useMemo(() => data?.classes || [], [data]);
  const subjects = useMemo(() => data?.subjects || [], [data]);
  const teacherAssignedClassIds = useMemo(
    () => new Set(data?.teacherAssignedClassIds || []),
    [data]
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

  // Search or status queue bypasses drill-down to show direct matches
  const isFlatListMode =
    Boolean(searchQuery.trim()) || statusFilter !== "all";

  const scopedResources = useMemo(() => {
    let list = resources;
    if (statusFilter === "pending_review") {
      list = list.filter((r) => r.approval_status === "pending_review");
    } else if (statusFilter === "my_uploads") {
      list = list.filter((r) => r.uploaded_by === data?.currentUserId);
    }
    return filterLearnResources(list, {
      collectionId: isFlatListMode ? "" : selectedCollectionId,
      educationLevel: isFlatListMode ? "" : selectedLevel,
      classId: isFlatListMode ? "" : selectedClassId,
      subjectName: isFlatListMode ? "" : selectedSubject,
      academicYear: isFlatListMode ? "" : selectedYear,
      termLabel: termFilter,
      examType: examTypeFilter,
      query: searchQuery,
    });
  }, [
    resources,
    statusFilter,
    isFlatListMode,
    selectedCollectionId,
    selectedLevel,
    selectedClassId,
    selectedSubject,
    selectedYear,
    termFilter,
    examTypeFilter,
    searchQuery,
    data?.currentUserId,
  ]);

  const collectionCounts = useMemo(() => {
    const map = new Map();
    for (const r of resources) {
      if (r.approval_status === "archived") continue;
      map.set(r.collection_id, (map.get(r.collection_id) || 0) + 1);
    }
    return map;
  }, [resources]);

  // Available education levels inside selected collection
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

  // Classes inside selected level
  const classesInLevel = useMemo(() => {
    if (!selectedCollectionId || !selectedLevel) return [];
    const inLevel = resources.filter(
      (r) =>
        r.collection_id === selectedCollectionId &&
        r.education_level === selectedLevel &&
        r.approval_status !== "archived"
    );
    const matchingClasses = classes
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
    return matchingClasses;
  }, [selectedCollectionId, selectedLevel, resources, classes, role, data?.studentClassId, isLeadership]);

  // Subjects inside selected class (or level if no classes)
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

  // Academic years inside Past Questions subject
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
    [selectedCollection, selectedLevel, selectedClassRow, selectedSubject, selectedYear, selectedResource]
  );

  const handleBreadcrumbClick = (step) => {
    setSelectedResourceId("");
    setSearchQuery("");
    setStatusFilter("all");
    if (step === "home") {
      setSelectedCollectionId("");
      setSelectedLevel("");
      setSelectedClassId("");
      setSelectedSubject("");
      setSelectedYear("");
      setTermFilter("");
      setExamTypeFilter("");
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

  const openResourceInReader = async (resource) => {
    if (!resource?.id) return;
    setOpeningReaderId(resource.id);
    try {
      const resp = await apiCall("POST", "/api/learn", {
        action: "read_url",
        resourceId: resource.id,
        download: false,
      });
      if (resource.mime_type === "video/mp4") {
        setReaderState({
          resource,
          signedUrl: resp.signedUrl,
          canDownload: Boolean(resp.canDownload),
          filename: resp.filename || resource.original_filename,
          isVideo: true,
        });
        return;
      }
      let readingState = { bookmarks: [], progress: null };
      try {
        readingState = await apiCall("POST", "/api/learn", {
          action: "reading_state",
          resourceId: resource.id,
        });
      } catch {
        // The PDF remains readable if personal reading-state storage is temporarily unavailable.
      }
      setReaderState({
        resource,
        signedUrl: resp.signedUrl,
        canDownload: Boolean(resp.canDownload),
        filename: resp.filename || resource.original_filename,
        bookmarks: Array.isArray(readingState.bookmarks) ? readingState.bookmarks : [],
        initialPage: readingState.progress?.last_page || 1,
      });
    } catch (err) {
      notify(err?.message || "Could not open this PDF.", "error");
    } finally {
      setOpeningReaderId("");
    }
  };

  const saveReaderProgress = useCallback(async ({ pageNumber, totalPages }) => {
    const resourceId = readerState?.resource?.id;
    if (!resourceId || !Number.isInteger(pageNumber) || !Number.isInteger(totalPages)) return;
    try {
      await apiCall("POST", "/api/learn", {
        action: "save_progress",
        resourceId,
        lastPage: pageNumber,
        totalPages,
      });
    } catch {
      // Keep reading uninterrupted; the next page change retries the save.
    }
  }, [apiCall, readerState?.resource?.id]);

  const toggleReaderBookmark = useCallback(async (pageNumber) => {
    const resourceId = readerState?.resource?.id;
    if (!resourceId) return;
    try {
      const result = await apiCall("POST", "/api/learn", {
        action: "toggle_bookmark",
        resourceId,
        pageNumber,
      });
      setReaderState((current) => {
        if (!current || current.resource?.id !== resourceId) return current;
        const currentBookmarks = Array.isArray(current.bookmarks) ? current.bookmarks : [];
        return {
          ...current,
          bookmarks: result.bookmarked
            ? [...currentBookmarks, result.bookmark]
            : currentBookmarks.filter((item) => Number(item.page_number) !== Number(pageNumber)),
        };
      });
    } catch (err) {
      notify(err?.message || "Could not update this bookmark.", "error");
    }
  }, [apiCall, notify, readerState?.resource?.id]);

  const downloadResourcePdf = async (resource) => {
    if (!resource?.id) return;
    try {
      const resp = await apiCall("POST", "/api/learn", {
        action: "read_url",
        resourceId: resource.id,
        download: true,
      });
      if (!resp.signedUrl) throw new Error("Download link unavailable.");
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

  const openUploadModalWithContext = () => {
    const firstActiveCol =
      collections.find((c) => c.id === selectedCollectionId && !c.is_coming_soon) ||
      collections.find((c) => !c.is_coming_soon && c.is_active !== false);
    const defaultClasses =
      selectedClassId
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
      const isVideo = collections.find((c) => c.id === uploadForm.collectionId)?.collection_type === "practical_videos";
      const headerLength = isVideo ? 12 : 5;
      const headerBuf = await file.slice(0, headerLength).arrayBuffer();
      const headerBytes = new Uint8Array(headerBuf);
      const candidate = {
        filename: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        headerBytes,
      };
      const check = isVideo
        ? validateMp4UploadCandidate(candidate, {
            maxBytes: Math.min(data?.entitlement?.max_file_size_bytes || LEARN_MAX_VIDEO_FILE_SIZE_BYTES, LEARN_MAX_VIDEO_FILE_SIZE_BYTES),
          })
        : validatePdfUploadCandidate(candidate, {
            maxBytes: data?.entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES,
          });
      if (!check.valid) {
        setUploadFile(null);
        setUploadError(check.error);
        return;
      }
      setUploadFile(file);
      if (!uploadForm.title.trim()) {
        const cleanTitle = file.name.replace(/\.(pdf|mp4)$/i, "").replace(/[-_]+/g, " ").trim();
        setUploadForm((prev) => ({ ...prev, title: cleanTitle.slice(0, 120) }));
      }
    } catch {
      setUploadFile(null);
      setUploadError("Could not read the selected file. Please choose a valid PDF or MP4 video.");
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
      setUploadError("Please select a file to upload.");
      return;
    }

    const col = collections.find((c) => c.id === uploadForm.collectionId);
    const isVideoUpload = col?.collection_type === "practical_videos";
    const resolvedResourceType = isVideoUpload
      ? "video_file"
      : uploadForm.documentRole === "marking_scheme"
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
        mimeType: uploadFile.type || (isVideoUpload ? "video/mp4" : "application/pdf"),
        fileSizeBytes: uploadFile.size,
        audienceScope: uploadForm.audienceScope,
        classIds: uploadForm.classIds,
      });

      setUploadStatusText(isVideoUpload ? "Uploading MP4 video to private school storage…" : "Uploading PDF to private school storage…");
      await uploadFileWithProgress(intent.signedUploadUrl, uploadFile, (pct) => {
        setUploadProgress(Math.max(10, Math.min(92, pct)));
      });

      setUploadProgress(95);
      setUploadStatusText(isVideoUpload ? "Verifying video and saving library record…" : "Verifying PDF and saving library record…");

      const selectedSubjObj = subjects.find((s) => s.id === uploadForm.subjectId);
      const finalResp = await apiCall("POST", "/api/learn", {
        action: "finalize_upload",
        resourceId: intent.resourceId,
        storagePath: intent.storagePath,
        collectionId: uploadForm.collectionId,
        filename: uploadFile.name,
        mimeType: isVideoUpload ? "video/mp4" : "application/pdf",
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

  if (loading && !data) {
    return (
      <div className="sf-learn-shell">
        <div className="sf-learn-empty-card">
          <div className="sf-learn-spinner" aria-hidden="true" />
          <p>Loading SchoolFlow Learn…</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="sf-learn-shell">
        <div className="sf-learn-empty-card">
          <h3>Could not open SchoolFlow Learn</h3>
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
            <CollectionIcon iconKey="books" />
          </div>
          <span className="sf-learn-kicker">Premium Add-On Module</span>
          <h2>SchoolFlow Learn — Digital Learning Library</h2>
          <p className="muted">
            SchoolFlow Learn gives your school a structured, private library for E-books, Textbooks,
            and Past Questions with an in-app mobile PDF reader for teachers and students. It is
            provisioned separately from your Standard SchoolFlow subscription.
          </p>
          <div className="sf-learn-locked-meta">
            <span>Status: <strong>{data.entitlement?.status || "Inactive"}</strong></span>
            <span>·</span>
            <span>School: <strong>{data.schoolName || "Your School"}</strong></span>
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

  // Parent portal when school turned off allow_parent_access
  if (data && role === "parent" && !data.parentAccessEnabled) {
    return (
      <div className="sf-learn-shell">
        <div className="sf-learn-empty-card">
          <h3>Parent library access is currently disabled</h3>
          <p className="muted">
            Your school has not enabled parent browsing for SchoolFlow Learn. Students can continue
            reading approved materials directly in the Student Portal.
          </p>
        </div>
      </div>
    );
  }

  const pendingCount = Number(data?.stats?.pendingReview || 0);
  const uploadableClasses = isTeacher
    ? classes.filter((c) => teacherAssignedClassIds.has(c.id))
    : classes;

  // Determine which drill-down stage we are rendering when not in flat search/queue mode
  const renderDrilldownBody = () => {
    if (selectedCollectionId === "__classroom__") {
      return (
        <LearnClassroomHub
          db={db}
          apiCall={apiCall}
          schoolId={data?.schoolId || (typeof getSchoolId === "function" ? getSchoolId() : "")}
          schoolName={data?.schoolName || "SchoolFlow"}
          userId={data?.currentUserId || ""}
          userName={currentUserName || ""}
          role={role}
          classes={classes}
          studentClassId={data?.studentClassId || ""}
          parentLinkedClassIds={data?.parentLinkedClassIds || []}
          teacherAssignedClassIds={data?.teacherAssignedClassIds || []}
          parentAccessEnabled={Boolean(data?.parentAccessEnabled)}
          onNotify={notify}
          onBack={() => {
            setSelectedCollectionId("");
            setSelectedLevel("");
            setSelectedClassId("");
            setSearchQuery("");
          }}
        />
      );
    }

    if (selectedResource) {
      const linked = Array.isArray(selectedResource.linked_resources)
        ? selectedResource.linked_resources
        : [];
      const linkableCandidates = resources.filter(
        (r) =>
          r.id !== selectedResource.id &&
          r.approval_status !== "archived" &&
          !linked.some((l) => l.resource_id === r.id)
      );

      return (
        <article className="sf-learn-detail-card">
          <div className="sf-learn-detail-head">
            <div>
              <span className="sf-learn-kicker">
                {getDocumentRoleLabel(selectedResource.document_role)}
                {selectedResource.subject_name ? ` · ${selectedResource.subject_name}` : ""}
                {selectedResource.academic_year ? ` · ${selectedResource.academic_year}` : ""}
              </span>
              <h3>{selectedResource.title}</h3>
            </div>
            {isLeadership || isTeacher ? (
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
              <dt>Level</dt>
              <dd>{getEducationLevelLabel(selectedResource.education_level)}</dd>
            </div>
            <div>
              <dt>Audience</dt>
              <dd>
                {selectedResource.audience_scope === "all_students"
                  ? "All students"
                  : selectedResource.audience_scope === "teachers_only"
                    ? "Teachers & leadership"
                    : selectedResource.audience_scope === "admin_only"
                      ? "Administrators only"
                      : selectedResource.class_names?.length
                        ? selectedResource.class_names.join(", ")
                        : "Assigned classes"}
              </dd>
            </div>
            {selectedResource.term_label ? (
              <div>
                <dt>Term</dt>
                <dd>{selectedResource.term_label}</dd>
              </div>
            ) : null}
            {selectedResource.exam_type ? (
              <div>
                <dt>Exam Type</dt>
                <dd>{selectedResource.exam_type}</dd>
              </div>
            ) : null}
            <div>
              <dt>Source / License</dt>
              <dd>
                {selectedResource.author_or_source
                  ? `${selectedResource.author_or_source} · `
                  : ""}
                {getLicenseTypeLabel(selectedResource.license_type)}
              </dd>
            </div>
            <div>
              <dt>File Size</dt>
              <dd className="sf-num">{formatFileSize(selectedResource.file_size_bytes)}</dd>
            </div>
          </dl>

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
              {openingReaderId === selectedResource.id ? "Opening PDF…" : "Read in App"}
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
            <button
              type="button"
              className="sf-learn-btn-ghost"
              onClick={() => setSelectedResourceId("")}
            >
              Back to List
            </button>
          </div>

          {(linked.length > 0 || isLeadership) ? (
            <div className="sf-learn-linked-section">
              <h4>Related Documents</h4>
              {linked.length > 0 ? (
                <ul className="sf-learn-linked-list">
                  {linked.map((item) => {
                    const targetObj = resources.find((r) => r.id === item.resource_id);
                    return (
                      <li key={item.link_id} className="sf-learn-linked-row">
                        <div>
                          <strong>{item.title}</strong>
                          <span className="muted">
                            {" "}
                            · {getDocumentRoleLabel(item.document_role)}
                          </span>
                        </div>
                        <div className="sf-learn-linked-row-actions">
                          {targetObj ? (
                            <button
                              type="button"
                              className="sf-learn-btn-secondary"
                              onClick={() => setSelectedResourceId(targetObj.id)}
                            >
                              Open
                            </button>
                          ) : null}
                          {isLeadership ? (
                            <button
                              type="button"
                              className="sf-learn-btn-ghost"
                              disabled={busyAction === `unlink:${item.link_id}`}
                              onClick={() => handleUnlinkResource(item.link_id)}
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
                <p className="muted">No marking schemes or companion files linked yet.</p>
              )}

              {isLeadership && linkableCandidates.length > 0 ? (
                <div className="sf-learn-link-builder">
                  <select
                    value={linkTargetId}
                    onChange={(e) => setLinkTargetId(e.target.value)}
                    aria-label="Choose related document to link"
                  >
                    <option value="">Link another document…</option>
                    {linkableCandidates.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.title} ({getDocumentRoleLabel(cand.document_role)})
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
                    <option value="companion">Companion Guide</option>
                    <option value="edition">Related Edition</option>
                  </select>
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    disabled={!linkTargetId || busyAction === "link"}
                    onClick={() => handleLinkResource(selectedResource.id)}
                  >
                    Link
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {isLeadership ? (
            <div className="sf-learn-moderation-bar">
              {selectedResource.approval_status !== "approved" ? (
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  disabled={busyAction === `review:${selectedResource.id}`}
                  onClick={() => handleReviewAction(selectedResource.id, "approved")}
                >
                  Approve &amp; Publish
                </button>
              ) : null}
              {selectedResource.approval_status !== "rejected" ? (
                <button
                  type="button"
                  className="sf-learn-btn-secondary"
                  onClick={() => {
                    setRejectingId(selectedResource.id);
                    setRejectReason(selectedResource.rejection_reason || "");
                  }}
                >
                  Reject
                </button>
              ) : null}
              <button
                type="button"
                className="sf-learn-btn-secondary"
                disabled={busyAction === `review:${selectedResource.id}`}
                onClick={() =>
                  handleReviewAction(
                    selectedResource.id,
                    selectedResource.approval_status === "archived" ? "approved" : "archived"
                  )
                }
              >
                {selectedResource.approval_status === "archived" ? "Restore" : "Archive"}
              </button>
              {confirmDeleteId === selectedResource.id ? (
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
              )}
            </div>
          ) : null}

          {rejectingId === selectedResource.id ? (
            <div className="sf-learn-reject-box">
              <label htmlFor="sfLearnRejectReason">Reason for rejection (visible to uploader)</label>
              <input
                id="sfLearnRejectReason"
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g., Missing class assignment or blurry scan"
              />
              <div className="sf-learn-reject-actions">
                <button
                  type="button"
                  className="sf-learn-btn-danger"
                  disabled={busyAction === `review:${selectedResource.id}`}
                  onClick={() => handleReviewAction(selectedResource.id, "rejected", rejectReason)}
                >
                  Submit Rejection
                </button>
                <button
                  type="button"
                  className="sf-learn-btn-ghost"
                  onClick={() => setRejectingId("")}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </article>
      );
    }

    if (selectedCollection?.collection_type === "scripture") {
      return <LearnScriptureReader key={(data?.currentUserId || "scripture") + ":" + (data?.schoolId || "")} userId={data?.currentUserId || ""} schoolId={data?.schoolId || (typeof getSchoolId === "function" ? getSchoolId() : "")} db={db} />;
    }

    // Flat search results or approval queue list
    if (isFlatListMode) {
      return renderResourceList(
        scopedResources,
        statusFilter === "pending_review"
          ? "No resources are waiting for approval."
          : "No matching resources found for your search."
      );
    }

    // Stage 0: Library Home — Collection Cards
    if (!selectedCollection) {
      return (
        <div className="sf-learn-collections-grid">
          <button
            type="button"
            className="sf-learn-collection-card"
            onClick={() => {
              setSelectedCollectionId("__classroom__");
              setSelectedLevel("");
              setSelectedClassId("");
              setSelectedSubject("");
              setSelectedYear("");
            }}
          >
            <div className="sf-learn-collection-icon"><span aria-hidden="true">💬</span></div>
            <div className="sf-learn-collection-body">
              <strong>Classroom</strong>
              <p>Class discussions, live lessons, classroom chat and collaborative whiteboard.</p>
              <span className="sf-learn-collection-meta">Class learning space</span>
            </div>
          </button>
          {collections.map((col) => {
            const count = collectionCounts.get(col.id) || 0;
            const comingSoon = Boolean(col.is_coming_soon);
            return (
              <button
                key={col.id}
                type="button"
                className={`sf-learn-collection-card${comingSoon ? " sf-learn-collection-card--soon" : ""}`}
                onClick={() => {
                  if (comingSoon) {
                    notify(`${col.title} is scheduled for a future SchoolFlow Learn release.`, "info");
                    return;
                  }
                  setSelectedCollectionId(col.id);
                  setSelectedLevel("");
                  setSelectedClassId("");
                  setSelectedSubject("");
                  setSelectedYear("");
                }}
              >
                <div className="sf-learn-collection-icon">
                  <CollectionIcon iconKey={col.icon_key} />
                </div>
                <div className="sf-learn-collection-body">
                  <strong>{col.title}</strong>
                  <p>{col.description}</p>
                  <span className="sf-learn-collection-meta sf-num">
                    {comingSoon
                      ? "Upcoming module"
                      : `${count} ${count === 1 ? "resource" : "resources"}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      );
    }

    // Stage 1: Education Level drill-down
    if (!selectedLevel) {
      if (!levelsInCollection.length) {
        return (
          <div className="sf-learn-empty-card">
            <h3>No resources in {selectedCollection.title} yet</h3>
            <p className="muted">
              {canUpload
                ? "Upload your first PDF textbook or past paper to begin organizing this collection."
                : "Approved resources for your class will appear here as soon as your school publishes them."}
            </p>
            {canUpload ? (
              <button type="button" className="sf-learn-btn-primary" onClick={openUploadModalWithContext}>
                Upload Resource
              </button>
            ) : null}
          </div>
        );
      }
      return (
        <div className="sf-learn-folder-list">
          {levelsInCollection.map((lvl) => (
            <button
              key={lvl.key}
              type="button"
              className="sf-learn-folder-row"
              onClick={() => {
                setSelectedLevel(lvl.key);
                setSelectedClassId("");
                setSelectedSubject("");
                setSelectedYear("");
              }}
            >
              <div className="sf-learn-folder-row-main">
                <strong>{lvl.label}</strong>
                <span className="muted sf-num">
                  {lvl.count} {lvl.count === 1 ? "resource" : "resources"}
                </span>
              </div>
              <span className="sf-learn-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      );
    }

    // Stage 2: Class drill-down (when classes exist in this level)
    if (!selectedClassId && classesInLevel.length > 0) {
      return (
        <div className="sf-learn-folder-list">
          {classesInLevel.map((cls) => (
            <button
              key={cls.id}
              type="button"
              className="sf-learn-folder-row"
              onClick={() => {
                setSelectedClassId(cls.id);
                setSelectedSubject("");
                setSelectedYear("");
              }}
            >
              <div className="sf-learn-folder-row-main">
                <strong>{cls.name}</strong>
                <span className="muted sf-num">
                  {cls.count} {cls.count === 1 ? "resource" : "resources"}
                </span>
              </div>
              <span className="sf-learn-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      );
    }

    // Stage 3: Subject drill-down
    if (!selectedSubject) {
      if (!subjectsInScope.length) {
        return (
          <div className="sf-learn-empty-card">
            <h3>No resources in this class yet</h3>
            <p className="muted">
              {canUpload
                ? "Upload a PDF resource for this class to make it available here."
                : "No approved documents have been shared for this class yet."}
            </p>
            {canUpload ? (
              <button type="button" className="sf-learn-btn-primary" onClick={openUploadModalWithContext}>
                Upload Resource
              </button>
            ) : null}
          </div>
        );
      }
      return (
        <div className="sf-learn-folder-list">
          {subjectsInScope.map((subj) => (
            <button
              key={subj.name}
              type="button"
              className="sf-learn-folder-row"
              onClick={() => {
                setSelectedSubject(subj.name);
                setSelectedYear("");
              }}
            >
              <div className="sf-learn-folder-row-main">
                <strong>{subj.name}</strong>
                <span className="muted sf-num">
                  {subj.count} {subj.count === 1 ? "document" : "documents"}
                </span>
              </div>
              <span className="sf-learn-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      );
    }

    // Stage 4 (Past Questions only): Academic Year drill-down
    if (isPastQuestionsCollection && !selectedYear && yearsInSubject.length > 0) {
      return (
        <div className="sf-learn-folder-list">
          {yearsInSubject.map((yr) => (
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
              <span className="sf-learn-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      );
    }

    // Stage 5: Final Resource List (with Term / Exam Type filters for Past Questions)
    return (
      <div>
        {isPastQuestionsCollection ? (
          <div className="sf-learn-subfilters">
            <select
              value={termFilter}
              onChange={(e) => setTermFilter(e.target.value)}
              aria-label="Filter by term"
            >
              <option value="">All terms</option>
              {TERM_LABELS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select
              value={examTypeFilter}
              onChange={(e) => setExamTypeFilter(e.target.value)}
              aria-label="Filter by exam type"
            >
              <option value="">All exam types</option>
              {EXAM_TYPES.map((ex) => (
                <option key={ex} value={ex}>{ex}</option>
              ))}
            </select>
          </div>
        ) : null}
        {renderResourceList(scopedResources, "No resources match the selected filters.")}
      </div>
    );
  };

  const renderResourceList = (list, emptyMessage) => {
    if (!list.length) {
      return (
        <div className="sf-learn-empty-card">
          <p className="muted">{emptyMessage}</p>
        </div>
      );
    }
    return (
      <div className="sf-learn-resource-list">
        {list.map((res) => {
          const metaParts = [
            res.mime_type === "video/mp4" ? "Practical video" : getDocumentRoleLabel(res.document_role),
            res.subject_name,
            res.academic_year,
            res.term_label,
            res.exam_type,
            formatFileSize(res.file_size_bytes),
          ].filter(Boolean);
          const linkedCount = Array.isArray(res.linked_resources) ? res.linked_resources.length : 0;

          return (
            <div key={res.id} className="sf-learn-resource-row">
              <button
                type="button"
                className="sf-learn-resource-row-main"
                onClick={() => setSelectedResourceId(res.id)}
              >
                <div className="sf-learn-resource-title-line">
                  <strong>{res.title}</strong>
                  {(isLeadership || isTeacher) && res.approval_status !== "approved" ? (
                    <span className={`sf-learn-status sf-learn-status--${res.approval_status}`}>
                      {res.approval_status.replace("_", " ")}
                    </span>
                  ) : null}
                </div>
                <div className="sf-learn-resource-meta">
                  {metaParts.join(" · ")}
                  {linkedCount > 0
                    ? ` · ${linkedCount} linked ${linkedCount === 1 ? "doc" : "docs"}`
                    : ""}
                </div>
              </button>
              <div className="sf-learn-resource-row-actions">
                <button
                  type="button"
                  className="sf-learn-btn-primary"
                  disabled={openingReaderId === res.id}
                  onClick={() => openResourceInReader(res)}
                >
                  {openingReaderId === res.id ? "Opening…" : res.mime_type === "video/mp4" ? "Watch" : "Read"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const selectedUploadCollection = collections.find((c) => c.id === uploadForm.collectionId);
  const uploadIsPastQuestion = selectedUploadCollection?.collection_type === "past_questions";
  const uploadIsVideo = selectedUploadCollection?.collection_type === "practical_videos";

  return (
    <div className="sf-learn-shell">
      <div className="sf-learn-header">
        <div>
          <h2 className="sf-learn-heading">SchoolFlow Learn</h2>
          <p className="sf-learn-subheading">
            {role === "student" && data?.studentClassName
              ? `${data.schoolName || "Your School"} · ${data.studentClassName} Digital Library`
              : role === "parent"
                ? `${data?.schoolName || "Your School"} · Parent Reading Library (Read-only)`
                : `${data?.schoolName || "Your School"} · Digital Learning Library`}
          </p>
        </div>

        <div className="sf-learn-header-actions">
          {canUpload ? (
            <button type="button" className="sf-learn-btn-primary" onClick={openUploadModalWithContext}>
              Upload Resource
            </button>
          ) : null}
          {isTeacher ? (
            <button
              type="button"
              className={`sf-learn-btn-secondary${statusFilter === "my_uploads" ? " is-active" : ""}`}
              onClick={() => {
                setSelectedResourceId("");
                setStatusFilter((prev) => (prev === "my_uploads" ? "all" : "my_uploads"));
              }}
            >
              My Uploads
            </button>
          ) : null}
          {isLeadership && pendingCount > 0 ? (
            <button
              type="button"
              className={`sf-learn-btn-secondary${statusFilter === "pending_review" ? " is-active" : ""}`}
              onClick={() => {
                setSelectedResourceId("");
                setStatusFilter((prev) => (prev === "pending_review" ? "all" : "pending_review"));
              }}
            >
              Pending Review ({pendingCount})
            </button>
          ) : null}
          {isLeadership ? (
            <button
              type="button"
              className="sf-learn-btn-secondary"
              onClick={() => setShowAdminDrawer((v) => !v)}
            >
              {showAdminDrawer ? "Close Settings" : "Collections & Settings"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Search & quick filter strip */}
      <div className="sf-learn-search-bar">
        <div className="sf-learn-search-input-wrap">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSelectedResourceId("");
              setSearchQuery(e.target.value);
            }}
            placeholder="Search textbooks, past questions, subjects, years, or tags…"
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
        <div className="sf-learn-stats-strip sf-num">
          <span>{data?.stats?.totalResources || 0} published</span>
          {isLeadership ? (
            <>
              <span>·</span>
              <span>
                {formatFileSize(data?.stats?.usedStorageBytes || 0)} /{" "}
                {formatFileSize(data?.entitlement?.storage_quota_bytes || 0)}
              </span>
            </>
          ) : null}
        </div>
      </div>

      {/* Persistent clickable breadcrumbs */}
      {!isFlatListMode ? (
        <nav className="sf-learn-breadcrumbs" aria-label="Library navigation">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.id}>
                {idx > 0 ? <span className="sf-learn-crumb-sep" aria-hidden="true">/</span> : null}
                <button
                  type="button"
                  className={`sf-learn-crumb-btn${isLast ? " is-current" : ""}`}
                  disabled={isLast}
                  onClick={() => handleBreadcrumbClick(crumb.step)}
                >
                  {crumb.label}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      ) : (
        <div className="sf-learn-filter-banner">
          <span>
            {statusFilter === "pending_review"
              ? "Showing resources waiting for approval"
              : `Search results for "${searchQuery.trim()}"`}
          </span>
          <button
            type="button"
            className="sf-learn-btn-ghost"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
            }}
          >
            Back to Library
          </button>
        </div>
      )}

      {/* Admin Settings & Custom Collections Panel */}
      {showAdminDrawer && isLeadership ? (
        <section className="sf-learn-admin-panel">
          {isAdmin ? (
            <div className="sf-learn-admin-group">
              <h4>Library Access &amp; Moderation Settings</h4>
              <label className="sf-learn-toggle-row">
                <input
                  type="checkbox"
                  checked={Boolean(data?.entitlement?.allow_student_downloads)}
                  disabled={busyAction === "setting:allowStudentDownloads"}
                  onChange={(e) => handleSettingToggle("allowStudentDownloads", e.target.checked)}
                />
                <span>
                  <strong>Allow student PDF downloads</strong>
                  <small>When off, students read inside the in-app viewer without downloading files.</small>
                </span>
              </label>
              <label className="sf-learn-toggle-row">
                <input
                  type="checkbox"
                  checked={Boolean(data?.entitlement?.allow_parent_access)}
                  disabled={busyAction === "setting:allowParentAccess"}
                  onChange={(e) => handleSettingToggle("allowParentAccess", e.target.checked)}
                />
                <span>
                  <strong>Enable read-only Parent Portal tab</strong>
                  <small>Parents only see approved items explicitly marked visible to parents for their child's class.</small>
                </span>
              </label>
              <label className="sf-learn-toggle-row">
                <input
                  type="checkbox"
                  checked={Boolean(data?.entitlement?.trusted_teacher_publishing)}
                  disabled={busyAction === "setting:trustedTeacherPublishing"}
                  onChange={(e) =>
                    handleSettingToggle("trustedTeacherPublishing", e.target.checked)
                  }
                />
                <span>
                  <strong>Auto-approve teacher uploads</strong>
                  <small>When off, teacher uploads enter Pending Review until approved by an admin or head teacher.</small>
                </span>
              </label>
            </div>
          ) : null}

          <div className="sf-learn-admin-group">
            <h4>Add Custom Library Collection</h4>
            <form className="sf-learn-collection-form" onSubmit={handleCreateCollection}>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={newCollectionForm.title}
                onChange={(e) =>
                  setNewCollectionForm((p) => ({ ...p, title: e.target.value }))
                }
                placeholder="e.g., WAEC Revision Guides or School Handbooks"
              />
              <input
                type="text"
                maxLength={300}
                value={newCollectionForm.description}
                onChange={(e) =>
                  setNewCollectionForm((p) => ({ ...p, description: e.target.value }))
                }
                placeholder="Short description for students and staff"
              />
              <select
                value={newCollectionForm.collectionType}
                onChange={(e) =>
                  setNewCollectionForm((p) => ({ ...p, collectionType: e.target.value }))
                }
                aria-label="Collection structure"
              >
                <option value="general">General Collection</option>
                <option value="ebooks">E-books Structure (Level › Class › Subject)</option>
                <option value="past_questions">Past Questions Structure (Year › Term › Exam)</option>
              </select>
              <button
                type="submit"
                className="sf-learn-btn-primary"
                disabled={busyAction === "save_collection"}
              >
                {busyAction === "save_collection" ? "Saving…" : "Create Collection"}
              </button>
            </form>
          </div>
        </section>
      ) : null}

      {/* Main Drill-down Content */}
      <div className="sf-learn-stage">{renderDrilldownBody()}</div>

      {/* Upload Resource Modal */}
      {showUploadModal ? (
        <div className="sf-learn-modal-backdrop" role="dialog" aria-modal="true" aria-label="Upload learning resource">
          <div className="sf-learn-modal">
            <div className="sf-learn-modal-head">
              <h3>Upload Learning Resource</h3>
              <button
                type="button"
                className="sf-learn-btn-ghost"
                disabled={uploading}
                onClick={() => setShowUploadModal(false)}
                aria-label="Close upload dialog"
              >
                Close
              </button>
            </div>

            <form className="sf-learn-upload-form" onSubmit={handleUploadSubmit}>
              <div className="sf-learn-form-grid">
                <label>
                  <span>Collection *</span>
                  <select
                    required
                    value={uploadForm.collectionId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const nextCol = collections.find((c) => c.id === nextId);
                      setUploadForm((p) => ({
                        ...p,
                        collectionId: nextId,
                        documentRole:
                          nextCol?.collection_type === "past_questions"
                            ? "question_paper"
                            : "primary",
                      }));
                    }}
                  >
                    <option value="">Choose collection</option>
                    {collections
                      .filter((c) => !c.is_coming_soon && c.is_active !== false)
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.title}</option>
                      ))}
                  </select>
                </label>

                <label>
                  <span>Document Role *</span>
                  <select
                    value={uploadForm.documentRole}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, documentRole: e.target.value }))
                    }
                  >
                    {DOCUMENT_ROLES.map((r) => (
                      <option key={r.key} value={r.key}>{r.label}</option>
                    ))}
                  </select>
                  {uploadForm.documentRole === "presentation" ? (
                    <small>Export PowerPoint or Google Slides as PDF before uploading. Native PPT/PPTX files are not enabled yet.</small>
                  ) : null}
                </label>
              </div>

              <label>
                <span>Resource Title *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={180}
                  value={uploadForm.title}
                  onChange={(e) => setUploadForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g., New General Mathematics JS 1 or WAEC Biology 2024 Paper 2"
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  rows={2}
                  maxLength={800}
                  value={uploadForm.description}
                  onChange={(e) => setUploadForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Optional summary, chapters covered, or exam notes"
                />
              </label>

              <div className="sf-learn-form-grid">
                <label>
                  <span>Education Level *</span>
                  <select
                    value={uploadForm.educationLevel}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, educationLevel: e.target.value }))
                    }
                  >
                    {EDUCATION_LEVELS.map((lvl) => (
                      <option key={lvl.key} value={lvl.key}>{lvl.label}</option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Subject *</span>
                  {subjects.length > 0 ? (
                    <select
                      value={uploadForm.subjectId}
                      onChange={(e) => {
                        const sid = e.target.value;
                        const sObj = subjects.find((s) => s.id === sid);
                        setUploadForm((p) => ({
                          ...p,
                          subjectId: sid,
                          subjectName: sObj?.name || p.subjectName,
                        }));
                      }}
                    >
                      <option value="">Select school subject…</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={uploadForm.subjectName}
                      onChange={(e) =>
                        setUploadForm((p) => ({ ...p, subjectName: e.target.value }))
                      }
                      placeholder="e.g., Mathematics, English, Biology"
                    />
                  )}
                </label>
              </div>

              {subjects.length > 0 && !uploadForm.subjectId ? (
                <label>
                  <span>Or type subject name</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={uploadForm.subjectName}
                    onChange={(e) => setUploadForm((p) => ({ ...p, subjectName: e.target.value }))}
                    placeholder="e.g., Civic Education"
                  />
                </label>
              ) : null}

              {uploadIsPastQuestion ? (
                <div className="sf-learn-form-grid sf-learn-form-grid--3">
                  <label>
                    <span>Academic Year</span>
                    <input
                      type="text"
                      maxLength={32}
                      value={uploadForm.academicYear}
                      onChange={(e) =>
                        setUploadForm((p) => ({ ...p, academicYear: e.target.value }))
                      }
                      placeholder="e.g., 2024/2025"
                    />
                  </label>
                  <label>
                    <span>Term</span>
                    <select
                      value={uploadForm.termLabel}
                      onChange={(e) =>
                        setUploadForm((p) => ({ ...p, termLabel: e.target.value }))
                      }
                    >
                      <option value="">Optional</option>
                      {TERM_LABELS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Exam Type</span>
                    <select
                      value={uploadForm.examType}
                      onChange={(e) =>
                        setUploadForm((p) => ({ ...p, examType: e.target.value }))
                      }
                    >
                      <option value="">Optional</option>
                      {EXAM_TYPES.map((ex) => (
                        <option key={ex} value={ex}>{ex}</option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}

              {uploadIsPastQuestion && resources.length > 0 ? (
                <label>
                  <span>Link to existing Question Paper / Marking Scheme (optional)</span>
                  <select
                    value={uploadForm.linkedResourceId}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, linkedResourceId: e.target.value }))
                    }
                  >
                    <option value="">None</option>
                    {resources
                      .filter((r) => r.collection_id === uploadForm.collectionId)
                      .slice(0, 60)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title} ({getDocumentRoleLabel(r.document_role)})
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}

              <div className="sf-learn-form-grid">
                <label>
                  <span>Audience *</span>
                  <select
                    value={uploadForm.audienceScope}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, audienceScope: e.target.value }))
                    }
                  >
                    {AUDIENCE_SCOPES.filter((opt) =>
                      isLeadership
                        ? true
                        : opt.key === "specific_classes" || opt.key === "teachers_only"
                    ).map((opt) => (
                      <option key={opt.key} value={opt.key}>{opt.label}</option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Source / License *</span>
                  <select
                    value={uploadForm.licenseType}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, licenseType: e.target.value }))
                    }
                  >
                    {LICENSE_TYPES.map((lic) => (
                      <option key={lic.key} value={lic.key}>{lic.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {uploadForm.audienceScope === "specific_classes" ? (
                <div className="sf-learn-class-picker">
                  <span>
                    Assign Classes *{" "}
                    {isTeacher ? "(limited to classes you teach)" : ""}
                  </span>
                  {uploadableClasses.length ? (
                    <div className="sf-learn-checkbox-grid">
                      {uploadableClasses.map((cls) => {
                        const checked = uploadForm.classIds.includes(cls.id);
                        return (
                          <label key={cls.id} className="sf-learn-check-item">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setUploadForm((p) => ({
                                  ...p,
                                  classIds: e.target.checked
                                    ? [...p.classIds, cls.id]
                                    : p.classIds.filter((id) => id !== cls.id),
                                }));
                              }}
                            />
                            <span>{cls.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="muted">
                      No assigned classes found for your account. Contact your school administrator.
                    </p>
                  )}
                </div>
              ) : null}

              <div className="sf-learn-form-grid">
                <label>
                  <span>Author / Publisher / Source</span>
                  <input
                    type="text"
                    maxLength={160}
                    value={uploadForm.authorOrSource}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, authorOrSource: e.target.value }))
                    }
                    placeholder="e.g., Mathematics Department or WAEC"
                  />
                </label>
                <label>
                  <span>Tags (comma-separated)</span>
                  <input
                    type="text"
                    maxLength={200}
                    value={uploadForm.tags}
                    onChange={(e) => setUploadForm((p) => ({ ...p, tags: e.target.value }))}
                    placeholder="e.g., algebra, term 1, revision"
                  />
                </label>
              </div>

              <div className="sf-learn-upload-toggles">
                {uploadForm.audienceScope === "all_students" ||
                uploadForm.audienceScope === "specific_classes" ? (
                  <label className="sf-learn-check-item">
                    <input
                      type="checkbox"
                      checked={uploadForm.visibleToParents}
                      onChange={(e) =>
                        setUploadForm((p) => ({ ...p, visibleToParents: e.target.checked }))
                      }
                    />
                    <span>Visible in Parent Portal (if school enables parent access)</span>
                  </label>
                ) : null}
                <label className="sf-learn-check-item">
                  <input
                    type="checkbox"
                    checked={uploadForm.allowDownload}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, allowDownload: e.target.checked }))
                    }
                  />
                  <span>Allow file download (subject to school download setting)</span>
                </label>
              </div>

              <label className="sf-learn-file-drop">
                <span>
                  {uploadIsVideo ? "MP4 Video File" : "PDF File"} * (max{" "}
                  {formatFileSize(
                    uploadIsVideo
                      ? Math.min(data?.entitlement?.max_file_size_bytes || LEARN_MAX_VIDEO_FILE_SIZE_BYTES, LEARN_MAX_VIDEO_FILE_SIZE_BYTES)
                      : data?.entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES
                  )}
                  )
                </span>
                <input
                  type="file"
                  accept={uploadIsVideo ? "video/mp4,.mp4" : "application/pdf,.pdf"}
                  disabled={uploading}
                  onChange={handleFileChange}
                />
                {uploadFile ? (
                  <small className="sf-num">
                    Selected: {uploadFile.name} ({formatFileSize(uploadFile.size)})
                  </small>
                ) : (
                  <small>{uploadIsVideo ? "Only .mp4 videos are accepted." : "Only .pdf files are accepted."}</small>
                )}
              </label>

              {isTeacher && !data?.entitlement?.trusted_teacher_publishing ? (
                <p className="sf-learn-inline-notice">
                  Your upload will be submitted for administrator or head teacher approval before
                  students can view it.
                </p>
              ) : null}

              {uploading ? (
                <div className="sf-learn-progress-wrap" aria-live="polite">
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
                  {uploading ? "Uploading…" : "Upload Resource"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Full-screen In-App PDF Reader */}
      {readerState?.isVideo ? (
        <div className="sf-learn-modal-backdrop" role="dialog" aria-modal="true" aria-label="Watch practical lesson">
          <div className="sf-learn-modal" style={{ width: "min(960px, 96vw)" }}>
            <div className="sf-learn-modal-head">
              <div>
                <h3>{readerState.resource?.title}</h3>
                <p className="muted">{readerState.resource?.subject_name || "Practical lesson"} · {readerState.filename}</p>
              </div>
              <button type="button" className="sf-learn-btn-ghost" onClick={() => setReaderState(null)}>Close</button>
            </div>
            <video
              controls
              playsInline
              preload="metadata"
              src={readerState.signedUrl}
              style={{ display: "block", width: "100%", maxHeight: "72vh", background: "#000", borderRadius: 12 }}
            >
              Your browser does not support MP4 video playback.
            </video>
            {readerState.canDownload ? (
              <div className="sf-learn-modal-actions">
                <button type="button" className="sf-learn-btn-secondary" onClick={() => downloadResourcePdf(readerState.resource)}>Download video</button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {readerState && !readerState.isVideo ? (
        <LearnPdfReader
          title={readerState.resource?.title}
          subtitle={[
            readerState.resource?.subject_name,
            readerState.resource?.academic_year,
            readerState.resource?.class_names?.join(", "),
          ]
            .filter(Boolean)
            .join(" · ")}
          signedUrl={readerState.signedUrl}
          initialPage={readerState.initialPage || 1}
          bookmarkedPages={(readerState.bookmarks || []).map((item) => Number(item.page_number))}
          onProgressChange={saveReaderProgress}
          onToggleBookmark={toggleReaderBookmark}
          canDownload={readerState.canDownload}
          onDownload={() => downloadResourcePdf(readerState.resource)}
          onRefreshUrl={() => openResourceInReader(readerState.resource)}
          onClose={() => setReaderState(null)}
        />
      ) : null}
    </div>
  );
}

const activeRoots = new WeakMap();

export function mountSchoolFlowLearn(containerEl, props) {
  if (!containerEl) return () => {};
  let root = activeRoots.get(containerEl);
  if (!root) {
    root = createRoot(containerEl);
    activeRoots.set(containerEl, root);
  }
  root.render(<SchoolFlowLearnApp {...props} />);
  return () => {
    const existing = activeRoots.get(containerEl);
    if (existing) {
      existing.unmount();
      activeRoots.delete(containerEl);
    }
  };
}
