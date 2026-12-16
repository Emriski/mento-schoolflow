// SchoolFlow Interactive Passing-Through Photo Showcase Controller
// - Animates ALL image areas across the landing page, staff portal, parent portal,
//   and online admissions page so curated school photos smoothly glide / pass through
//   continuously while in view.
// - Features directional slide-glide transitions, gentle continuous drift, staggered
//   wave timing across adjacent cards, touch swipe, click-to-advance, pause-on-hover/focus,
//   off-screen & hidden-tab suspension, and full prefers-reduced-motion compliance.

export const SCHOOL_PHOTO_DECKS = Object.freeze({
  "landing-hero": Object.freeze([
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Students in neat school uniforms walking across a sunlit Nigerian school campus courtyard",
      title: "Designed for real school days",
      subtitle: "Mark roll calls offline, print branded report cards, and track fee balances in real time.",
    },
    {
      src: "/assets/school/school-morning-attendance.jpg",
      alt: "Teacher with a tablet welcoming students in uniform along a sunlit corridor for morning attendance",
      title: "Instant roll call & parent alerts",
      subtitle: "Automatically notify parents by SMS or push notification whenever a student is marked absent.",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding smiling students at wooden desks inside a sunlit school classroom",
      title: "Effortless CA/Exam broadsheets",
      subtitle: "Enter subject scores once and generate crest-branded term report cards in seconds.",
    },
    {
      src: "/assets/school/parent-family-welcome.jpg",
      alt: "Smiling parents helping their cheerful children in crisp school uniforms get ready for school",
      title: "100% free Parent Portal",
      subtitle: "Parents follow attendance, grades, homework, and fee receipts for every child at zero cost.",
    },
  ]),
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

const SOURCE_TO_DECK = Object.freeze({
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
  ".sf-hero-media",
  ".sf-cap-media",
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
 * Resolves showcase mode ("hero" vs "calm" strip), continuous passing-through
 * autoplay configuration, and curated slide list based on container role & image path.
 */
export function resolveShowcaseConfig({ className = "", explicitDeck = "", explicitMode = "", primarySrc = "" } = {}) {
  const cls = String(className || "");
  const fileName = String(primarySrc || "").split("?")[0].split("/").pop() || "";

  let deckKey = explicitDeck && SCHOOL_PHOTO_DECKS[explicitDeck] ? explicitDeck : "";
  let mode = explicitMode === "hero" || explicitMode === "calm" ? explicitMode : "";

  if (!deckKey) {
    if (cls.includes("sf-hero-media")) deckKey = "landing-hero";
    else if (cls.includes("sf-auth-photo-frame--parent")) deckKey = "parent-auth";
    else if (cls.includes("sf-auth-photo-frame")) deckKey = "staff-auth";
    else if (cls.includes("sf-portal-banner-media")) deckKey = "staff-banner";
    else if (cls.includes("sf-parent-hero-media")) deckKey = "parent-hero";
    else if (cls.includes("sf-campus-photo-banner")) deckKey = "parent-campus";
    else if (cls.includes("sf-apply-hero-photo")) deckKey = "apply-hero";
    else if (cls.includes("sf-fees-hero-photo") || cls.includes("sf-staff-fees-intro-media")) deckKey = "fees";
    else if (cls.includes("sf-public-link-thumb")) deckKey = "admissions";
    else deckKey = SOURCE_TO_DECK[fileName] || "classes";
  }

  if (!mode) {
    const isHero =
      cls.includes("sf-hero-media") ||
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
    autoplay: true,
    transitionStyle: "glide",
    intervalMs: mode === "hero" ? 4800 : 4200,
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
let globalShowcaseMountSeq = 0;

/**
 * Mounts continuous passing-through photo glide showcase onto a photo container.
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

  const seqIndex = globalShowcaseMountSeq++;
  const initialStaggerMs = (seqIndex % 4) * 900;

  container.dataset.sfShowcaseInit = "1";
  container.classList.add(
    "sf-photo-showcase",
    `sf-photo-showcase--${config.mode}`,
    "sf-photo-showcase--glide"
  );
  container.style.setProperty("--sf-showcase-duration", `${config.intervalMs}ms`);

  // Create GPU-accelerated stage right where primaryImg sits
  const stage = document.createElement("div");
  stage.className = "sf-showcase-stage";
  stage.title = "Click or swipe to cycle school photos";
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

  // Caption sync for hero, auth frames, and campus banners that include <figcaption>
  const figcaption = container.querySelector(":scope > figcaption");
  const capStrong = figcaption?.querySelector("strong") || null;
  const capSpan = figcaption?.querySelector("span") || null;

  // Compact translucent interactive controls (prev, dots, next, pause/resume)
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
      const dir = idx < activeIdx ? -1 : 1;
      goTo(idx, { userInitiated: true, direction: dir });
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

  const pauseBtn = document.createElement("button");
  pauseBtn.type = "button";
  pauseBtn.className = "sf-showcase-icon-btn sf-showcase-pause-btn";
  pauseBtn.setAttribute("aria-label", "Pause slideshow");
  pauseBtn.setAttribute("aria-pressed", "false");
  pauseBtn.title = "Pause slideshow";

  controls.appendChild(prevBtn);
  controls.appendChild(dotsWrap);
  controls.appendChild(nextBtn);
  controls.appendChild(pauseBtn);

  const progressTrack = document.createElement("div");
  progressTrack.className = "sf-showcase-progress";
  progressTrack.setAttribute("aria-hidden", "true");
  const progressFill = document.createElement("span");
  progressFill.className = "sf-showcase-progress-fill";
  progressTrack.appendChild(progressFill);

  container.appendChild(progressTrack);
  container.appendChild(controls);

  let activeIdx = 0;
  let userPaused = false;
  let hoverPaused = false;
  let inViewport = true;
  let timerId = null;
  let cleanupExitTimer = null;
  let hasScheduledFirst = false;

  const updatePauseUi = () => {
    const isPaused = userPaused || prefersReducedMotion();
    pauseBtn.setAttribute("aria-pressed", isPaused ? "true" : "false");
    pauseBtn.setAttribute("aria-label", isPaused ? "Resume slideshow" : "Pause slideshow");
    pauseBtn.title = isPaused ? "Resume slideshow" : "Pause slideshow";
    pauseBtn.innerHTML = isPaused
      ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>'
      : '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
    container.classList.toggle("is-paused", isPaused || hoverPaused);
  };

  const restartProgressBar = (durationMs = config.intervalMs) => {
    container.style.setProperty("--sf-showcase-duration", `${durationMs}ms`);
    progressFill.classList.remove("is-running");
    void progressFill.offsetWidth;
    if (config.autoplay && !userPaused && !hoverPaused && !prefersReducedMotion()) {
      progressFill.classList.add("is-running");
    }
  };

  const goTo = (nextIndex, { userInitiated = false, direction = 1 } = {}) => {
    const target = stepSlideIndex(nextIndex, 0, slideEls.length);
    if (target === activeIdx) return;

    const prevIdx = activeIdx;
    const prevEl = slideEls[prevIdx];
    const nextEl = slideEls[target];
    const reduced = prefersReducedMotion();

    if (cleanupExitTimer !== null) {
      window.clearTimeout(cleanupExitTimer);
      cleanupExitTimer = null;
    }

    // Clear stale transition markers on all slides
    slideEls.forEach((img, idx) => {
      if (idx !== prevIdx && idx !== target) {
        img.classList.remove(
          "is-active",
          "is-entering-right",
          "is-entering-left",
          "is-exiting-left",
          "is-exiting-right"
        );
        img.setAttribute("aria-hidden", "true");
      }
    });

    if (reduced) {
      prevEl.classList.remove("is-active");
      prevEl.setAttribute("aria-hidden", "true");
      nextEl.classList.add("is-active");
      nextEl.setAttribute("aria-hidden", "false");
    } else {
      const enterClass = direction >= 0 ? "is-entering-right" : "is-entering-left";
      const exitClass = direction >= 0 ? "is-exiting-left" : "is-exiting-right";

      // Stage incoming image off to the side without transition, then glide into viewport
      nextEl.classList.remove("is-active", "is-exiting-left", "is-exiting-right", "is-entering-right", "is-entering-left");
      nextEl.classList.add(enterClass);
      nextEl.setAttribute("aria-hidden", "false");
      void nextEl.offsetWidth;

      prevEl.classList.remove("is-active", "is-entering-right", "is-entering-left");
      prevEl.classList.add(exitClass);
      prevEl.setAttribute("aria-hidden", "true");

      nextEl.classList.remove(enterClass);
      nextEl.classList.add("is-active");

      cleanupExitTimer = window.setTimeout(() => {
        prevEl.classList.remove("is-exiting-left", "is-exiting-right");
        cleanupExitTimer = null;
      }, 820);
    }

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
      }, 150);
    }

    activeIdx = target;
    if (config.autoplay) {
      if (userInitiated) scheduleNext();
      restartProgressBar(config.intervalMs);
    }
  };

  const clearTimer = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };

  const scheduleNext = (overrideDelayMs = null) => {
    clearTimer();
    if (!config.autoplay || userPaused || hoverPaused || !inViewport || prefersReducedMotion()) return;
    const delay =
      overrideDelayMs !== null
        ? overrideDelayMs
        : !hasScheduledFirst
          ? config.intervalMs + initialStaggerMs
          : config.intervalMs;
    hasScheduledFirst = true;
    timerId = window.setTimeout(() => {
      if (!container.isConnected) {
        clearTimer();
        return;
      }
      if (isContainerVisible(container) && !userPaused && !hoverPaused && !prefersReducedMotion()) {
        goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { direction: 1 });
      }
      scheduleNext(config.intervalMs);
    }, delay);
  };

  prevBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    goTo(stepSlideIndex(activeIdx, -1, slideEls.length), { userInitiated: true, direction: -1 });
  });

  nextBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true, direction: 1 });
  });

  // Click anywhere on the photo stage to smoothly glide to the next photo
  stage.addEventListener("click", () => {
    goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true, direction: 1 });
  });

  // Touch swipe support for mobile users
  let touchStartX = null;
  let touchStartY = null;
  stage.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  stage.addEventListener(
    "touchend",
    (e) => {
      if (touchStartX === null || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0) goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true, direction: 1 });
        else goTo(stepSlideIndex(activeIdx, -1, slideEls.length), { userInitiated: true, direction: -1 });
      }
    },
    { passive: true }
  );

  pauseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    userPaused = !userPaused;
    updatePauseUi();
    if (userPaused) {
      clearTimer();
      progressFill.classList.remove("is-running");
    } else {
      scheduleNext(config.intervalMs);
      restartProgressBar(config.intervalMs);
    }
  });

  const onEnter = () => {
    hoverPaused = true;
    container.classList.add("is-paused");
    clearTimer();
    progressFill.classList.remove("is-running");
  };
  const onLeave = () => {
    hoverPaused = false;
    updatePauseUi();
    if (!userPaused && !prefersReducedMotion()) {
      scheduleNext(config.intervalMs);
      restartProgressBar(config.intervalMs);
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
          restartProgressBar(config.intervalMs);
        } else {
          clearTimer();
          progressFill.classList.remove("is-running");
        }
      },
      { threshold: 0.1 }
    );
    io.observe(container);
  }

  document.addEventListener("visibilitychange", () => {
    if (!container.isConnected) return;
    if (document.visibilityState === "hidden") {
      clearTimer();
      progressFill.classList.remove("is-running");
    } else if (!userPaused && !hoverPaused && inViewport) {
      scheduleNext(config.intervalMs);
      restartProgressBar(config.intervalMs);
    }
  });

  updatePauseUi();
  if (!prefersReducedMotion()) {
    const firstDelay = config.intervalMs + initialStaggerMs;
    scheduleNext(firstDelay);
    restartProgressBar(firstDelay);
  }

  const controller = {
    goTo,
    next: () => goTo(stepSlideIndex(activeIdx, 1, slideEls.length), { userInitiated: true, direction: 1 }),
    prev: () => goTo(stepSlideIndex(activeIdx, -1, slideEls.length), { userInitiated: true, direction: -1 }),
    getMode: () => config.mode,
    getActiveIndex: () => activeIdx,
  };
  activeControllers.set(container, controller);
  return controller;
}

/**
 * Scans a root element for any eligible photo frames/banners/strips/cards and mounts
 * passing-through animated photo showcases. Safe to call repeatedly.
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
 * Initializes passing-through photo showcases across the page and watches for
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
