import React, { useEffect, useRef, useState, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { computeReadingProgressPercent, detectLowDataEnvironment } from "./learn-utils.js";

// Self-hosted worker copied into dist/assets/pdf.worker.min.mjs by build.mjs
pdfjsLib.GlobalWorkerOptions.workerSrc = "/assets/pdf.worker.min.mjs";

const DATA_SAVER_STORAGE_KEY = "sf_learn_data_saver_v1";

function readInitialDataSaver() {
  try {
    const saved = window.localStorage.getItem(DATA_SAVER_STORAGE_KEY);
    if (saved === "1") return true;
    if (saved === "0") return false;
  } catch {
    // ignore storage errors
  }
  return detectLowDataEnvironment(typeof navigator !== "undefined" ? navigator : null);
}

export function LearnPdfReader({
  title,
  subtitle,
  signedUrl,
  expiresIn = 300,
  initialPage = 1,
  bookmarkedPages = [],
  isSaved = false,
  canDownload = false,
  syncStatus = "idle",
  onToggleBookmark,
  onToggleSave,
  onProgressChange,
  onDownload,
  onClose,
  onRefreshUrl,
}) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef(null);
  const initialPageRef = useRef(initialPage);
  const onProgressChangeRef = useRef(onProgressChange);

  useEffect(() => {
    initialPageRef.current = initialPage;
  }, [initialPage]);

  useEffect(() => {
    onProgressChangeRef.current = onProgressChange;
  }, [onProgressChange]);

  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(Math.max(1, Math.floor(Number(initialPage) || 1)));
  const [pageInput, setPageInput] = useState(String(Math.max(1, Math.floor(Number(initialPage) || 1))));
  const [zoom, setZoom] = useState(1);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [showBookmarksPanel, setShowBookmarksPanel] = useState(false);
  const [linkExpired, setLinkExpired] = useState(false);
  const [dataSaver, setDataSaver] = useState(readInitialDataSaver);
  const touchStartRef = useRef(null);

  const toggleDataSaver = useCallback(() => {
    setDataSaver((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(DATA_SAVER_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const normalizedBookmarks = Array.isArray(bookmarkedPages) ? bookmarkedPages : [];
  const isCurrentPageBookmarked = normalizedBookmarks.includes(pageNumber);
  const progressPercent = computeReadingProgressPercent(pageNumber, numPages);

  useEffect(() => {
    setLinkExpired(false);
    if (!signedUrl) return undefined;
    const ttlSeconds = Math.max(30, Math.min(3600, Number(expiresIn) || 300));
    const timer = setTimeout(() => {
      setLinkExpired(true);
    }, Math.max(15, ttlSeconds - 20) * 1000);
    return () => clearTimeout(timer);
  }, [signedUrl, expiresIn]);

  // Load PDF document once per signedUrl
  useEffect(() => {
    let cancelled = false;
    let loadingTask = null;

    async function loadPdf() {
      const targetStart = Math.max(1, Math.floor(Number(initialPageRef.current) || 1));
      setLoadingDoc(true);
      setError("");
      setNumPages(0);
      setPageNumber(targetStart);
      setPageInput(String(targetStart));
      setShowBookmarksPanel(false);

      if (pdfDocRef.current) {
        try {
          await pdfDocRef.current.destroy();
        } catch {
          // ignore cleanup errors
        }
        pdfDocRef.current = null;
      }

      if (!signedUrl) {
        setError("Document link is unavailable. Please close and reopen this resource.");
        setLoadingDoc(false);
        return;
      }

      try {
        loadingTask = pdfjsLib.getDocument({
          url: signedUrl,
          withCredentials: false,
          disableAutoFetch: true,
          disableStream: false,
        });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          await pdf.destroy().catch(() => {});
          return;
        }
        pdfDocRef.current = pdf;
        const total = pdf.numPages || 1;
        const clampedStart = Math.max(1, Math.min(total, targetStart));
        setNumPages(total);
        setPageNumber(clampedStart);
        setPageInput(String(clampedStart));
        setLoadingDoc(false);
      } catch (err) {
        if (cancelled) return;
        const msgText = String(err?.message || "");
        const hasSensitiveUrl = /https?:\/\/|token=|signature=/i.test(msgText);
        setError(
          msgText && !hasSensitiveUrl
            ? `Unable to open this PDF (${msgText}).`
            : "Unable to load this PDF. Your secure reading link may have expired — tap Refresh Link to reload."
        );
        setLoadingDoc(false);
      }
    }

    loadPdf();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
      if (loadingTask) {
        try {
          loadingTask.destroy();
        } catch {
          // ignore
        }
      }
      if (pdfDocRef.current) {
        pdfDocRef.current.destroy().catch(() => {});
        pdfDocRef.current = null;
      }
    };
  }, [signedUrl]);

  // Notify parent whenever active page or total pages updates after load
  useEffect(() => {
    if (!loadingDoc && numPages > 0 && pageNumber >= 1) {
      onProgressChangeRef.current?.(pageNumber, numPages);
    }
  }, [loadingDoc, numPages, pageNumber]);

  // Render a single page at a time for low-RAM mobile devices
  const renderCurrentPage = useCallback(async () => {
    const pdf = pdfDocRef.current;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!pdf || !canvas || !stage || loadingDoc) return;

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore
      }
      renderTaskRef.current = null;
    }

    setRenderingPage(true);
    try {
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(280, Math.min(stage.clientWidth - 28, 920));
      const fitScale = availableWidth / baseViewport.width;
      const effectiveScale = Math.max(0.5, Math.min(3.0, fitScale * zoom));
      const viewport = page.getViewport({ scale: effectiveScale });

      // Cap DPR lower in Data Saver mode (1.25x vs 2x) to slash canvas RAM on budget Android phones
      const maxDpr = dataSaver ? 1.25 : 2;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const context = canvas.getContext("2d", { alpha: false });
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, viewport.width, viewport.height);

      const renderTask = page.render({
        canvasContext: context,
        viewport,
      });
      renderTaskRef.current = renderTask;
      await renderTask.promise;
      if (renderTaskRef.current === renderTask) {
        renderTaskRef.current = null;
      }
      setRenderingPage(false);
      stage.scrollTop = 0;
    } catch (err) {
      if (err?.name === "RenderingCancelledException") return;
      setRenderingPage(false);
    }
  }, [pageNumber, zoom, loadingDoc, dataSaver]);

  useEffect(() => {
    renderCurrentPage();
  }, [renderCurrentPage]);

  // Re-render smoothly on orientation change / resize
  useEffect(() => {
    let timer = null;
    const handleResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        renderCurrentPage();
      }, 180);
    };
    window.addEventListener("resize", handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", handleResize);
    };
  }, [renderCurrentPage]);

  const goToPage = useCallback(
    (target) => {
      const clamped = Math.max(1, Math.min(numPages || 1, Number(target) || 1));
      setPageNumber(clamped);
      setPageInput(String(clamped));
    },
    [numPages]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e) => {
      const tag = String(e.target?.tagName || "").toLowerCase();
      const inInput = tag === "input" || tag === "textarea" || tag === "select";

      if (e.key === "Escape") {
        e.preventDefault();
        if (showBookmarksPanel) {
          setShowBookmarksPanel(false);
        } else {
          onClose?.();
        }
        return;
      }
      if (inInput) return;

      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        setPageNumber((p) => {
          const next = Math.min(numPages || 1, p + 1);
          setPageInput(String(next));
          return next;
        });
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        setPageNumber((p) => {
          const prev = Math.max(1, p - 1);
          setPageInput(String(prev));
          return prev;
        });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [numPages, onClose, showBookmarksPanel]);

  const handlePageSubmit = (e) => {
    e.preventDefault();
    goToPage(parseInt(pageInput, 10));
  };

  const handleDownloadClick = async () => {
    if (!canDownload || !onDownload || downloading) return;
    setDownloading(true);
    try {
      await onDownload();
    } finally {
      setDownloading(false);
    }
  };

  // One-handed horizontal touch swipe for fast page turning on mobile phones (disabled while zoomed in)
  const handleStageTouchStart = (e) => {
    if (zoom > 1.05 || loadingDoc || !numPages || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleStageTouchEnd = (e) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || zoom > 1.05 || loadingDoc || !numPages || !e.changedTouches.length) return;
    const elapsed = Date.now() - start.time;
    if (elapsed > 650) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && pageNumber < numPages) {
        goToPage(pageNumber + 1);
      } else if (dx > 0 && pageNumber > 1) {
        goToPage(pageNumber - 1);
      }
    }
  };

  return (
    <div
      className="sf-learn-reader-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Reading ${title || "PDF document"}`}
    >
      <header className="sf-learn-reader-topbar">
        <button
          type="button"
          className="sf-learn-reader-btn sf-learn-reader-btn--icon"
          onClick={onClose}
          aria-label="Close reader"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          <span className="sf-learn-reader-btn-label">Back</span>
        </button>

        <div className="sf-learn-reader-title-wrap">
          <strong className="sf-learn-reader-title">{title || "Document"}</strong>
          {subtitle ? <span className="sf-learn-reader-subtitle">{subtitle}</span> : null}
        </div>

        <div className="sf-learn-reader-top-actions">
          {onToggleBookmark ? (
            <button
              type="button"
              className={`sf-learn-reader-btn ${isCurrentPageBookmarked ? "is-active" : ""}`}
              onClick={() => onToggleBookmark(pageNumber)}
              disabled={loadingDoc || !numPages}
              aria-pressed={isCurrentPageBookmarked}
              aria-label={isCurrentPageBookmarked ? `Remove bookmark on page ${pageNumber}` : `Bookmark page ${pageNumber}`}
              title={isCurrentPageBookmarked ? "Remove page bookmark" : "Bookmark this page"}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill={isCurrentPageBookmarked ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
              </svg>
              <span className="sf-learn-reader-btn-label">
                {isCurrentPageBookmarked ? "Bookmarked" : "Bookmark"}
              </span>
            </button>
          ) : null}

          {onToggleBookmark ? (
            <button
              type="button"
              className={`sf-learn-reader-btn ${showBookmarksPanel ? "is-active" : ""}`}
              onClick={() => setShowBookmarksPanel((v) => !v)}
              disabled={loadingDoc}
              aria-expanded={showBookmarksPanel}
              aria-label={`View bookmarked pages (${normalizedBookmarks.length})`}
              title="Bookmarked pages"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3" y1="6" x2="3.01" y2="6" />
                <line x1="3" y1="12" x2="3.01" y2="12" />
                <line x1="3" y1="18" x2="3.01" y2="18" />
              </svg>
              <span className="sf-num">{normalizedBookmarks.length}</span>
            </button>
          ) : null}

          {onToggleSave ? (
            <button
              type="button"
              className={`sf-learn-reader-btn ${isSaved ? "is-active" : ""}`}
              onClick={onToggleSave}
              aria-pressed={isSaved}
              aria-label={isSaved ? "Remove from Personal Library" : "Save to Personal Library"}
              title={isSaved ? "Saved in Personal Library" : "Save to Personal Library"}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill={isSaved ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span className="sf-learn-reader-btn-label">{isSaved ? "Saved" : "Save"}</span>
            </button>
          ) : null}

          {canDownload ? (
            <button
              type="button"
              className="sf-learn-reader-btn"
              onClick={handleDownloadClick}
              disabled={downloading}
              aria-label="Download PDF"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span className="sf-learn-reader-btn-label">
                {downloading ? "Preparing…" : "Download"}
              </span>
            </button>
          ) : (
            <span className="sf-learn-reader-viewonly">Read only</span>
          )}
        </div>
      </header>

      <div
        className="sf-learn-reader-progress-bar"
        role="progressbar"
        aria-label="Reading progress"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="sf-learn-reader-progress-fill"
          style={{ width: `${loadingDoc ? 0 : progressPercent}%` }}
        />
      </div>

      {linkExpired && !loadingDoc && !error && onRefreshUrl ? (
        <div className="sf-learn-inline-notice sf-learn-inline-notice--warn" role="status" aria-live="polite">
          <span>Your short-lived reading link expired. Refresh the link before turning to uncached pages.</span>
          <button
            type="button"
            className="sf-learn-btn-secondary sf-learn-btn-compact"
            onClick={onRefreshUrl}
          >
            Refresh Secure Link
          </button>
        </div>
      ) : null}

      <div className="sf-learn-reader-body">
        <div
          ref={stageRef}
          className={`sf-learn-reader-stage ${zoom <= 1.05 ? "is-swipeable" : ""}`}
          onTouchStart={handleStageTouchStart}
          onTouchEnd={handleStageTouchEnd}
        >
          {loadingDoc ? (
            <div className="sf-learn-reader-state">
              <div className="sf-learn-spinner" aria-hidden="true" />
              <p>Opening document…</p>
            </div>
          ) : error ? (
            <div className="sf-learn-reader-state">
              <p className="sf-learn-reader-error">{error}</p>
              <div className="sf-learn-reader-error-actions">
                {onRefreshUrl ? (
                  <button type="button" className="sf-learn-btn-primary" onClick={onRefreshUrl}>
                    Refresh Secure Link
                  </button>
                ) : null}
                <button type="button" className="sf-learn-btn-secondary" onClick={onClose}>
                  Close
                </button>
              </div>
            </div>
          ) : (
            <div className="sf-learn-reader-canvas-wrap">
              {renderingPage ? (
                <div className="sf-learn-reader-rendering">Rendering page…</div>
              ) : null}
              <canvas ref={canvasRef} className="sf-learn-reader-canvas" />
            </div>
          )}
        </div>

        {showBookmarksPanel ? (
          <aside className="sf-learn-reader-bookmarks-drawer" aria-label="Bookmarked pages">
            <div className="sf-learn-reader-bookmarks-head">
              <strong>Bookmarked Pages</strong>
              <button
                type="button"
                className="sf-learn-reader-drawer-close"
                onClick={() => setShowBookmarksPanel(false)}
                aria-label="Close bookmarks panel"
              >
                ×
              </button>
            </div>

            {normalizedBookmarks.length ? (
              <ul className="sf-learn-reader-bookmarks-list">
                {normalizedBookmarks.map((p) => (
                  <li key={p} className="sf-learn-reader-bookmark-item">
                    <button
                      type="button"
                      className={`sf-learn-reader-bookmark-jump ${p === pageNumber ? "is-current" : ""}`}
                      onClick={() => {
                        goToPage(p);
                        setShowBookmarksPanel(false);
                      }}
                    >
                      <span className="sf-num">Page {p}</span>
                      {p === pageNumber ? <small>Current</small> : null}
                    </button>
                    {onToggleBookmark ? (
                      <button
                        type="button"
                        className="sf-learn-reader-bookmark-remove"
                        onClick={() => onToggleBookmark(p)}
                        aria-label={`Remove bookmark on page ${p}`}
                      >
                        Remove
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sf-learn-reader-bookmarks-empty">
                No pages bookmarked yet. Tap <strong>Bookmark</strong> on any page to mark it for
                quick revision.
              </p>
            )}
            <p className="sf-learn-reader-bookmarks-note">
              {syncStatus === "syncing"
                ? "Syncing bookmarks and reading progress to your account…"
                : syncStatus === "synced"
                  ? "Bookmarks and reading progress sync automatically across your devices."
                  : syncStatus === "offline"
                    ? "Saved on this device — will sync automatically when back online."
                    : "Bookmarks and reading progress are saved to your account and device."}
            </p>
          </aside>
        ) : null}
      </div>

      <footer className="sf-learn-reader-toolbar">
        <div className="sf-learn-reader-nav-group">
          <button
            type="button"
            className="sf-learn-reader-btn"
            onClick={() => goToPage(pageNumber - 1)}
            disabled={loadingDoc || pageNumber <= 1}
            aria-label="Previous page"
          >
            Prev
          </button>

          <form className="sf-learn-reader-page-form" onSubmit={handlePageSubmit}>
            <input
              type="number"
              min="1"
              max={numPages || 1}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => goToPage(parseInt(pageInput, 10))}
              aria-label="Page number"
              className="sf-learn-reader-page-input sf-num"
              disabled={loadingDoc || !numPages}
            />
            <span className="sf-learn-reader-page-total sf-num">/ {numPages || "—"}</span>
          </form>

          <button
            type="button"
            className="sf-learn-reader-btn"
            onClick={() => goToPage(pageNumber + 1)}
            disabled={loadingDoc || pageNumber >= numPages}
            aria-label="Next page"
          >
            Next
          </button>

          {numPages > 0 ? (
            <span className="sf-learn-reader-progress-text sf-num">
              {progressPercent}% read
            </span>
          ) : null}
        </div>

        <div className="sf-learn-reader-zoom-group">
          <button
            type="button"
            className={`sf-learn-reader-btn sf-learn-reader-datasaver ${dataSaver ? "is-active" : ""}`}
            onClick={toggleDataSaver}
            disabled={loadingDoc}
            aria-pressed={dataSaver}
            aria-label={dataSaver ? "Disable Data Saver low-memory mode" : "Enable Data Saver low-memory mode"}
            title={
              dataSaver
                ? "Data Saver ON — uses less phone memory and mobile data"
                : "Turn on Data Saver for faster rendering on budget Android phones"
            }
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
            <span className="sf-learn-reader-btn-label">{dataSaver ? "Lite ON" : "Lite"}</span>
          </button>
          <button
            type="button"
            className="sf-learn-reader-btn"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
            disabled={loadingDoc}
            aria-label="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            className="sf-learn-reader-btn sf-num"
            onClick={() => setZoom(1)}
            disabled={loadingDoc}
            aria-label="Reset zoom to fit screen"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="sf-learn-reader-btn"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
            disabled={loadingDoc}
            aria-label="Zoom in"
          >
            +
          </button>
        </div>
      </footer>
    </div>
  );
}
