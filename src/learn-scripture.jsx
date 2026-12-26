import React, { useCallback, useEffect, useMemo, useState } from "react";

const SCRIPTURE_CACHE_PREFIX = "sf-learn-scripture-v1";
const SCRIPTURE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const BIBLE_BOOKS = [
  ["GEN","Genesis",50],["EXO","Exodus",40],["LEV","Leviticus",27],["NUM","Numbers",36],["DEU","Deuteronomy",34],
  ["JOS","Joshua",24],["JDG","Judges",21],["RUT","Ruth",4],["1SA","1 Samuel",31],["2SA","2 Samuel",24],
  ["1KI","1 Kings",22],["2KI","2 Kings",25],["1CH","1 Chronicles",29],["2CH","2 Chronicles",36],["EZR","Ezra",10],
  ["NEH","Nehemiah",13],["EST","Esther",10],["JOB","Job",42],["PSA","Psalms",150],["PRO","Proverbs",31],
  ["ECC","Ecclesiastes",12],["SNG","Song of Solomon",8],["ISA","Isaiah",66],["JER","Jeremiah",52],["LAM","Lamentations",5],
  ["EZK","Ezekiel",48],["DAN","Daniel",12],["HOS","Hosea",14],["JOL","Joel",3],["AMO","Amos",9],
  ["OBA","Obadiah",1],["JON","Jonah",4],["MIC","Micah",7],["NAM","Nahum",3],["HAB","Habakkuk",3],
  ["ZEP","Zephaniah",3],["HAG","Haggai",2],["ZEC","Zechariah",14],["MAL","Malachi",4],
  ["MAT","Matthew",28],["MRK","Mark",16],["LUK","Luke",24],["JHN","John",21],["ACT","Acts",28],
  ["ROM","Romans",16],["1CO","1 Corinthians",16],["2CO","2 Corinthians",13],["GAL","Galatians",6],["EPH","Ephesians",6],
  ["PHP","Philippians",4],["COL","Colossians",4],["1TH","1 Thessalonians",5],["2TH","2 Thessalonians",3],
  ["1TI","1 Timothy",6],["2TI","2 Timothy",4],["TIT","Titus",3],["PHM","Philemon",1],["HEB","Hebrews",13],
  ["JAS","James",5],["1PE","1 Peter",5],["2PE","2 Peter",3],["1JN","1 John",5],["2JN","2 John",1],
  ["3JN","3 John",1],["JUD","Jude",1],["REV","Revelation",22],
].map(([id, name, chapters]) => ({ id, name, chapters }));

function readScriptureCache(url) {
  try {
    const raw = window.localStorage.getItem(SCRIPTURE_CACHE_PREFIX + ":" + url);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.data ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchScriptureJson(url, signal) {
  const cached = readScriptureCache(url);
  if (cached && Date.now() - cached.savedAt < SCRIPTURE_CACHE_TTL_MS) return cached.data;
  try {
    const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("The scripture source returned HTTP " + response.status + ".");
    const data = await response.json();
    try {
      const cacheKey = SCRIPTURE_CACHE_PREFIX + ":" + url;
      window.localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data }));
      const cacheEntries = Object.keys(window.localStorage)
        .filter((key) => key.startsWith(SCRIPTURE_CACHE_PREFIX + ":https://"))
        .map((key) => {
          try {
            return { key, savedAt: Number(JSON.parse(window.localStorage.getItem(key) || "{}").savedAt) || 0 };
          } catch {
            return { key, savedAt: 0 };
          }
        })
        .sort((a, b) => b.savedAt - a.savedAt);
      cacheEntries.slice(20).forEach((entry) => window.localStorage.removeItem(entry.key));
    } catch {
      // Reading still works when browser storage is unavailable or full.
    }
    return data;
  } catch (error) {
    if (cached?.data) return cached.data;
    throw error;
  }
}

function scriptureUserKey(userId, suffix) {
  return SCRIPTURE_CACHE_PREFIX + ":user:" + encodeURIComponent(String(userId || "anonymous")) + ":" + suffix;
}

function loadReadingPosition(userId) {
  try {
    return JSON.parse(window.localStorage.getItem(scriptureUserKey(userId, "position")) || "{}");
  } catch {
    return {};
  }
}

function saveReadingPosition(userId, value) {
  try {
    window.localStorage.setItem(scriptureUserKey(userId, "position"), JSON.stringify(value));
  } catch {
    // Local reading position is an enhancement, not a blocker.
  }
}

function loadBookmarks(userId) {
  try {
    const value = JSON.parse(window.localStorage.getItem(scriptureUserKey(userId, "bookmarks")) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function saveBookmarks(userId, value) {
  try {
    window.localStorage.setItem(scriptureUserKey(userId, "bookmarks"), JSON.stringify(value));
  } catch {
    // Bookmark persistence is best-effort on this device.
  }
}

export function LearnScriptureReader({ userId = "", schoolId = "", db = null }) {
  const [position] = useState(() => loadReadingPosition(userId));
  const [cloudReady, setCloudReady] = useState(false);
  const [mode, setMode] = useState(position.mode === "quran" ? "quran" : "bible");
  const [bookId, setBookId] = useState(position.bookId || "GEN");
  const [bibleChapter, setBibleChapter] = useState(Number(position.bibleChapter) || 1);
  const [surahNumber, setSurahNumber] = useState(Number(position.surahNumber) || 1);
  const [ayahJump, setAyahJump] = useState(Number(position.ayahJump) || 1);
  const [surahs, setSurahs] = useState([]);
  const [verses, setVerses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [fontSize, setFontSize] = useState(19);
  const [bookmarks, setBookmarks] = useState(() => loadBookmarks(userId));
  const [activeVerse, setActiveVerse] = useState(Number(position.activeVerse) || 1);

  useEffect(() => {
    let active = true;
    const loadCloudState = async () => {
      if (!db || !userId || !schoolId) { if (active) setCloudReady(true); return; }
      try {
        const { data, error } = await db.from("learn_scripture_state").select("reading_position,bookmarks").eq("school_id", schoolId).eq("user_id", userId).eq("corpus_key", "default").maybeSingle();
        if (error) throw error;
        if (active && data) {
          const saved = data.reading_position && typeof data.reading_position === "object" ? data.reading_position : {};
          setMode(saved.mode === "quran" ? "quran" : "bible");
          if (saved.bookId) setBookId(String(saved.bookId));
          if (Number.isFinite(Number(saved.bibleChapter))) setBibleChapter(Math.max(1, Number(saved.bibleChapter)));
          if (Number.isFinite(Number(saved.surahNumber))) setSurahNumber(Math.max(1, Math.min(114, Number(saved.surahNumber))));
          if (Number.isFinite(Number(saved.ayahJump))) setAyahJump(Math.max(1, Number(saved.ayahJump)));
          if (Number.isFinite(Number(saved.activeVerse))) setActiveVerse(Math.max(1, Number(saved.activeVerse)));
          if (Array.isArray(data.bookmarks)) setBookmarks(data.bookmarks.slice(0, 100));
        }
      } catch (err) { console.warn("SchoolFlow scripture cloud sync unavailable; retaining local state.", err?.message || err); }
      finally { if (active) setCloudReady(true); }
    };
    loadCloudState();
    return () => { active = false; };
  }, [db, userId, schoolId]);
  const selectedBook = useMemo(
    () => BIBLE_BOOKS.find((book) => book.id === bookId) || BIBLE_BOOKS[0],
    [bookId]
  );
  const selectedSurah = useMemo(
    () => surahs.find((surah) => Number(surah.number) === surahNumber) || null,
    [surahs, surahNumber]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchScriptureJson("https://api.alquran.cloud/v1/meta", controller.signal)
      .then((payload) => {
        const list = payload?.data?.surahs?.references || payload?.data?.surahs || [];
        if (Array.isArray(list)) setSurahs(list);
      })
      .catch(() => {
        // The reader can still be opened and retry when the source is reachable.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    if (mode === "bible") {
      url = "https://bible-api.com/data/web/" + encodeURIComponent(bookId) + "/" + bibleChapter;
    } else {
      url = "https://api.alquran.cloud/v1/surah/" + surahNumber + "/quran-uthmani";
    }
    setLoading(true);
    setError("");
    fetchScriptureJson(url, controller.signal)
      .then((payload) => {
        const list = mode === "bible"
          ? (payload?.verses || payload?.data?.verses || [])
          : (payload?.data?.ayahs || []);
        if (!Array.isArray(list) || !list.length) {
          throw new Error("No verses were returned for this passage.");
        }
        setVerses(list);
        setActiveVerse(mode === "bible" ? 1 : 1);
        setAyahJump(1);
        setQuery("");
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setVerses([]);
          setError("The reading text could not be loaded. Check your internet connection and try again.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [mode, bookId, bibleChapter, surahNumber]);

  useEffect(() => {
    const nextPosition = { mode, bookId, bibleChapter, surahNumber, ayahJump, activeVerse };
    saveReadingPosition(userId, nextPosition);
    if (!cloudReady || !db || !userId || !schoolId) return;
    db.from("learn_scripture_state").upsert({ school_id: schoolId, user_id: userId, corpus_key: "default", reading_position: nextPosition, bookmarks, updated_at: new Date().toISOString() }, { onConflict: "school_id,user_id,corpus_key" }).then(({ error }) => {
      if (error) console.warn("Could not sync scripture reading state.", error.message);
    });
  }, [userId, schoolId, db, cloudReady, mode, bookId, bibleChapter, surahNumber, ayahJump, activeVerse, bookmarks]);

  useEffect(() => { saveBookmarks(userId, bookmarks); }, [userId, bookmarks]);

  const visibleVerses = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return verses;
    return verses.filter((verse) => String(verse.text || "").toLocaleLowerCase().includes(term));
  }, [verses, query]);

  const changeMode = (nextMode) => {
    setMode(nextMode);
    setQuery("");
    setError("");
  };

  const goToBibleChapter = (nextChapter) => {
    const bounded = Math.max(1, Math.min(selectedBook.chapters, Number(nextChapter) || 1));
    setBibleChapter(bounded);
    setActiveVerse(1);
  };

  const goToSurah = (nextSurah) => {
    setSurahNumber(Math.max(1, Math.min(114, Number(nextSurah) || 1)));
    setAyahJump(1);
    setActiveVerse(1);
  };

  const toggleBookmark = (verseNumber, verseText) => {
    const key = mode === "bible"
      ? "bible:" + bookId + ":" + bibleChapter + ":" + verseNumber
      : "quran:" + surahNumber + ":" + verseNumber;
    const exists = bookmarks.some((item) => item.key === key);
    const next = exists
      ? bookmarks.filter((item) => item.key !== key)
      : [{
          key,
          mode,
          label: mode === "bible"
            ? selectedBook.name + " " + bibleChapter + ":" + verseNumber
            : "Surah " + surahNumber + ", Ayah " + verseNumber,
          text: verseText,
        }, ...bookmarks].slice(0, 100);
    setBookmarks(next);
    saveBookmarks(userId, next);
  };

  const jumpToVerse = (verseNumber) => {
    const target = Number(verseNumber) || 1;
    setActiveVerse(target);
    if (mode === "quran") setAyahJump(target);
    window.setTimeout(() => {
      const node = document.getElementById("sf-scripture-verse-" + target);
      node?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  };

  const currentVerseNumber = mode === "bible"
    ? (verse) => Number(verse.verse)
    : (verse) => Number(verse.numberInSurah);
  const changeChapter = (direction) => {
    if (mode === "bible") {
      const next = bibleChapter + direction;
      if (next >= 1 && next <= selectedBook.chapters) {
        goToBibleChapter(next);
      } else {
        const index = BIBLE_BOOKS.findIndex((book) => book.id === bookId);
        const nextBook = BIBLE_BOOKS[index + direction];
        if (nextBook) {
          setBookId(nextBook.id);
          setBibleChapter(direction > 0 ? 1 : nextBook.chapters);
        }
      }
    } else {
      const next = surahNumber + direction;
      if (next >= 1 && next <= 114) goToSurah(next);
    }
  };

  return (
    <section className="sf-learn-scripture" style={{ display: "grid", gap: 16 }}>
      <div className="sf-learn-scripture-heading" style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h2 style={{ margin: 0 }}>Scripture Library</h2>
          <p className="muted" style={{ margin: "4px 0 0" }}>Read by book, chapter, surah and ayah. Your reading position and bookmarks sync to your school account when online.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className={mode === "bible" ? "sf-learn-btn-primary" : "sf-learn-btn-secondary"} onClick={() => changeMode("bible")}>Bible</button>
          <button type="button" className={mode === "quran" ? "sf-learn-btn-primary" : "sf-learn-btn-secondary"} onClick={() => changeMode("quran")}>Qur’an</button>
        </div>
      </div>

      <div className="sf-learn-scripture-controls" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
        {mode === "bible" ? (
          <>
            <label style={{ display: "grid", gap: 5, minWidth: 190 }}>
              <span className="muted">Bible book</span>
              <select value={bookId} onChange={(event) => { setBookId(event.target.value); setBibleChapter(1); }}>
                {BIBLE_BOOKS.map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 5, width: 120 }}>
              <span className="muted">Chapter</span>
              <select value={bibleChapter} onChange={(event) => goToBibleChapter(event.target.value)}>
                {Array.from({ length: selectedBook.chapters }, (_, index) => index + 1).map((chapter) => <option key={chapter} value={chapter}>{chapter}</option>)}
              </select>
            </label>
          </>
        ) : (
          <>
            <label style={{ display: "grid", gap: 5, minWidth: 220 }}>
              <span className="muted">Surah</span>
              <select value={surahNumber} onChange={(event) => goToSurah(event.target.value)}>
                {surahs.map((surah) => (
                  <option key={surah.number} value={surah.number}>
                    {surah.number}. {surah.englishName || surah.name}
                  </option>
                ))}
                {!surahs.length ? <option value={surahNumber}>Surah {surahNumber}</option> : null}
              </select>
            </label>
            <label style={{ display: "grid", gap: 5, width: 130 }}>
              <span className="muted">Ayah</span>
              <select value={ayahJump} onChange={(event) => jumpToVerse(event.target.value)}>
                {verses.map((verse) => <option key={verse.numberInSurah} value={verse.numberInSurah}>{verse.numberInSurah}</option>)}
                {!verses.length ? <option value={ayahJump}>{ayahJump}</option> : null}
              </select>
            </label>
          </>
        )}
        <label style={{ display: "grid", gap: 5, flex: "1 1 180px" }}>
          <span className="muted">Find in this chapter</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this passage…" />
        </label>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="sf-learn-btn-secondary" onClick={() => setFontSize((size) => Math.max(15, size - 1))} aria-label="Decrease text size">A−</button>
          <button type="button" className="sf-learn-btn-secondary" onClick={() => setFontSize((size) => Math.min(30, size + 1))} aria-label="Increase text size">A+</button>
        </div>
      </div>

      <div className="sf-learn-scripture-toolbar" style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <strong>{mode === "bible" ? selectedBook.name + " " + bibleChapter : (selectedSurah?.englishName || "Surah " + surahNumber) + " · " + (selectedSurah?.name || "")}</strong>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="sf-learn-btn-secondary" onClick={() => changeChapter(-1)} disabled={mode === "bible" ? bibleChapter === 1 && bookId === BIBLE_BOOKS[0].id : surahNumber === 1}>Previous</button>
          <button type="button" className="sf-learn-btn-secondary" onClick={() => changeChapter(1)} disabled={mode === "bible" ? bibleChapter === selectedBook.chapters && bookId === BIBLE_BOOKS[BIBLE_BOOKS.length - 1].id : surahNumber === 114}>Next</button>
        </div>
      </div>

      {loading ? <div className="sf-learn-empty-card" role="status" aria-live="polite">Loading scripture text…</div> : null}
      {error ? (
        <div className="sf-learn-empty-card" role="alert">
          <p>{error}</p>
          <button type="button" className="sf-learn-btn-secondary" onClick={() => {
            if (mode === "bible") goToBibleChapter(bibleChapter);
            else goToSurah(surahNumber);
          }}>Retry</button>
        </div>
      ) : null}

      {!loading && !error ? (
        <div className="sf-learn-scripture-verses" role="list" aria-live="polite" style={{ display: "grid", gap: 10 }}>
          {visibleVerses.map((verse) => {
            const verseNumber = currentVerseNumber(verse);
            const key = mode === "bible"
              ? "bible:" + bookId + ":" + bibleChapter + ":" + verseNumber
              : "quran:" + surahNumber + ":" + verseNumber;
            const bookmarked = bookmarks.some((item) => item.key === key);
            return (
              <article
                role="listitem"
                id={"sf-scripture-verse-" + verseNumber}
                key={key}
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr auto",
                  gap: 12,
                  alignItems: "start",
                  padding: "12px 14px",
                  border: "1px solid var(--sf-border, #e2e8f0)",
                  borderRadius: 12,
                  background: activeVerse === verseNumber ? "var(--sf-surface-muted, #f8fafc)" : "var(--sf-surface, #fff)",
                }}
              >
                <button type="button" className="sf-learn-btn-ghost" onClick={() => jumpToVerse(verseNumber)} aria-label={"Go to verse " + verseNumber}>{verseNumber}</button>
                <p
                  dir={mode === "quran" ? "rtl" : "auto"}
                  lang={mode === "quran" ? "ar" : "en"}
                  style={{ margin: 0, fontSize: fontSize, lineHeight: mode === "quran" ? 2.1 : 1.75, whiteSpace: "pre-wrap", textAlign: mode === "quran" ? "right" : "left" }}
                >
                  {String(verse.text || "")}
                </p>
                <button
                  type="button"
                  className="sf-learn-btn-ghost"
                  onClick={() => toggleBookmark(verseNumber, String(verse.text || ""))}
                  aria-label={bookmarked ? "Remove bookmark" : "Bookmark verse"}
                  title={bookmarked ? "Remove bookmark" : "Bookmark verse"}
                >
                  {bookmarked ? "★" : "☆"}
                </button>
              </article>
            );
          })}
          {!visibleVerses.length ? <div className="sf-learn-empty-card">No verses match that search in this chapter.</div> : null}
        </div>
      ) : null}

      {bookmarks.length ? (
        <details className="sf-learn-scripture-bookmarks">
          <summary>Saved passages ({bookmarks.length})</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {bookmarks.slice(0, 20).map((item) => (
              <div key={item.key} style={{ display: "grid", gap: 4, padding: 10, border: "1px solid var(--sf-border, #e2e8f0)", borderRadius: 10 }}>
                <strong>{item.label}</strong>
                <span className="muted" dir={item.mode === "quran" ? "rtl" : "auto"}>{String(item.text || "")}</span>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        {mode === "bible" ? (
          <>World English Bible (WEB), public-domain text. Text service: <a href="https://bible-api.com/" target="_blank" rel="noreferrer">bible-api.com</a>. Translation source and copyright information: <a href="https://ebible.org/eng-web/copyright.htm" target="_blank" rel="noreferrer">eBible.org</a>.</>
        ) : (
          <>Arabic Uthmani text from the Tanzil Project, served by <a href="https://alquran.cloud/" target="_blank" rel="noreferrer">AlQuran Cloud</a>. Text is displayed without modification. Source: <a href="https://tanzil.net/" target="_blank" rel="noreferrer">Tanzil Project</a>. English translations are not bundled until their redistribution terms are verified.</>
        )}
      </p>
    </section>
  );
}
