import React, { useEffect, useRef, useState, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";

// Self-hosted worker copied into dist/assets/pdf.worker.min.mjs by build.mjs
pdfjsLib.GlobalWorkerOptions.workerSrc = "/assets/pdf.worker.min.mjs";

export function LearnPdfReader({
  title,
  subtitle,
  signedUrl,
  canDownload = false,
  onDownload,
  onClose,
  onRefreshUrl,
  initialPage = 1,
  onProgressChange,
  onToggleBookmark,
  bookmarkedPages = [],
}) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(1);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);

  // Load PDF document once per signedUrl
  useEffect(() => {
    let cancelled = false;
    let loadingTask = null;

    async function loadPdf() {
      setLoadingDoc(true);
      setError("");
      setNumPages(0);
      setPageNumber(1);
      setPageInput("1");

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
        const totalPages = pdf.numPages || 1;
        const startPage = Math.max(1, Math.min(totalPages, Number(initialPage) || 1));
        setNumPages(totalPages);
        setPageNumber(startPage);
        setPageInput(String(startPage));
        setLoadingDoc(false);
      } catch (err) {
        if (cancelled) return;
        setError(
          err?.message && !String(err.message).includes("http")
            ? `Unable to open this PDF (${err.message}).`
            : "Unable to load this PDF. Your reading session may have expired — tap Retry to reload."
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
  }, [signedUrl, initialPage]);

  useEffect(() => {
    if (!loadingDoc && numPages > 0 && typeof onProgressChange === "function") {
      onProgressChange({ pageNumber, totalPages: numPages });
    }
  }, [pageNumber, numPages, loadingDoc, onProgressChange]);

  const currentPageBookmarked = Array.isArray(bookmarkedPages) && bookmarkedPages.includes(pageNumber);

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
      const availableWidth = Math.max(280, Math.min(stage.clientWidth - 24, 960));
      const fitScale = availableWidth / baseViewport.width;
      const effectiveScale = Math.max(0.5, Math.min(3.0, fitScale * zoom));
      const viewport = page.getViewport({ scale: effectiveScale });

      // Cap DPR at 2 to keep canvas memory safe on budget Android phones
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
  }, [pageNumber, zoom, loadingDoc]);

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

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose?.();
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        setPageNumber((p) => {
          const next = Math.min(numPages || 1, p + 1);
          setPageInput(String(next));
          return next;
        });
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        setPageNumber((p) => {
          const prev = Math.max(1, p - 1);
          setPageInput(String(prev));
          return prev;
        });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [numPages, onClose]);

  const goToPage = (target) => {
    const clamped = Math.max(1, Math.min(numPages || 1, Number(target) || 1));
    setPageNumber(clamped);
    setPageInput(String(clamped));
  };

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
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          <span>Back</span>
        </button>

        <div className="sf-learn-reader-title-wrap">
          <strong className="sf-learn-reader-title">{title || "Document"}</strong>
          {subtitle ? <span className="sf-learn-reader-subtitle">{subtitle}</span> : null}
        </div>

        {canDownload ? (
          <button
            type="button"
            className="sf-learn-reader-btn"
            onClick={handleDownloadClick}
            disabled={downloading}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>{downloading ? "Preparing…" : "Download"}</span>
          </button>
        ) : (
          <span className="sf-learn-reader-viewonly">Read only</span>
        )}
      </header>

      <div ref={stageRef} className="sf-learn-reader-stage">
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
                  Retry
                </button>
              ) : null}
              <button type="button" className="sf-learn-btn-secondary" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <div className="sf-learn-reader-canvas-wrap">
            {renderingPage ? <div className="sf-learn-reader-rendering">Rendering page…</div> : null}
            <canvas ref={canvasRef} className="sf-learn-reader-canvas" />
          </div>
        )}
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
        </div>

        <div className="sf-learn-reader-nav-group">
          <button
            type="button"
            className="sf-learn-reader-btn"
            onClick={() => onToggleBookmark?.(pageNumber)}
            disabled={loadingDoc || !onToggleBookmark}
            aria-pressed={currentPageBookmarked}
          >
            {currentPageBookmarked ? "★ Saved" : "☆ Bookmark"}
          </button>
        </div>

        <div className="sf-learn-reader-zoom-group">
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
