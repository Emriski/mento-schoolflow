// SchoolFlow Interactive Hero Carousel & Passing-Through Photo Showcase Controller
// - Provides a GPU-composited dual-layer carousel transition for campus & classroom
//   hero photo galleries (and smooth passing-through glides on module photo cards).
// - Decouples outer slide horizontal parallax transitions (.sf-showcase-slide) from
//   inner image Ken Burns drift (.sf-showcase-img) so CSS animations never cancel
//   or snap CSS transitions.
// - Features eager next-slide image preloading/decoding, interactive edge arrows,
//   segmented progress timeline, synchronized caption transitions, keyboard Arrow/Space
//   navigation, touch swipe with live drag feel, hover/focus pause, IntersectionObserver
//   & tab visibility suspension, and full prefers-reduced-motion compliance.

export const SCHOOL_PHOTO_DECKS = Object.freeze({
  "landing-hero": Object.freeze([
    {
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Students in neat school uniforms walking across a sunlit Nigerian school campus courtyard",
      title: "Designed for real school days",
      subtitle: "Mark roll calls offline, print branded report cards, and track fee balances in real time.",
    },
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding smiling students at wooden desks inside a sunlit school classroom",
      title: "Calm, organised classrooms",
      subtitle: "Enter CA & Exam scores once and generate crest-branded term report cards in seconds.",
    },
    {
      src: "/assets/school/school-morning-attendance.jpg",
      alt: "Teacher with a tablet welcoming students in uniform along a sunlit corridor for morning attendance",
      title: "Instant roll call & parent alerts",
      subtitle: "Automatically send parents instant push notifications whenever a student is marked absent.",
    },
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Teacher guiding engaged secondary school students in uniform inside a bright modern classroom",
      title: "Connected teachers, parents & admins",
      subtitle: "Every class roster, student ID badge, and guardian record stays cleanly in sync.",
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
      src: "/assets/school/school-campus-hero.jpg",
      alt: "Students in neat school uniforms walking across a sunlit Nigerian school campus courtyard",
    },
    {
      src: "/assets/school/school-morning-attendance.jpg",
      alt: "Teacher with a tablet welcoming students in uniform along a sunlit corridor for morning attendance",
    },
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Teacher guiding engaged secondary school students in uniform inside a bright modern classroom",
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
    {
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding smiling students at wooden desks inside a sunlit school classroom",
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
      src: "/assets/school/teacher-classroom-lesson.jpg",
      alt: "Teacher guiding smiling students at wooden desks inside a sunlit school classroom",
      title: "Vibrant Classroom Community",
      subtitle: "Focused daily lessons, modern desks, and engaged teacher support across every arm",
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
    {
      src: "/assets/school/african-classroom-community.jpg",
      alt: "Teacher guiding secondary school students in uniform inside a bright modern classroom",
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
 * Pure circular index stepper for carousel navigation.
 */
export function stepSlideIndex(currentIndex, delta, total) {
  const count = Number(total) || 0;
  if (count <= 0) return 0;
  const cur = Number.isFinite(Number(currentIndex)) ? Math.trunc(Number(currentIndex)) : 0;
  const step = Number.isFinite(Number(delta)) ? Math.trunc(Number(delta)) : 1;
  return (((cur + step) % count) + count) % count;
}

/**
 * Resolves showcase mode ("hero" vs "calm" strip), continuous carousel
 * configuration, and curated slide list based on container role & image path.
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
    carouselControls: mode === "hero" ? "hero-carousel" : "compact",
    intervalMs: mode === "hero" ? 5000 : 4200,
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
 * Mounts GPU-composited smooth carousel showcase onto a photo container.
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

  const isHero = config.mode === "hero";
  const seqIndex = globalShowcaseMountSeq++;
  const initialStaggerMs = isHero ? 0 : (seqIndex % 4) * 900;

  container.dataset.sfShowcaseInit = "1";
  container.classList.add(
    "sf-photo-showcase",
    `sf-photo-showcase--${config.mode}`,
    "sf-photo-showcase--glide"
  );
  container.style.setProperty("--sf-showcase-duration", `${config.intervalMs}ms`);

  if (isHero) {
    container.setAttribute("role", "region");
    container.setAttribute("aria-roledescription", "carousel");
    if (!container.getAttribute("aria-label")) {
      container.setAttribute("aria-label", "Campus and classroom photo gallery");
    }
    if (!container.hasAttribute("tabindex")) {
      container.setAttribute("tabindex", "0");
    }
  }

  // Create GPU-accelerated dual-layer stage right where primaryImg sits
  const stage = document.createElement("div");
  stage.className = "sf-showcase-stage";
  stage.title = "Click or swipe to explore campus & classroom photos";
  primaryImg.parentNode.insertBefore(stage, primaryImg);

  const slidePairs = config.slides.map((slide, idx) => {
    const slideWrap = document.createElement("div");
    slideWrap.className = `sf-showcase-slide${idx === 0 ? " is-active" : ""}`;
    slideWrap.setAttribute("aria-hidden", idx === 0 ? "false" : "true");

    let img;
    if (idx === 0) {
      img = primaryImg;
      img.classList.add("sf-showcase-img", "is-active");
    } else {
      img = document.createElement("img");
      img.src = slide.src;
      img.alt = slide.alt || primaryImg.alt || "SchoolFlow school photography";
      img.loading = idx === 1 && isHero ? "eager" : "lazy";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.className = "sf-showcase-img";
    }
    slideWrap.appendChild(img);
    stage.appendChild(slideWrap);
    return { wrap: slideWrap, img };
  });

  const preloadNeighbors = (currentIndex) => {
    const nextIdx = stepSlideIndex(currentIndex, 1, slidePairs.length);
    const prevIdx = stepSlideIndex(currentIndex, -1, slidePairs.length);
    for (const idx of [nextIdx, prevIdx]) {
      const targetImg = slidePairs[idx]?.img;
      if (!targetImg) continue;
      if (targetImg.loading === "lazy") targetImg.loading = "eager";
      if (typeof targetImg.decode === "function") {
        targetImg.decode().catch(() => {});
      }
    }
  };

  // Caption sync for hero, auth frames, and campus banners that include <figcaption>
  const figcaption = container.querySelector(":scope > figcaption");
  const capStrong = figcaption?.querySelector("strong") || null;
  const capSpan = figcaption?.querySelector("span") || null;

  // Hero-only tactile left & right edge carousel arrow buttons
  let edgePrevBtn = null;
  let edgeNextBtn = null;
  if (isHero) {
    edgePrevBtn = document.createElement("button");
    edgePrevBtn.type = "button";
    edgePrevBtn.className = "sf-showcase-edge-btn sf-showcase-edge-btn--prev";
    edgePrevBtn.setAttribute("aria-label", "Previous gallery photo");
    edgePrevBtn.title = "Previous photo";
    edgePrevBtn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';

    edgeNextBtn = document.createElement("button");
    edgeNextBtn.type = "button";
    edgeNextBtn.className = "sf-showcase-edge-btn sf-showcase-edge-btn--next";
    edgeNextBtn.setAttribute("aria-label", "Next gallery photo");
    edgeNextBtn.title = "Next photo";
    edgeNextBtn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';

    container.appendChild(edgePrevBtn);
    container.appendChild(edgeNextBtn);
  }

  // Compact translucent interactive controls (counter/prev, dots, next, pause/resume)
  const controls = document.createElement("div");
  controls.className = "sf-showcase-controls";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Photo gallery controls");

  let counterEl = null;
  if (isHero) {
    counterEl = document.createElement("span");
    counterEl.className = "sf-showcase-counter";
    counterEl.setAttribute("aria-live", "off");
    counterEl.textContent = `1 / ${slidePairs.length}`;
    controls.appendChild(counterEl);
  }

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

  // Segmented timeline for hero carousels; sleek single hairline progress bar for compact cards
  let progressTrack = null;
  let progressFill = null;
  let segmentFills = [];
  if (isHero) {
    progressTrack = document.createElement("div");
    progressTrack.className = "sf-showcase-segments";
    progressTrack.setAttribute("role", "tablist");
    progressTrack.setAttribute("aria-label", "Gallery timeline");
    segmentFills = config.slides.map((slide, idx) => {
      const segBtn = document.createElement("button");
      segBtn.type = "button";
      segBtn.className = `sf-showcase-segment${idx === 0 ? " is-active" : ""}`;
      segBtn.setAttribute("aria-label", slide.title ? `Go to ${slide.title}` : `Go to slide ${idx + 1}`);
      const fill = document.createElement("span");
      fill.className = "sf-showcase-segment-fill";
      segBtn.appendChild(fill);
      segBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const dir = idx < activeIdx ? -1 : 1;
        goTo(idx, { userInitiated: true, direction: dir });
      });
      progressTrack.appendChild(segBtn);
      return { btn: segBtn, fill };
    });
  } else {
    progressTrack = document.createElement("div");
    progressTrack.className = "sf-showcase-progress";
    progressTrack.setAttribute("aria-hidden", "true");
    progressFill = document.createElement("span");
    progressFill.className = "sf-showcase-progress-fill";
    progressTrack.appendChild(progressFill);
  }

  container.appendChild(progressTrack);
  container.appendChild(controls);

  let activeIdx = 0;
  let userPaused = false;
  let hoverPaused = false;
  let inViewport = true;
  let timerId = null;
  let cleanupExitTimer = null;
  let captionTimer = null;
  let transitionToken = 0;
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

  const stopProgressUi = () => {
    if (progressFill) {
      progressFill.classList.remove("is-running");
    }
    if (segmentFills.length) {
      segmentFills.forEach(({ fill }) => fill.classList.remove("is-running"));
    }
  };

  const restartProgressBar = (durationMs = config.intervalMs) => {
    container.style.setProperty("--sf-showcase-duration", `${durationMs}ms`);
    const shouldRun = config.autoplay && !userPaused && !hoverPaused && !prefersReducedMotion();

    if (segmentFills.length) {
      segmentFills.forEach(({ btn, fill }, idx) => {
        btn.classList.toggle("is-complete", idx < activeIdx);
        btn.classList.toggle("is-active", idx === activeIdx);
        fill.classList.remove("is-running");
        if (idx === activeIdx) {
          void fill.offsetWidth;
          if (shouldRun) fill.classList.add("is-running");
        }
      });
      return;
    }

    if (progressFill) {
      progressFill.classList.remove("is-running");
      void progressFill.offsetWidth;
      if (shouldRun) {
        progressFill.classList.add("is-running");
      }
    }
  };

  const resetSlideClasses = (pair) => {
    pair.wrap.classList.remove(
      "is-active",
      "is-entering-right",
      "is-entering-left",
      "is-exiting-left",
      "is-exiting-right"
    );
    pair.img.classList.remove(
      "is-active",
      "is-entering-right",
      "is-entering-left",
      "is-exiting-left",
      "is-exiting-right"
    );
  };

  const goTo = (nextIndex, { userInitiated = false, direction = 1 } = {}) => {
    const target = stepSlideIndex(nextIndex, 0, slidePairs.length);
    if (target === activeIdx) return;

    const myToken = ++transitionToken;
    const prevIdx = activeIdx;
    const prevPair = slidePairs[prevIdx];
    const nextPair = slidePairs[target];
    const reduced = prefersReducedMotion();

    if (cleanupExitTimer !== null) {
      window.clearTimeout(cleanupExitTimer);
      cleanupExitTimer = null;
    }

    // Clear stale transition markers on all unrelated slides
    slidePairs.forEach((pair, idx) => {
      if (idx !== prevIdx && idx !== target) {
        resetSlideClasses(pair);
        pair.wrap.setAttribute("aria-hidden", "true");
      }
    });

    if (reduced) {
      resetSlideClasses(prevPair);
      prevPair.wrap.setAttribute("aria-hidden", "true");
      resetSlideClasses(nextPair);
      nextPair.wrap.classList.add("is-active");
      nextPair.img.classList.add("is-active");
      nextPair.wrap.setAttribute("aria-hidden", "false");
    } else {
      const enterClass = direction >= 0 ? "is-entering-right" : "is-entering-left";
      const exitClass = direction >= 0 ? "is-exiting-left" : "is-exiting-right";

      // Stage incoming slide cleanly off-edge with transitions disabled
      resetSlideClasses(nextPair);
      nextPair.wrap.classList.add(enterClass);
      nextPair.img.classList.add(enterClass);
      nextPair.wrap.setAttribute("aria-hidden", "false");
      // Force initial off-stage layout paint before engaging GPU slide transition
      void nextPair.wrap.offsetWidth;

      const commitGlide = () => {
        if (myToken !== transitionToken) return;
        prevPair.wrap.classList.remove("is-active", "is-entering-right", "is-entering-left");
        prevPair.img.classList.remove("is-active", "is-entering-right", "is-entering-left");
        prevPair.wrap.classList.add(exitClass);
        prevPair.img.classList.add(exitClass);
        prevPair.wrap.setAttribute("aria-hidden", "true");

        nextPair.wrap.classList.remove(enterClass);
        nextPair.img.classList.remove(enterClass);
        nextPair.wrap.classList.add("is-active");
        nextPair.img.classList.add("is-active");

        cleanupExitTimer = window.setTimeout(() => {
          if (myToken !== transitionToken) return;
          prevPair.wrap.classList.remove("is-exiting-left", "is-exiting-right");
          prevPair.img.classList.remove("is-exiting-left", "is-exiting-right");
          cleanupExitTimer = null;
        }, 880);
      };

      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => commitGlide());
      } else {
        commitGlide();
      }
    }

    dotBtns.forEach((dot, idx) => {
      const active = idx === target;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-pressed", active ? "true" : "false");
    });

    if (counterEl) {
      counterEl.textContent = `${target + 1} / ${slidePairs.length}`;
    }

    const slideMeta = config.slides[target];
    if (figcaption && slideMeta && (slideMeta.title || slideMeta.subtitle)) {
      if (captionTimer !== null) {
        window.clearTimeout(captionTimer);
        captionTimer = null;
      }
      figcaption.classList.add("is-updating");
      captionTimer = window.setTimeout(() => {
        if (capStrong && slideMeta.title) capStrong.textContent = slideMeta.title;
        if (capSpan && slideMeta.subtitle) capSpan.textContent = slideMeta.subtitle;
        figcaption.classList.remove("is-updating");
        captionTimer = null;
      }, 170);
    }

    activeIdx = target;
    preloadNeighbors(activeIdx);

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
        goTo(stepSlideIndex(activeIdx, 1, slidePairs.length), { direction: 1 });
      }
      scheduleNext(config.intervalMs);
    }, delay);
  };

  const handlePrev = (e) => {
    if (e) e.stopPropagation();
    goTo(stepSlideIndex(activeIdx, -1, slidePairs.length), { userInitiated: true, direction: -1 });
  };
  const handleNext = (e) => {
    if (e) e.stopPropagation();
    goTo(stepSlideIndex(activeIdx, 1, slidePairs.length), { userInitiated: true, direction: 1 });
  };

  prevBtn.addEventListener("click", handlePrev);
  nextBtn.addEventListener("click", handleNext);
  if (edgePrevBtn) edgePrevBtn.addEventListener("click", handlePrev);
  if (edgeNextBtn) edgeNextBtn.addEventListener("click", handleNext);

  // Keyboard carousel navigation on focused hero galleries
  if (isHero) {
    container.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === " " && e.target === container) {
        e.preventDefault();
        pauseBtn.click();
      }
    });
  }

  // Click anywhere on the photo stage to smoothly glide to the next photo
  let didSwipe = false;
  stage.addEventListener("click", () => {
    if (didSwipe) {
      didSwipe = false;
      return;
    }
    handleNext();
  });

  // Touch swipe with subtle live drag feedback for mobile users
  let touchStartX = null;
  let touchStartY = null;
  let isHorizontalSwipe = false;
  stage.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      isHorizontalSwipe = false;
    },
    { passive: true }
  );
  stage.addEventListener(
    "touchmove",
    (e) => {
      if (touchStartX === null || e.touches.length !== 1 || prefersReducedMotion()) return;
      const dx = e.touches[0].clientX - touchStartX;
      const dy = e.touches[0].clientY - touchStartY;
      if (!isHorizontalSwipe && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        isHorizontalSwipe = true;
      }
      if (isHorizontalSwipe) {
        const clamped = Math.max(-72, Math.min(72, dx * 0.45));
        const activeWrap = slidePairs[activeIdx]?.wrap;
        if (activeWrap) {
          activeWrap.style.transition = "none";
          activeWrap.style.transform = `translate3d(${clamped}px, 0, 0)`;
        }
      }
    },
    { passive: true }
  );
  stage.addEventListener(
    "touchend",
    (e) => {
      const activeWrap = slidePairs[activeIdx]?.wrap;
      if (activeWrap) {
        activeWrap.style.transition = "";
        activeWrap.style.transform = "";
      }
      if (touchStartX === null || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      isHorizontalSwipe = false;
      if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        didSwipe = true;
        if (dx < 0) handleNext();
        else handlePrev();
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
      stopProgressUi();
    } else {
      scheduleNext(config.intervalMs);
      restartProgressBar(config.intervalMs);
    }
  });

  const onEnter = () => {
    hoverPaused = true;
    container.classList.add("is-paused");
    clearTimer();
    stopProgressUi();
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
          preloadNeighbors(activeIdx);
          scheduleNext();
          restartProgressBar(config.intervalMs);
        } else {
          clearTimer();
          stopProgressUi();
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
      stopProgressUi();
    } else if (!userPaused && !hoverPaused && inViewport) {
      scheduleNext(config.intervalMs);
      restartProgressBar(config.intervalMs);
    }
  });

  preloadNeighbors(0);
  updatePauseUi();
  if (!prefersReducedMotion()) {
    const firstDelay = config.intervalMs + initialStaggerMs;
    scheduleNext(firstDelay);
    restartProgressBar(firstDelay);
  }

  const controller = {
    goTo,
    next: () => goTo(stepSlideIndex(activeIdx, 1, slidePairs.length), { userInitiated: true, direction: 1 }),
    prev: () => goTo(stepSlideIndex(activeIdx, -1, slidePairs.length), { userInitiated: true, direction: -1 }),
    getMode: () => config.mode,
    getActiveIndex: () => activeIdx,
    getSlideCount: () => slidePairs.length,
  };
  activeControllers.set(container, controller);
  return controller;
}

/**
 * Scans a root element for any eligible photo frames/banners/strips/cards and mounts
 * smooth carousel / passing-through animated photo showcases. Safe to call repeatedly.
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
 * Initializes smooth photo carousels across the page and watches for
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
