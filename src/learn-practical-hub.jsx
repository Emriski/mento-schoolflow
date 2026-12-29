import React, { useMemo, useState } from "react";
import { formatFileSize } from "./learn-utils.js";

export function LearnPracticalHub({
  practicalResources = [],
  subjects = [],
  classes = [],
  canUpload = false,
  openingReaderId = "",
  onBackHome,
  onOpenResource,
  onSelectResourceDetail,
  onUploadToPractical,
}) {
  const [subjectFilter, setSubjectFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");

  const filteredGuides = useMemo(() => {
    return practicalResources.filter((r) => {
      if (
        subjectFilter &&
        String(r.subject_name || "").trim().toLowerCase() !== subjectFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (classFilter) {
        const ids = Array.isArray(r.class_ids) ? r.class_ids : [];
        if (r.audience_scope === "specific_classes" && !ids.includes(classFilter)) return false;
      }
      return true;
    });
  }, [practicalResources, subjectFilter, classFilter]);

  return (
    <section className="sf-learn-hub" aria-label="Practical Lessons">
      <div className="sf-learn-hub-header sf-learn-hub-header--practical">
        <div>
          <button type="button" className="sf-learn-back-link" onClick={onBackHome}>
            ← Back to Learn Home
          </button>
          <span className="sf-learn-kicker sf-learn-kicker--practical">Practical Lessons</span>
          <h2 className="sf-learn-hub-title">Instructional Videos &amp; Lab Guides</h2>
          <p className="sf-learn-hub-desc">
            A dedicated space for science practicals, laboratory demonstrations, technical
            walkthroughs, and teacher-recorded video lessons organized by subject and class.
          </p>
        </div>

        <div className="sf-learn-hub-actions">
          {canUpload && onUploadToPractical ? (
            <button
              type="button"
              className="sf-learn-btn-secondary"
              onClick={onUploadToPractical}
            >
              Upload Lab Guide (PDF)
            </button>
          ) : null}
        </div>
      </div>

      {/* Subject & Class Filter Bar */}
      <div className="sf-learn-discovery-filters">
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          aria-label="Filter practical lessons by subject"
        >
          <option value="">All Subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          aria-label="Filter practical lessons by class"
        >
          <option value="">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        {(subjectFilter || classFilter) ? (
          <button
            type="button"
            className="sf-learn-btn-ghost sf-learn-btn-compact"
            onClick={() => {
              setSubjectFilter("");
              setClassFilter("");
            }}
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {/* Video Lessons Area — Transparent Empty State (No Fake Streaming) */}
      <div className="sf-learn-video-empty-card">
        <div className="sf-learn-video-empty-icon" aria-hidden="true">
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <polygon points="10 9 15 12 10 15 10 9" />
          </svg>
        </div>

        <div className="sf-learn-video-empty-copy">
          <h3>Video Streaming Backend Not Yet Connected</h3>
          <p>
            No instructional videos are available yet because video upload, transcoding, and
            adaptive streaming storage have not been connected to this workspace.
          </p>
        </div>

        <dl className="sf-learn-video-spec-grid">
          <div>
            <dt>Lesson Card Layout</dt>
            <dd>16:9 lesson thumbnail, duration badge, subject &amp; class assignment, and verified teacher attribution</dd>
          </div>
          <div>
            <dt>Playback &amp; Resume Watching</dt>
            <dd>Signed streaming playback with automatic resume-where-you-left-off lesson progress tracking</dd>
          </div>
          <div>
            <dt>Available Today</dt>
            <dd>Schools can already upload printable PDF lab manuals and practical worksheets below</dd>
          </div>
        </dl>
      </div>

      {/* Real School-Uploaded Practical Lab Guides (PDF) */}
      <div className="sf-learn-subpanel">
        <div className="sf-learn-subpanel-head">
          <div>
            <h3>Practical Worksheets &amp; Lab Manuals (PDF)</h3>
            <p className="sf-learn-subtle-meta">
              Approved practical guides uploaded by your school&apos;s teachers and administrators.
            </p>
          </div>
          <span className="sf-learn-subtle-meta sf-num">
            {filteredGuides.length} {filteredGuides.length === 1 ? "guide" : "guides"}
          </span>
        </div>

        {filteredGuides.length > 0 ? (
          <div className="sf-learn-resource-grid">
            {filteredGuides.map((res) => (
              <article key={res.id} className="sf-learn-resource-card">
                <div className="sf-learn-resource-card-body">
                  <div className="sf-learn-resource-card-top">
                    <span className="sf-learn-card-category sf-learn-card-category--practical">
                      Practical Guide
                    </span>
                    {res.approval_status && res.approval_status !== "approved" ? (
                      <span className={`sf-learn-status sf-learn-status--${res.approval_status}`}>
                        {res.approval_status.replace("_", " ")}
                      </span>
                    ) : null}
                  </div>
                  <h4 className="sf-learn-resource-card-title">{res.title}</h4>
                  {res.description ? (
                    <p className="sf-learn-resource-desc">{res.description}</p>
                  ) : null}
                  <p className="sf-learn-resource-meta">
                    {[
                      res.subject_name || "General Science",
                      res.audience_scope === "all_students"
                        ? "All Students"
                        : res.class_names?.join(", ") || "",
                      "PDF",
                      formatFileSize(res.file_size_bytes),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="sf-learn-resource-card-actions">
                  <button
                    type="button"
                    className="sf-learn-btn-ghost sf-learn-btn-compact"
                    onClick={() => onSelectResourceDetail?.(res.id)}
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    className="sf-learn-btn-primary sf-learn-btn-compact"
                    disabled={openingReaderId === res.id}
                    onClick={() => onOpenResource?.(res)}
                  >
                    {openingReaderId === res.id ? "Opening…" : "Read PDF"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="sf-learn-inline-empty">
            <p>
              {practicalResources.length > 0
                ? "No practical guides match your selected subject or class filter."
                : "No PDF lab manuals or practical worksheets have been uploaded yet."}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
