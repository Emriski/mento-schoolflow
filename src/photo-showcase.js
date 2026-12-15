// SchoolFlow Balanced Photo Showcase Controller
// - Hero & welcome banners: gentle auto-cycling crossfade + subtle Ken Burns drift,
//   pause-on-hover/focus, off-screen/hidden-tab suspension, and compact interactive controls
// - Working module strips: calm fade-in on reveal, subtle hover zoom, and manual
//   click/dot photo switcher without distracting continuous auto-motion while working
// - Full prefers-reduced-motion compliance and GPU-only opacity/transform animations

export const SCHOOL_PHOTO_DECKS = Object.freeze({
  "staff-auth": Object.freeze([
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Smiling students in crisp school uniforms walking across a sunlit modern school campus courtyard",
      title: "Built for modern schools",
      subtitle: "Attendance registers, term report cards, and live parent updates in one workspace",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding smiling students at wooden desks inside a sunlit school classroom",
      title: "Faster daily classroom routines",
      subtitle: "Mark whole-class attendance in seconds and record CA & Exam scores effortlessly",
    },
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Teacher guiding engaged secondary school students in uniform inside a bright classroom",
      title: "Connected teachers, parents & admins",
      subtitle: "Every class roster, student ID badge, and guardian record stays cleanly organized",
    },
    {
      src: "/assets/school/students-library-learning.jpg",
      alt: "Secondary school students in uniform collaborating over textbooks in a bright school library",
      title: "Clear academic progress every term",
      subtitle: "Weekly timetables, homework tracking, broadsheets, and printable report cards",
    },
  ]),
  "parent-auth": Object.freeze([
    {
      src: "/assets/school/parent-student-study.jpg",
      alt: "Smiling mother sitting beside her child in school uniform reviewing an open workbook and term report together",
      title: "Connected from home to classroom",
      subtitle: "Live report cards, daily attendance, homework deadlines, and fee receipts",
    },
    {
      src: "/assets/school/parent-family-welcome.jpg",
      alt: "Smiling parents helping their cheerful children in crisp school uniforms get ready for school",
      title: "One calm portal for every child",
      subtitle: "Switch between siblings anytime with separate attendance, results, and fee records",
    },
    {
      src: "/assets/school/parent-child-fees-payment.jpg",
      alt: "Mother and child reviewing and paying school fees together on a smartphone at home",
      title: "Transparent school fees & receipts",
      subtitle: "Track balances clearly, upload transfer proofs, and download official receipts free",
    },
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Sunlit modern school campus courtyard with students walking along paved pathways",
      title: "Always in sync with your school",
      subtitle: "Instant announcements, direct teacher messages, and zero-cost video meetings",
    },
  ]),
  "staff-banner": Object.freeze([
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding smiling students at wooden desks inside a sunlit school classroom",
    },
    {
      src: "/assets/school/school-morning-attendance.jpg",
      alt: "Teacher with a tablet welcoming students in uniform along a sunlit corridor for morning attendance",
    },
    {
      src: "/assets/school/school-report-cards.jpg",
      alt: "Teacher reviewing term report cards and graded notebooks beside a smiling student",
    },
    {
      src: "/assets/school/students-library-learning.jpg",
      alt: "Students in uniform collaborating over textbooks and notebooks in a bright school library",
    },
  ]),
  "parent-hero": Object.freeze([
    {
      src: "/assets/school/parent-family-welcome.jpg",
      alt: "Smiling parents helping their cheerful children in school uniforms get ready for school",
    },
    {
      src: "/assets/school/parent-student-study.jpg",
      alt: "Mother sitting beside her child reviewing a workbook and term report at a sunlit table",
    },
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Students in uniform walking across a sunlit modern school campus courtyard",
    },
  ]),
  "parent-campus": Object.freeze([
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Sunlit modern school campus courtyard with academic buildings and students walking along paved pathways",
      title: "School Campus & Arrival Guide",
      subtitle: "Verified campus location, drop-off notes, and turn-by-turn travel directions",
    },
    {
      src: "/assets/school/student-admissions-welcome.jpg",
      alt: "Smiling student wearing a school uniform and backpack arriving along a sunlit school walkway",
      title: "Welcoming Morning Arrivals",
      subtitle: "Smooth student drop-off, morning QR check-in, and campus visitor guidance",
    },
    {
      src: "/assets/school/students-library-learning.jpg",
      alt: "Students collaborating over textbooks and notebooks in a bright school library",
      title: "Modern Learning Spaces",
      subtitle: "Dedicated classrooms, library study spaces, and vibrant student community",
    },
  ]),
  "apply-hero": Object.freeze([
    {
      src: "/assets/school/student-admissions-welcome.jpg",
      alt: "Cheerful young student wearing a school uniform and backpack smiling along a sunlit school entrance walkway",
    },
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Smiling students in school uniforms walking across a sunlit school campus courtyard",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding engaged students inside a sunlit school classroom",
    },
  ]),
  attendance: Object.freeze([
    {
      src: "/assets/school/school-morning-attendance.jpg",
      alt: "Teacher with a tablet welcoming students in uniform along a sunlit corridor for morning attendance",
    },
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Teacher guiding engaged students in uniform inside a bright classroom",
    },
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Students in school uniforms walking across a sunlit campus courtyard",
    },
  ]),
  classes: Object.freeze([
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Teacher guiding engaged secondary school students in uniform inside a bright modern classroom",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher assisting students at wooden desks inside a sunlit classroom",
    },
    {
      src: "/assets/school/students-library-learning.jpg",
      alt: "Students collaborating over textbooks in a bright school library",
    },
  ]),
  results: Object.freeze([
    {
      src: "/assets/school/school-report-cards.jpg",
      alt: "Teacher reviewing term report cards and graded notebooks beside a smiling student",
    },
    {
      src: "/assets/school/parent-student-study.jpg",
      alt: "Mother reviewing a workbook and term report together with her child",
    },
    {
      src: "/assets/school/students-library-learning.jpg",
      alt: "Students studying textbooks and notebooks in a bright library",
    },
  ]),
  academics: Object.freeze([
    {
      src: "/assets/school/students-library-learning.jpg",
      alt: "Students in uniform collaborating over textbooks and notebooks in a bright school library",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher leading a classroom lesson in a sunlit room",
    },
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Engaged students working with their teacher in a bright classroom",
    },
  ]),
  finance: Object.freeze([
    {
      src: "/assets/school/school-finance-office.jpg",
      alt: "School bursar reviewing financial ledgers, printed receipts, and a laptop in a sunlit office",
    },
    {
      src: "/assets/school/parent-child-fees-payment.jpg",
      alt: "Parent and child reviewing school fees together on a smartphone at home",
    },
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Modern sunlit school campus courtyard",
    },
  ]),
  fees: Object.freeze([
    {
      src: "/assets/school/parent-child-fees-payment.jpg",
      alt: "Mother and child paying school fees together on a smartphone at home",
    },
    {
      src: "/assets/school/school-finance-office.jpg",
      alt: "School bursar reconciling school fee receipts in a sunlit administration office",
    },
    {
      src: "/assets/school/parent-family-welcome.jpg",
      alt: "Smiling parents helping their children get ready for school",
    },
  ]),
  meetings: Object.freeze([
    {
      src: "/assets/school/school-virtual-classroom.jpg",
      alt: "Smiling teacher conducting a live video parent-teacher meeting on a laptop",
    },
    {
      src: "/assets/school/parent-student-study.jpg",
      alt: "Parent and student reviewing term progress together at home",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding students in a sunlit classroom",
    },
  ]),
  admissions: Object.freeze([
    {
      src: "/assets/school/student-admissions-welcome.jpg",
      alt: "Smiling young student in school uniform arriving along a sunlit school walkway",
    },
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Students walking across a sunlit modern school campus courtyard",
    },
    {
      src: "/assets/school/parent-family-welcome.jpg",
      alt: "Parents helping their children in crisp school uniforms get ready for school",
    },
  ]),
});

const SOURCE_TO_CALM_DECK = Object.freeze({
  "school-morning-attendance.jpg": "attendance",
  "african-classroom-community.jpg": "classes",
  "school-report-cards.jpg": "results",
  "students-library-learning.jpg": "academics",
  "school-finance-office.jpg": "finance",
  "parent-child-fees-payment.jpg": "fees",
  "school-virtual-classroom.jpg": "meetings",
  "student-admissions-welcome.jpg": "admissions",
  "teacher-classroom-lesson.jpg": "classes",
  "parent-family-welcome.jpg": "parent-hero",
  "parent-student-study.jpg": "results",
  "school-campus-hero.jpg": "admissions",
});

export const PHOTO_SHOWCASE_SELECTORS = [
  ".sf-auth-photo-frame",
  ".sf-portal-banner-media",
  ".sf-parent-hero-media",
  ".sf-campus-photo-banner",
  ".sf-apply-hero-photo",
  ".sf-fees-hero-photo",
  ".sf-section-photo-media",
  ".sf-public-link-thumb",
  ".sf-staff-fees-intro-media",
].join(", ");

/**
 * Pure circular index stepper for slideshow navigation.
 */
export function stepSlideIndex(currentIndex, delta, total) {
  const count = Number(total) || 0;
  if (count <= 0) return 0;
  const cur = Number.isFinite(Number(currentIndex)) ? Math.trunc(Number(currentIndex)) : 0;
  const step = Number.isFinite(Number(delta)) ? Math.trunc(Number(delta)) : 1;
  return (((cur + step) % count) + count) % count;
}

/**
 * Resolves balanced showcase mode ("hero" auto-cycling vs "calm" interactive working strip)
 * and curated slide list based on container role & primary image path.
 */
export function resolveShowcaseConfig({ className = "", explicitDeck = "", explicitMode = "", primarySrc = "" } = {}) {
  const cls = String(className || "");
  const fileName = String(primarySrc || "").split("?")[0].split("/").pop() || "";

  let deckKey = explicitDeck && SCHOOL_PHOTO_DECKS[explicitDeck] ? explicitDeck : "";
  let mode = explicitMode === "hero" || explicitMode === "calm" ? explicitMode : "";

  if (!deckKey) {
    if (cls.includes("sf-auth-photo-frame--parent")) deckKey = "parent-auth";
    else if (cls.includes("sf-auth-photo-frame")) deckKey = "staff-auth";
    else if (cls.includes("sf-portal-banner-media")) deckKey = "staff-banner";
    else if (cls.includes("sf-parent-hero-media")) deckKey = "parent-hero";
    else if (cls.includes("sf-campus-photo-banner")) deckKey = "parent-campus";
    else if (cls.includes("sf-apply-hero-photo")) deckKey = "apply-hero";
    else if (cls.includes("sf-fees-hero-photo") || cls.includes("sf-staff-fees-intro-media")) deckKey = "fees";
    else if (cls.includes("sf-public-link-thumb")) deckKey = "admissions";
    else deckKey = SOURCE_TO_CALM_DECK[fileName] || "classes";
  }

  if (!mode) {
    const isHero =
      cls.includes("sf-auth-photo-frame") ||
      cls.includes("sf-portal-banner-media") ||
      cls.includes("sf-parent-hero-media") ||
      cls.includes("sf-campus-photo-banner") ||
      cls.includes("sf-apply-hero-photo");
    mode = isHero ? "hero" : "calm";
  }

  const baseSlides = SCHOOL_PHOTO_DECKS[deckKey] || SCHOOL_PHOTO_DECKS.classes;
  // Keep the container's original image as slide 0 so first paint never jumps
  const matchingIdx = fileName ? baseSlides.findIndex((s) => s.src.endsWith("/" + fileName)) : -1;
  const slides =
    matchingIdx > 0
      ? [baseSlides[matchingIdx], ...baseSlides.slice(0, matchingIdx), ...baseSlides.slice(matchingIdx + 1)]
      : [...baseSlides];

  return {
    deckKey,
    mode,
    autoplay: mode === "hero",
    intervalMs: mode === "hero" ? 6400 : 0,
    slides,
  };
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function isContainerVisible(el) {
  if (!el || !el.isConnected) return false;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return false;
  return el.offsetParent !== null && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
}

const activeControllers = new WeakMap();
const observedRootSet = new WeakSet();

/**
 * Mounts balanced photo showcase behavior onto a single photo container.
 */
export function mountPhotoShowcase(container) {
  if (!container || activeControllers.has(container)) return activeControllers.get(container) || null;
  if (container.dataset.sfShowcaseInit === "1") return null;

  const primaryImg = container.querySelector(":scope > img") || container.querySelector("img");
  if (!primaryImg) return null;

  const config = resolveShowcaseConfig({
    className: container.className,
    explicitDeck: container.dataset.photoDeck || "",
    explicitMode: container.dataset.photoMode || "",
    primarySrc: primaryImg.getAttribute("src") || "",
  });

  if (config.slides.length < 2) return null;

  container.dataset.sfShowcaseInit = "1";
  container.classList.add("sf-photo-showcase", `sf-photo-showcase--${config.mode}`);
  if (config.mode === "hero") {
    container.style.setProperty("--sf-showcase-duration", `${config.intervalMs}ms`);
  }

  // Create stacked GPU-friendly stage right where primaryImg sits
  const stage = document.createElement("div");
  stage.className = "sf-showcase-stage";
  primaryImg.parentNode.insertBefore(stage, primaryImg);

  const slideEls = config.slides.map((slide, idx) => {
    if (idx === 0) {
      primaryImg.classList.add("sf-showcase-img", "is-active");
      stage.appendChild(primaryImg);
      return primaryImg;
    }
    const img = document.createElement("img");
    img.src = slide.src;
    img.alt = slide.alt || primaryImg.alt || "SchoolFlow school photography";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.className = "sf-showcase-img";
    img.setAttribute("aria-hidden", "true");
    stage.appendChild(img);
    return img;
  });

  // Caption sync for auth frames and campus banners that include <figcaption>
  const figcaption = container.querySelector(":scope > figcaption");
  const capStrong = figcaption?.querySelector("strong") || null;
  const capSpan = figcaption?.querySelector("span") || null;

  // Compact translucent interactive controls (dots + next/pause)
  const controls = document.createElement("div");
  controls.className = "sf-showcase-controls";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Photo gallery controls");

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "sf-showcase-icon-btn";
  prevBtn.setAttribute("aria-label", "Previous photo");
  prevBtn.title = "Previous photo";
  prevBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';

  const dotsWrap = document.createElement("div");
  dotsWrap.className = "sf-showcase-dots";
  const dotBtns = config.slides.map((_, idx) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `sf-showcase-dot${idx === 0 ? " is-active" : ""}`;
    dot.setAttribute("aria-label", `Show photo ${idx + 1} of ${config.slides.length}`);
    dot.setAttribute("aria-pressed", idx === 0 ? "true" : "false");
    dot.addEventListener("click", (e) => {
      e.stopPropagation();
      goTo(idx, { userInitiated: true });
    });
    dotsWrap.appendChild(dot);
    return dot;
  });

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "sf-showcase-icon-btn";
  nextBtn.setAttribute("aria-label", "Next photo");
  nextBtn.title = "Next photo";
  nextBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';

  controls.appendChild(prevBtn);
  controls.appendChild(dotsWrap);
  controls.appendChild(nextBtn);

  let pauseBtn = null;
  let progressTrack = null;
  let progressFill = null;

  if (config.autoplay) {
    pauseBtn = document.createElement("button");
    pauseBtn.type = "button";
    pauseBtn.className = "sf-showcase-icon-btn sf-showcase-pause-btn";
    pauseBtn.setAttribute("aria-label", "Pause slideshow");
    pauseBtn.setAttribute("aria-pressed", "false");
    pauseBtn.title = "Pause slideshow";
    controls.appendChild(pauseBtn);

    progressTrack = document.createElement("div");
    progressTrack.className = "sf-showcase-progress";
    progressTrack.setAttribute("aria-hidden", "true");
    progressFill = document.createElement("span");
    progressFill.className = "sf-showcase-progress-fill";
    progressTrack.appendChild(progressFill);
    container.appendChild(progressTrack);
  }

  container.appendChild(controls);

  let activeIdx = 0;
  let userPaused = false;
  let hoverPaused = false;
  let inViewport = true;
  let timerId = null;

  const updatePauseUi = () => {
    if (!pauseBtn) return;
    const isPaused = userPaused || prefersReducedMotion();
    pauseBtn.setAttribute("aria-pressed", isPaused ? "true" : "false");
    pauseBtn.setAttribute("aria-label", isPaused ? "Resume slideshow" : "Pause slideshow");
    pauseBtn.title = isPaused ? "Resume slideshow" : "Pause slideshow";
    pauseBtn.innerHTML = isPaused
      ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>'
      : '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
    container.classList.toggle("is-paused", isPaused || hoverPaused);
  };

  const restartProgressBar = () => {
    if (!progressFill) return;
    progressFill.classList.remove("is-running");
    // Force reflow only on the tiny 2px progress fill when resetting cycle
    void progressFill.offsetWidth;
    if (config.autoplay && !userPaused && !hoverPaused && !prefersReducedMotion()) {
      progressFill.classList.add("is-running");
    }
  };

  const goTo = (nextIndex, { userInitiated = false } = {}) => {
    const target = stepSlideIndex(nextIndex, 0, slideEls.length);
    if (target === activeIdx) return;

    slideEls.forEach((img, idx) => {
      const active = idx === target;
      img.classList.toggle("is-active", active);
      img.setAttribute("aria-hidden", active ? "false" : "true");
    });
    dotBtns.forEach((dot, idx) => {
      const active = idx === target;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const slideMeta = config.slides[target];
    if (figcaption && slideMeta && (slideMeta.title || slideMeta.subtitle)) {
      figcaption.classList.add("is-updating");
      window.setTimeout(() => {
        if (capStrong && slideMeta.title) capStrong.textContent = slideMeta.title;
        if (capSpan && slideMeta.subtitle) capSpan.textContent = slideMeta.subtitle;
        figcaption.classList.remove("is-updating");
      }, 140);
    }

    activeIdx = target;
    if (config.autoplay) {
      if (userInitiated) scheduleNext();
      restartProgressBar();
    }
  };

  const clearTimer = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };

  const scheduleNext = () => {
    clearTimer();
    if (!config.autoplay || userPaused || hoverPaused || !inViewport || prefersReducedMotion()) return;
    timerId = window.setTimeout(() => {
      if (!container.isConnected) {
        clearTimer();
        return;
      }
      if (isContainerVisible(container) && !userPaused && !hoverPaused && !prefersReducedMotion()) {
        goTo(stepSlideIndex(activeIdx, 1, slideEls.length));
      }
      scheduleNext();
    }, config.intervalMs);
  };

  prevBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    goTo(stepSlideIndex(activeIdx, -1, slideEls.length), { userInitiated: true });
  });

  nextBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true });
  });

  // Calm strips also allow clicking directly on the image to flip cleanly to the next photo
  if (config.mode === "calm") {
    stage.title = "Click to preview next school photo";
    stage.addEventListener("click", () => {
      goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true });
    });
  }

  if (pauseBtn) {
    pauseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      userPaused = !userPaused;
      updatePauseUi();
      if (userPaused) {
        clearTimer();
        progressFill?.classList.remove("is-running");
      } else {
        scheduleNext();
        restartProgressBar();
      }
    });
  }

  if (config.autoplay) {
    const onEnter = () => {
      hoverPaused = true;
      container.classList.add("is-paused");
      clearTimer();
    };
    const onLeave = () => {
      hoverPaused = false;
      updatePauseUi();
      if (!userPaused && !prefersReducedMotion()) {
        scheduleNext();
        restartProgressBar();
      }
    };
    container.addEventListener("mouseenter", onEnter);
    container.addEventListener("mouseleave", onLeave);
    container.addEventListener("focusin", onEnter);
    container.addEventListener("focusout", (e) => {
      if (!container.contains(e.relatedTarget)) onLeave();
    });

    if (typeof IntersectionObserver !== "undefined") {
      const io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          inViewport = Boolean(entry?.isIntersecting);
          if (inViewport) {
            scheduleNext();
            restartProgressBar();
          } else {
            clearTimer();
            progressFill?.classList.remove("is-running");
          }
        },
        { threshold: 0.15 }
      );
      io.observe(container);
    }

    document.addEventListener("visibilitychange", () => {
      if (!container.isConnected) return;
      if (document.visibilityState === "hidden") {
        clearTimer();
        progressFill?.classList.remove("is-running");
      } else if (!userPaused && !hoverPaused && inViewport) {
        scheduleNext();
        restartProgressBar();
      }
    });

    updatePauseUi();
    if (!prefersReducedMotion()) {
      scheduleNext();
      restartProgressBar();
    }
  }

  const controller = {
    goTo,
    next: () => goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true }),
    prev: () => goTo(stepSlideIndex(activeIdx, -1, slideEls.length), { userInitiated: true }),
    getMode: () => config.mode,
    getActiveIndex: () => activeIdx,
  };
  activeControllers.set(container, controller);
  return controller;
}

/**
 * Scans a root element for any eligible photo frames/banners/strips and mounts
 * balanced photo showcases. Safe to call repeatedly.
 */
export function scanPhotoShowcases(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return 0;
  let mounted = 0;
  const targets = root.querySelectorAll(PHOTO_SHOWCASE_SELECTORS);
  for (const el of targets) {
    if (el.dataset.sfShowcaseInit === "1") continue;
    if (mountPhotoShowcase(el)) mounted += 1;
  }
  return mounted;
}

/**
 * Initializes balanced photo showcases across the page and watches for
 * dynamically rendered portal banners (e.g., parent overview & fees heroes).
 */
export function initPhotoShowcases(root = document) {
  if (typeof document === "undefined") return;
  const targetRoot = root || document;
  scanPhotoShowcases(targetRoot);

  const observeTarget = targetRoot === document ? document.body : targetRoot;
  if (!observeTarget || observedRootSet.has(observeTarget) || typeof MutationObserver === "undefined") return;
  observedRootSet.add(observeTarget);

  let rafPending = false;
  const observer = new MutationObserver(() => {
    if (rafPending) return;
    rafPending = true;
    window.requestAnimationFrame(() => {
      rafPending = false;
      scanPhotoShowcases(observeTarget);
    });
  });
  observer.observe(observeTarget, { childList: true, subtree: true });
}
