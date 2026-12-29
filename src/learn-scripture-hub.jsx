import React, { useEffect, useMemo, useState } from "react";
import { BIBLE_BOOKS_INDEX, QURAN_SURAHS_INDEX } from "./learn-scripture-index.js";
import { formatFileSize } from "./learn-utils.js";

const TEXT_SIZES = [
  { key: "sm", label: "Small", px: "15px" },
  { key: "md", label: "Medium", px: "17px" },
  { key: "lg", label: "Large", px: "20px" },
  { key: "xl", label: "XL", px: "23px" },
];

function buildScriptureBookmarkKey(schoolId, userId) {
  const safeSchool = String(schoolId || "default").replace(/[^a-zA-Z0-9_-]/g, "");
  const safeUser = String(userId || "anon").replace(/[^a-zA-Z0-9_-]/g, "");
  return `schoolflow_learn_scripture_refs_v1:${safeSchool || "default"}:${safeUser || "anon"}`;
}

export function LearnScriptureHub({
  schoolId = "",
  userId = "",
  scriptureResources = [],
  canUpload = false,
  openingReaderId = "",
  onBackHome,
  onOpenResource,
  onSelectResourceDetail,
  onUploadToScripture,
}) {
  // activeTrack: "overview" | "bible" | "quran"
  const [activeTrack, setActiveTrack] = useState("overview");
  const [textSize, setTextSize] = useState("md");
  const [fontFamily, setFontFamily] = useState("serif"); // serif | sans

  // Bible navigation state (structural index only — no hardcoded scripture text)
  const [bibleTestament, setBibleTestament] = useState("all");
  const [bibleSearch, setBibleSearch] = useState("");
  const [selectedBibleBookId, setSelectedBibleBookId] = useState("gen");
  const [selectedBibleChapter, setSelectedBibleChapter] = useState(1);
  const [bibleVerseJump, setBibleVerseJump] = useState("");

  // Quran navigation state (structural index only — no hardcoded scripture text)
  const [quranRevelation, setQuranRevelation] = useState("all");
  const [quranSearch, setQuranSearch] = useState("");
  const [selectedSurahNumber, setSelectedSurahNumber] = useState(1);
  const [quranAyahJump, setQuranAyahJump] = useState("");

  // Device-local structural reference bookmarks
  const storageKey = useMemo(() => buildScriptureBookmarkKey(schoolId, userId), [schoolId, userId]);
  const [savedRefs, setSavedRefs] = useState([]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setSavedRefs(Array.isArray(parsed) ? parsed.slice(0, 40) : []);
    } catch {
      setSavedRefs([]);
    }
  }, [storageKey]);

  const persistRefs = (next) => {
    setSavedRefs(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const filteredBibleBooks = useMemo(() => {
    const q = bibleSearch.trim().toLowerCase();
    return BIBLE_BOOKS_INDEX.filter((book) => {
      if (bibleTestament !== "all" && book.testament !== bibleTestament) return false;
      if (q && !book.name.toLowerCase().includes(q) && !book.testament.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [bibleTestament, bibleSearch]);

  const selectedBibleBook = useMemo(
    () => BIBLE_BOOKS_INDEX.find((b) => b.id === selectedBibleBookId) || BIBLE_BOOKS_INDEX[0],
    [selectedBibleBookId]
  );

  const filteredSurahs = useMemo(() => {
    const q = quranSearch.trim().toLowerCase();
    return QURAN_SURAHS_INDEX.filter((s) => {
      if (quranRevelation !== "all" && s.revelation !== quranRevelation) return false;
      if (q) {
        const hay = `${s.number} ${s.name} ${s.englishTitle} ${s.revelation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [quranRevelation, quranSearch]);

  const selectedSurah = useMemo(
    () => QURAN_SURAHS_INDEX.find((s) => s.number === selectedSurahNumber) || QURAN_SURAHS_INDEX[0],
    [selectedSurahNumber]
  );

  const activeReferenceKey =
    activeTrack === "bible"
      ? `bible:${selectedBibleBook.id}:${selectedBibleChapter}${bibleVerseJump ? `:${bibleVerseJump}` : ""}`
      : activeTrack === "quran"
        ? `quran:${selectedSurah.number}${quranAyahJump ? `:${quranAyahJump}` : ""}`
        : "";

  const activeReferenceLabel =
    activeTrack === "bible"
      ? `${selectedBibleBook.name} ${selectedBibleChapter}${bibleVerseJump ? `:${bibleVerseJump}` : ""}`
      : activeTrack === "quran"
        ? `Surah ${selectedSurah.number} · ${selectedSurah.name}${quranAyahJump ? ` · Ayah ${quranAyahJump}` : ""}`
        : "";

  const isCurrentRefBookmarked = savedRefs.some((r) => r.key === activeReferenceKey);

  const toggleCurrentRefBookmark = () => {
    if (!activeReferenceKey || !activeReferenceLabel) return;
    if (isCurrentRefBookmarked) {
      persistRefs(savedRefs.filter((r) => r.key !== activeReferenceKey));
    } else {
      const next = [
        {
          key: activeReferenceKey,
          track: activeTrack,
          label: activeReferenceLabel,
          bookId: activeTrack === "bible" ? selectedBibleBook.id : null,
          chapter: activeTrack === "bible" ? selectedBibleChapter : null,
          surahNumber: activeTrack === "quran" ? selectedSurah.number : null,
          verseOrAyah: activeTrack === "bible" ? bibleVerseJump : quranAyahJump,
        },
        ...savedRefs,
      ].slice(0, 40);
      persistRefs(next);
    }
  };

  const jumpToSavedRef = (ref) => {
    if (ref.track === "bible" && ref.bookId) {
      setActiveTrack("bible");
      setSelectedBibleBookId(ref.bookId);
      setSelectedBibleChapter(Number(ref.chapter) || 1);
      setBibleVerseJump(ref.verseOrAyah || "");
    } else if (ref.track === "quran" && ref.surahNumber) {
      setActiveTrack("quran");
      setSelectedSurahNumber(Number(ref.surahNumber) || 1);
      setQuranAyahJump(ref.verseOrAyah || "");
    }
  };

  const activeFontPx = TEXT_SIZES.find((s) => s.key === textSize)?.px || "17px";

  return (
    <section className="sf-learn-hub" aria-label="Scripture Library">
      <div className="sf-learn-hub-header sf-learn-hub-header--scripture">
        <div>
          <button
            type="button"
            className="sf-learn-back-link"
            onClick={() => {
              if (activeTrack !== "overview") {
                setActiveTrack("overview");
              } else {
                onBackHome?.();
              }
            }}
          >
            ← {activeTrack === "overview" ? "Back to Learn Home" : "All Scripture Sections"}
          </button>
          <span className="sf-learn-kicker sf-learn-kicker--scripture">Scripture Library</span>
          <h2 className="sf-learn-hub-title">
            {activeTrack === "bible"
              ? "Bible Study Reader"
              : activeTrack === "quran"
                ? "Quran Study Reader"
                : "Bible & Quran Study Library"}
          </h2>
          <p className="sf-learn-hub-desc">
            Distraction-free religious studies navigation with book, chapter, surah, and ayah
            structure, adjustable reading typography, and school-authorized reference texts.
          </p>
        </div>

        <div className="sf-learn-hub-actions">
          <div className="sf-learn-segmented" role="tablist" aria-label="Scripture tradition">
            <button
              type="button"
              role="tab"
              aria-selected={activeTrack === "overview"}
              className={`sf-learn-seg-btn ${activeTrack === "overview" ? "is-active" : ""}`}
              onClick={() => setActiveTrack("overview")}
            >
              Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTrack === "bible"}
              className={`sf-learn-seg-btn ${activeTrack === "bible" ? "is-active" : ""}`}
              onClick={() => setActiveTrack("bible")}
            >
              Bible
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTrack === "quran"}
              className={`sf-learn-seg-btn ${activeTrack === "quran" ? "is-active" : ""}`}
              onClick={() => setActiveTrack("quran")}
            >
              Quran
            </button>
          </div>
          {canUpload && onUploadToScripture ? (
            <button
              type="button"
              className="sf-learn-btn-secondary"
              onClick={onUploadToScripture}
            >
              Upload Licensed PDF
            </button>
          ) : null}
        </div>
      </div>

      {/* Overview: Two clear primary cards — Bible & Quran */}
      {activeTrack === "overview" ? (
        <div className="sf-learn-scripture-grid">
          <article className="sf-learn-scripture-card">
            <div className="sf-learn-scripture-card-head">
              <div className="sf-learn-scripture-icon sf-learn-scripture-icon--bible" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                  <path d="M12 7v6" />
                  <path d="M9.5 9.5h5" />
                </svg>
              </div>
              <div>
                <h3>Bible</h3>
                <p className="sf-learn-scripture-meta sf-num">
                  Old &amp; New Testament · 66 Books · Book, Chapter &amp; Verse Navigation
                </p>
              </div>
            </div>
            <p className="sf-learn-scripture-summary">
              Navigate Old and New Testament books by chapter and verse, save study bookmarks, and
              adjust reading typography for Christian Religious Studies (CRS).
            </p>
            <div className="sf-learn-scripture-card-foot">
              <span className="sf-learn-source-note">
                Reader interface ready · Licensed text source required for verses
              </span>
              <button
                type="button"
                className="sf-learn-btn-primary"
                onClick={() => setActiveTrack("bible")}
              >
                Open Bible Reader
              </button>
            </div>
          </article>

          <article className="sf-learn-scripture-card">
            <div className="sf-learn-scripture-card-head">
              <div className="sf-learn-scripture-icon sf-learn-scripture-icon--quran" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
              </div>
              <div>
                <h3>Quran</h3>
                <p className="sf-learn-scripture-meta sf-num">
                  114 Surahs · Meccan &amp; Medinan Index · Surah &amp; Ayah Navigation
                </p>
              </div>
            </div>
            <p className="sf-learn-scripture-summary">
              Browse all 114 surahs by name, number, or revelation order, jump to specific ayahs,
              bookmark study passages, and customize text sizing for Islamic Religious Studies (IRS).
            </p>
            <div className="sf-learn-scripture-card-foot">
              <span className="sf-learn-source-note">
                Reader interface ready · Verified text source required for ayahs
              </span>
              <button
                type="button"
                className="sf-learn-btn-primary"
                onClick={() => setActiveTrack("quran")}
              >
                Open Quran Reader
              </button>
            </div>
          </article>
        </div>
      ) : null}

      {/* Interactive Bible or Quran Reader Workspace */}
      {activeTrack === "bible" || activeTrack === "quran" ? (
        <div className="sf-learn-scripture-workspace">
          <aside className="sf-learn-scripture-sidebar" aria-label={activeTrack === "bible" ? "Bible books" : "Quran surahs"}>
            <div className="sf-learn-scripture-side-controls">
              <input
                type="search"
                className="sf-learn-input"
                value={activeTrack === "bible" ? bibleSearch : quranSearch}
                onChange={(e) =>
                  activeTrack === "bible"
                    ? setBibleSearch(e.target.value)
                    : setQuranSearch(e.target.value)
                }
                placeholder={
                  activeTrack === "bible" ? "Search 66 books…" : "Search 114 surahs…"
                }
                aria-label={activeTrack === "bible" ? "Search Bible books" : "Search Quran surahs"}
              />

              {activeTrack === "bible" ? (
                <div className="sf-learn-filter-row-compact">
                  {["all", "Old Testament", "New Testament"].map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`sf-learn-compact-tab ${bibleTestament === t ? "is-active" : ""}`}
                      onClick={() => setBibleTestament(t)}
                    >
                      {t === "all" ? "All (66)" : t === "Old Testament" ? "Old (39)" : "New (27)"}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="sf-learn-filter-row-compact">
                  {["all", "Meccan", "Medinan"].map((rev) => (
                    <button
                      key={rev}
                      type="button"
                      className={`sf-learn-compact-tab ${quranRevelation === rev ? "is-active" : ""}`}
                      onClick={() => setQuranRevelation(rev)}
                    >
                      {rev === "all" ? "All (114)" : rev}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="sf-learn-scripture-index-list">
              {activeTrack === "bible"
                ? filteredBibleBooks.map((book) => (
                    <button
                      key={book.id}
                      type="button"
                      className={`sf-learn-scripture-index-row ${book.id === selectedBibleBook.id ? "is-selected" : ""}`}
                      onClick={() => {
                        setSelectedBibleBookId(book.id);
                        setSelectedBibleChapter(1);
                        setBibleVerseJump("");
                      }}
                    >
                      <strong>{book.name}</strong>
                      <span className="sf-num">{book.chapters} ch.</span>
                    </button>
                  ))
                : filteredSurahs.map((surah) => (
                    <button
                      key={surah.number}
                      type="button"
                      className={`sf-learn-scripture-index-row ${surah.number === selectedSurah.number ? "is-selected" : ""}`}
                      onClick={() => {
                        setSelectedSurahNumber(surah.number);
                        setQuranAyahJump("");
                      }}
                    >
                      <div>
                        <strong className="sf-num">
                          {surah.number}. {surah.name}
                        </strong>
                        <small>{surah.englishTitle}</small>
                      </div>
                      <span className="sf-num">{surah.ayahs} ayahs</span>
                    </button>
                  ))}
            </div>
          </aside>

          <div className="sf-learn-scripture-reader-pane">
            {/* Reading Toolbar: Chapter/Verse or Ayah selector + Typography + Bookmark */}
            <div className="sf-learn-scripture-toolbar">
              <div className="sf-learn-scripture-locators">
                {activeTrack === "bible" ? (
                  <>
                    <label className="sf-learn-inline-field">
                      <span>Chapter</span>
                      <select
                        value={selectedBibleChapter}
                        onChange={(e) => {
                          setSelectedBibleChapter(Number(e.target.value) || 1);
                          setBibleVerseJump("");
                        }}
                      >
                        {Array.from({ length: selectedBibleBook.chapters }, (_, i) => i + 1).map(
                          (ch) => (
                            <option key={ch} value={ch}>
                              Chapter {ch}
                            </option>
                          )
                        )}
                      </select>
                    </label>
                    <label className="sf-learn-inline-field">
                      <span>Verse</span>
                      <input
                        type="number"
                        min="1"
                        max="176"
                        value={bibleVerseJump}
                        onChange={(e) => setBibleVerseJump(e.target.value)}
                        placeholder="All"
                        className="sf-num sf-learn-small-num-input"
                      />
                    </label>
                  </>
                ) : (
                  <label className="sf-learn-inline-field">
                    <span>Jump to Ayah (1–{selectedSurah.ayahs})</span>
                    <input
                      type="number"
                      min="1"
                      max={selectedSurah.ayahs}
                      value={quranAyahJump}
                      onChange={(e) => setQuranAyahJump(e.target.value)}
                      placeholder="All"
                      className="sf-num sf-learn-small-num-input"
                    />
                  </label>
                )}
              </div>

              <div className="sf-learn-scripture-typography">
                <div className="sf-learn-size-controls" role="group" aria-label="Text size">
                  {TEXT_SIZES.map((sz) => (
                    <button
                      key={sz.key}
                      type="button"
                      className={`sf-learn-size-btn ${textSize === sz.key ? "is-active" : ""}`}
                      onClick={() => setTextSize(sz.key)}
                      aria-pressed={textSize === sz.key}
                      title={`${sz.label} text`}
                    >
                      {sz.key === "sm" ? "A-" : sz.key === "md" ? "A" : sz.key === "lg" ? "A+" : "A++"}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="sf-learn-btn-secondary sf-learn-btn-compact"
                  onClick={() => setFontFamily((f) => (f === "serif" ? "sans" : "serif"))}
                >
                  {fontFamily === "serif" ? "Serif" : "Sans"}
                </button>

                <button
                  type="button"
                  className={`sf-learn-btn-secondary sf-learn-btn-compact ${isCurrentRefBookmarked ? "is-active" : ""}`}
                  onClick={toggleCurrentRefBookmark}
                  aria-pressed={isCurrentRefBookmarked}
                >
                  {isCurrentRefBookmarked ? "Bookmarked" : "Bookmark Ref"}
                </button>
              </div>
            </div>

            {/* Distraction-free reading canvas */}
            <div
              className={`sf-learn-scripture-canvas sf-learn-scripture-canvas--${fontFamily}`}
              style={{ fontSize: activeFontPx }}
            >
              <header className="sf-learn-scripture-passage-head">
                <span className="sf-learn-kicker sf-learn-kicker--scripture">
                  {activeTrack === "bible"
                    ? selectedBibleBook.testament
                    : `${selectedSurah.revelation} Surah · #${selectedSurah.number}`}
                </span>
                <h3>
                  {activeTrack === "bible"
                    ? `${selectedBibleBook.name} — Chapter ${selectedBibleChapter}${bibleVerseJump ? `, Verse ${bibleVerseJump}` : ""}`
                    : `${selectedSurah.name} (${selectedSurah.englishTitle})${quranAyahJump ? ` — Ayah ${quranAyahJump}` : ""}`}
                </h3>
                <p className="sf-learn-scripture-passage-meta sf-num">
                  {activeTrack === "bible"
                    ? `${selectedBibleBook.chapters} chapters in ${selectedBibleBook.name}`
                    : `${selectedSurah.ayahs} ayahs in Surah ${selectedSurah.name}`}
                </p>
              </header>

              <div className="sf-learn-scripture-notice-box">
                <h4>Licensed Scripture Text Backend Not Connected Yet</h4>
                <p>
                  SchoolFlow Learn intentionally does not bundle copyrighted translations or
                  placeholder verse text. To render full{" "}
                  {activeTrack === "bible" ? "Bible chapters and verses" : "Quran Arabic text and translations"}{" "}
                  inside this reader, connect a verified public-domain or school-licensed scripture
                  text source in the backend.
                </p>
                <p className="sf-learn-scripture-notice-sub">
                  You can already test book, chapter, surah, ayah, bookmark, and typography
                  controls above — or open any school-authorized religious studies PDF uploaded
                  below.
                </p>
              </div>

              {activeTrack === "bible" ? (
                <div className="sf-learn-scripture-pager">
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    disabled={selectedBibleChapter <= 1}
                    onClick={() => setSelectedBibleChapter((c) => Math.max(1, c - 1))}
                  >
                    ← Previous Chapter
                  </button>
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    disabled={selectedBibleChapter >= selectedBibleBook.chapters}
                    onClick={() =>
                      setSelectedBibleChapter((c) => Math.min(selectedBibleBook.chapters, c + 1))
                    }
                  >
                    Next Chapter →
                  </button>
                </div>
              ) : (
                <div className="sf-learn-scripture-pager">
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    disabled={selectedSurah.number <= 1}
                    onClick={() => setSelectedSurahNumber((n) => Math.max(1, n - 1))}
                  >
                    ← Previous Surah
                  </button>
                  <button
                    type="button"
                    className="sf-learn-btn-secondary"
                    disabled={selectedSurah.number >= 114}
                    onClick={() => setSelectedSurahNumber((n) => Math.min(114, n + 1))}
                  >
                    Next Surah →
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Saved Scripture Bookmarks */}
      {savedRefs.length > 0 ? (
        <div className="sf-learn-subpanel">
          <div className="sf-learn-subpanel-head">
            <h3>Bookmarked Scripture References</h3>
            <span className="sf-learn-subtle-meta sf-num">{savedRefs.length} saved on this device</span>
          </div>
          <div className="sf-learn-ref-list">
            {savedRefs.map((ref) => (
              <div key={ref.key} className="sf-learn-ref-row">
                <button
                  type="button"
                  className="sf-learn-ref-jump"
                  onClick={() => jumpToSavedRef(ref)}
                >
                  <strong>{ref.label}</strong>
                  <span>{ref.track === "bible" ? "Bible" : "Quran"}</span>
                </button>
                <button
                  type="button"
                  className="sf-learn-btn-ghost sf-learn-btn-compact"
                  onClick={() => persistRefs(savedRefs.filter((r) => r.key !== ref.key))}
                  aria-label={`Remove bookmark ${ref.label}`}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* School-Uploaded Authorized Scripture / Religious Studies PDFs */}
      <div className="sf-learn-subpanel">
        <div className="sf-learn-subpanel-head">
          <div>
            <h3>School-Authorized Religious Studies PDFs</h3>
            <p className="sf-learn-subtle-meta">
              Approved CRS, IRS, and licensed scripture study guides uploaded by your school.
            </p>
          </div>
          <span className="sf-learn-subtle-meta sf-num">
            {scriptureResources.length} {scriptureResources.length === 1 ? "document" : "documents"}
          </span>
        </div>

        {scriptureResources.length > 0 ? (
          <div className="sf-learn-resource-grid">
            {scriptureResources.map((res) => (
              <article key={res.id} className="sf-learn-resource-card">
                <div className="sf-learn-resource-card-body">
                  <div className="sf-learn-resource-card-top">
                    <span className="sf-learn-card-category sf-learn-card-category--scripture">
                      Scripture Library
                    </span>
                    {res.approval_status && res.approval_status !== "approved" ? (
                      <span className={`sf-learn-status sf-learn-status--${res.approval_status}`}>
                        {res.approval_status.replace("_", " ")}
                      </span>
                    ) : null}
                  </div>
                  <h4 className="sf-learn-resource-card-title">{res.title}</h4>
                  <p className="sf-learn-resource-meta">
                    {[
                      res.subject_name || "Religious Studies",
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
              No religious studies PDFs have been uploaded to this school&apos;s Scripture Library yet.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
