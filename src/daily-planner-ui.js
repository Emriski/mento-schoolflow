// SchoolFlow Daily Planner UI Component
// Preach My Gospel-inspired daily planner for Student, Staff, and Parent portals.
// Features:
// - Structured half-hour time-block schedule (06:00–22:00) with click-to-schedule slots
// - Quick add bar for both timed blocks and flexible checklist tasks
// - Customizable color-coded activity categories (always paired with explicit text labels)
// - Automatic daily routine presets (Breakfast, Lunch, Dinner, Breaks, Prep, Evening Review)
// - Daily Focus, Top Goals, and Evening Reflection journal
// - Strict role-based school overlays (Students only see their class timetable, assignments,
//   assessments, due dates, and relevant announcements — never staff-only blocks)

import {
  PLANNER_COLOR_SWATCHES,
  buildWeekDateKeys,
  detectScheduleOverlaps,
  formatDurationMinutes,
  formatPlannerDateHeading,
  formatTimeDisplay,
  getDefaultCategoriesForRole,
  getDefaultPresetsForRole,
  minutesToTime,
  normalizePlannerPortal,
  sanitizeCategoryList,
  sanitizeDailyGoals,
  sanitizeHexColor,
  sanitizePresetList,
  shiftDateKey,
  sortTimeBlocks,
  timeToMinutes,
  toLocalDateKey,
} from "./daily-planner-utils.js";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

const PORTAL_COPY = {
  student: {
    heading: "Daily Planner",
    subtitle: "Plan your study rhythm around your class timetable, assignments, assessments, and meals.",
    focusPlaceholder: "e.g., Finish Mathematics worksheet and review Biology Chapter 4",
    reflectionPlaceholder: "What did I learn today? What should I prepare earlier tomorrow?",
    schoolItemsTitle: "Assignments, Assessments & Notices",
    scheduleActionLabel: "Schedule Study",
  },
  parent: {
    heading: "Family Daily Planner",
    subtitle: "Coordinate family meals, school runs, homework check-ins, and upcoming school dates.",
    focusPlaceholder: "e.g., Review science project progress and prepare uniforms for tomorrow",
    reflectionPlaceholder: "How did today's family and school routine go? Any reminders for tomorrow?",
    schoolItemsTitle: "Children's Deadlines & School Notices",
    scheduleActionLabel: "Schedule Check-in",
  },
  staff: {
    heading: "Daily Planner",
    subtitle: "Structure lessons, staff priorities, briefings, meals, and evening planning in one calm view.",
    focusPlaceholder: "e.g., Finalize term quiz scripts and follow up on class attendance",
    reflectionPlaceholder: "Key wins from today and priorities to carry into tomorrow's plan...",
    schoolItemsTitle: "Class Deadlines & School Notices",
    scheduleActionLabel: "Schedule Prep",
  },
};

export function mountDailyPlanner({
  containerEl,
  portal = "staff",
  getRole = () => portal,
  getSchoolId = () => "",
  getUserId = () => "",
  getAccessToken = async () => "",
  getSelectedChildId = () => "",
  getFallbackOverlays = null,
  onToast = null,
} = {}) {
  const scope = normalizePlannerPortal(portal);
  const copy = PORTAL_COPY[scope] || PORTAL_COPY.staff;

  let activeDate = toLocalDateKey();
  let loading = false;
  let errorText = "";
  let savingJournal = false;
  let categoryFilter = "all";
  let storageMode = "supabase";

  let preferences = {
    portal_role: scope,
    auto_apply_presets: true,
    day_start_hour: 6,
    day_end_hour: 22,
    categories: getDefaultCategoriesForRole(scope),
    presets: getDefaultPresetsForRole(scope),
  };

  let dayState = {
    plan_date: activeDate,
    daily_focus: "",
    goals: [],
    reflection: "",
    presets_applied: false,
  };

  let blocks = [];
  let overlays = {
    scheduledSchoolBlocks: [],
    assignments: [],
    assessments: [],
    dueItems: [],
    announcements: [],
  };

  let blockModalState = null; // { mode: 'create'|'edit', draft: {...} }
  let customizeModalOpen = false;
  let customizeTab = "categories"; // 'categories' | 'presets'
  let customizeDraft = null;
  let quickAddMode = "timed"; // 'timed' | 'task'
  let quickAddColor = "";
  let quickAddCategory = "";
  let activeSchoolIdentity = "";

  function notify(msg, type = "info") {
    if (typeof onToast === "function") {
      onToast(msg, { type, title: copy.heading });
    }
  }

  function currentRole() {
    return String(getRole?.() || scope).trim().toLowerCase() || scope;
  }

  function currentIdentity() {
    const sid = String(getSchoolId?.() || "").trim();
    const uid = String(getUserId?.() || "").trim();
    return sid && uid ? `${sid}::${uid}` : "";
  }

  function getCategoryMap() {
    const map = new Map();
    for (const c of preferences.categories || []) {
      map.set(c.key, c);
    }
    return map;
  }

  function resolveCategoryLabel(catKey, fallbackLabel = "") {
    if (fallbackLabel) return fallbackLabel;
    const found = getCategoryMap().get(catKey);
    return found ? found.label : catKey ? catKey.replace(/[_-]+/g, " ") : "Activity";
  }

  function ensureQuickAddDefaults() {
    const cats = preferences.categories || getDefaultCategoriesForRole(scope, currentRole());
    if (!quickAddCategory || !cats.some((c) => c.key === quickAddCategory)) {
      quickAddCategory = cats[0]?.key || "study";
    }
    if (!quickAddColor) {
      const cat = cats.find((c) => c.key === quickAddCategory);
      quickAddColor = cat?.color || "#2563eb";
    }
  }

  async function apiRequest(method, { date = activeDate, body = null } = {}) {
    const token = await getAccessToken?.();
    const schoolId = String(getSchoolId?.() || "").trim();
    if (!token || !schoolId) {
      throw new Error("Sign in to your school workspace to load your Daily Planner.");
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      "x-schoolflow-school-id": schoolId,
      "x-schoolflow-portal": scope,
      Accept: "application/json",
    };
    if (body) headers["Content-Type"] = "application/json";

    const params = new URLSearchParams();
    if (date) params.set("date", date);
    if (scope === "parent") {
      const childId = String(getSelectedChildId?.() || "").trim();
      if (childId && childId !== "all") params.set("childId", childId);
    }
    const endpoint = `/api/daily-planner${params.toString() ? `?${params.toString()}` : ""}`;
    const res = await fetch(endpoint, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Daily Planner request failed (${res.status}).`);
    }
    return data;
  }

  function mergeClientFallbackOverlays(serverOverlays) {
    if (typeof getFallbackOverlays !== "function") return serverOverlays;
    try {
      const local = getFallbackOverlays(activeDate);
      if (!local) return serverOverlays;
      const merged = { ...serverOverlays };
      if (!merged.scheduledSchoolBlocks?.length && local.scheduledSchoolBlocks?.length) {
        merged.scheduledSchoolBlocks = local.scheduledSchoolBlocks;
      }
      if (!merged.dueItems?.length && local.dueItems?.length) {
        merged.dueItems = local.dueItems;
        merged.assignments = local.assignments || local.dueItems.filter((i) => i.source_ref_type === "homework");
        merged.assessments = local.assessments || local.dueItems.filter((i) => i.source_ref_type === "assessment");
      }
      if (!merged.announcements?.length && local.announcements?.length) {
        merged.announcements = local.announcements;
      }
      return merged;
    } catch {
      return serverOverlays;
    }
  }

  async function loadDate(nextDate = activeDate, { silent = false } = {}) {
    activeDate = nextDate || toLocalDateKey();
    const idNow = currentIdentity();
    if (!idNow) return;
    activeSchoolIdentity = idNow;

    if (!silent) {
      loading = true;
      errorText = "";
      render();
    }

    try {
      const data = await apiRequest("GET", { date: activeDate });
      if (currentIdentity() !== idNow) return;
      storageMode = data.storageMode || "supabase";
      preferences = {
        portal_role: data.preferences?.portal_role || currentRole(),
        auto_apply_presets: data.preferences?.auto_apply_presets !== false,
        day_start_hour: Number(data.preferences?.day_start_hour) || 6,
        day_end_hour: Number(data.preferences?.day_end_hour) || 22,
        categories: sanitizeCategoryList(data.preferences?.categories, scope, currentRole()),
        presets: sanitizePresetList(data.preferences?.presets, scope, currentRole()),
      };
      dayState = {
        plan_date: activeDate,
        daily_focus: String(data.day?.daily_focus || ""),
        goals: sanitizeDailyGoals(data.day?.goals),
        reflection: String(data.day?.reflection || ""),
        presets_applied: Boolean(data.day?.presets_applied),
      };
      blocks = sortTimeBlocks(Array.isArray(data.blocks) ? data.blocks : []);
      overlays = mergeClientFallbackOverlays(
        data.overlays || {
          scheduledSchoolBlocks: [],
          assignments: [],
          assessments: [],
          dueItems: [],
          announcements: [],
        }
      );
      ensureQuickAddDefaults();
      errorText = "";
    } catch (err) {
      errorText = err?.message || "Could not load Daily Planner right now.";
    } finally {
      loading = false;
      render();
    }
  }

  async function createBlock(draft) {
    const res = await apiRequest("POST", {
      date: activeDate,
      body: {
        action: "create_block",
        ...draft,
        plan_date: draft.plan_date || activeDate,
      },
    });
    if (res?.block) {
      blocks = sortTimeBlocks([...blocks, res.block]);
      render();
      notify(`Added "${res.block.title}" to your planner.`, "success");
    }
  }

  async function updateBlock(blockId, draft) {
    const res = await apiRequest("PATCH", {
      date: activeDate,
      body: {
        action: "update_block",
        id: blockId,
        ...draft,
        plan_date: draft.plan_date || activeDate,
      },
    });
    if (res?.block) {
      blocks = sortTimeBlocks(blocks.map((b) => (b.id === blockId ? res.block : b)));
      render();
      notify(`Updated "${res.block.title}".`, "success");
    }
  }

  async function toggleBlockComplete(blockId) {
    const target = blocks.find((b) => b.id === blockId);
    if (!target) return;
    const nextDone = !target.is_completed;
    // Optimistic UI update
    blocks = blocks.map((b) => (b.id === blockId ? { ...b, is_completed: nextDone } : b));
    render();
    try {
      const res = await apiRequest("PATCH", {
        date: activeDate,
        body: { action: "toggle_complete", id: blockId, is_completed: nextDone },
      });
      if (res?.block) {
        blocks = sortTimeBlocks(blocks.map((b) => (b.id === blockId ? res.block : b)));
        render();
      }
    } catch (err) {
      blocks = blocks.map((b) => (b.id === blockId ? { ...b, is_completed: !nextDone } : b));
      render();
      notify(err?.message || "Could not update task status.", "error");
    }
  }

  async function deleteBlock(blockId) {
    const target = blocks.find((b) => b.id === blockId);
    if (!target) return;
    const prev = blocks;
    blocks = blocks.filter((b) => b.id !== blockId);
    render();
    try {
      await apiRequest("DELETE", {
        date: activeDate,
        body: { action: "delete_block", id: blockId },
      });
      notify(`Removed "${target.title}".`, "info");
    } catch (err) {
      blocks = prev;
      render();
      notify(err?.message || "Could not delete activity.", "error");
    }
  }

  async function saveDayJournal({ silent = false } = {}) {
    savingJournal = true;
    try {
      const res = await apiRequest("POST", {
        date: activeDate,
        body: {
          action: "save_day_journal",
          plan_date: activeDate,
          daily_focus: dayState.daily_focus,
          goals: dayState.goals,
          reflection: dayState.reflection,
          presets_applied: dayState.presets_applied,
        },
      });
      if (res?.day) {
        dayState = {
          plan_date: activeDate,
          daily_focus: String(res.day.daily_focus || ""),
          goals: sanitizeDailyGoals(res.day.goals),
          reflection: String(res.day.reflection || ""),
          presets_applied: Boolean(res.day.presets_applied),
        };
      }
      if (!silent) notify("Daily focus, goals, and reflection saved.", "success");
    } catch (err) {
      notify(err?.message || "Could not save daily journal.", "error");
    } finally {
      savingJournal = false;
      render();
    }
  }

  async function applyDailyRoutinePresets() {
    try {
      const res = await apiRequest("POST", {
        date: activeDate,
        body: { action: "apply_presets", plan_date: activeDate },
      });
      if (Array.isArray(res?.blocks)) {
        blocks = sortTimeBlocks(res.blocks);
      }
      dayState.presets_applied = true;
      render();
      const added = Number(res?.addedCount);
      if (Number.isFinite(added) && added === 0) {
        notify("All enabled daily routine presets are already on today's schedule.", "info");
      } else {
        notify("Daily routine presets applied to your schedule.", "success");
      }
    } catch (err) {
      notify(err?.message || "Could not apply routine presets.", "error");
    }
  }

  async function savePreferences(nextPrefs) {
    try {
      const res = await apiRequest("POST", {
        date: activeDate,
        body: { action: "save_preferences", ...nextPrefs },
      });
      if (res?.preferences) {
        preferences = {
          portal_role: res.preferences.portal_role || currentRole(),
          auto_apply_presets: res.preferences.auto_apply_presets !== false,
          day_start_hour: Number(res.preferences.day_start_hour) || 6,
          day_end_hour: Number(res.preferences.day_end_hour) || 22,
          categories: sanitizeCategoryList(res.preferences.categories, scope, currentRole()),
          presets: sanitizePresetList(res.preferences.presets, scope, currentRole()),
        };
      }
      customizeModalOpen = false;
      customizeDraft = null;
      ensureQuickAddDefaults();
      render();
      notify("Planner categories, colors, and routine presets saved.", "success");
    } catch (err) {
      notify(err?.message || "Could not save planner settings.", "error");
    }
  }

  function openBlockModal(mode, initial = {}) {
    ensureQuickAddDefaults();
    const cats = preferences.categories || [];
    const defaultCat = cats.find((c) => c.key === initial.category_key) || cats[0] || { key: "study", color: "#2563eb" };
    blockModalState = {
      mode,
      id: initial.id || "",
      draft: {
        title: initial.title || "",
        plan_date: initial.plan_date || activeDate,
        isTimed: initial.isTimed !== undefined ? Boolean(initial.isTimed) : Boolean(initial.start_time || mode === "create"),
        start_time: initial.start_time || "09:00",
        end_time: initial.end_time || "10:00",
        category_key: initial.category_key || defaultCat.key,
        color_hex: sanitizeHexColor(initial.color_hex, defaultCat.color),
        priority: initial.priority || "normal",
        notes: initial.notes || "",
        block_kind: initial.block_kind || (initial.source_ref_type ? "linked_school_item" : "custom"),
        source_ref_type: initial.source_ref_type || null,
        source_ref_id: initial.source_ref_id || null,
      },
    };
    render();
  }

  function openCustomizeModal(tab = "categories") {
    customizeTab = tab;
    customizeDraft = {
      auto_apply_presets: preferences.auto_apply_presets !== false,
      day_start_hour: Number(preferences.day_start_hour) || 6,
      day_end_hour: Number(preferences.day_end_hour) || 22,
      categories: (preferences.categories || []).map((c) => ({ ...c })),
      presets: (preferences.presets || []).map((p) => ({ ...p })),
    };
    customizeModalOpen = true;
    render();
  }

  function computeSummaryMetrics() {
    const schoolTimed = Array.isArray(overlays.scheduledSchoolBlocks) ? overlays.scheduledSchoolBlocks : [];
    const personalTimed = blocks.filter((b) => b.start_time && b.end_time);
    const allTimed = [...schoolTimed, ...personalTimed];

    let totalMinutes = 0;
    for (const b of allTimed) {
      const s = timeToMinutes(b.start_time);
      const e = timeToMinutes(b.end_time);
      if (s !== null && e !== null && e > s) totalMinutes += e - s;
    }

    const totalCheckable = blocks.length + (dayState.goals || []).length;
    const completedCheckable =
      blocks.filter((b) => b.is_completed).length + (dayState.goals || []).filter((g) => g.done).length;

    const dueTodayCount = (overlays.dueItems || []).filter((i) => i.is_due_today).length;
    const overdueCount = (overlays.dueItems || []).filter((i) => i.is_overdue).length;
    const overlaps = detectScheduleOverlaps(allTimed);

    return {
      plannedHoursText: `${(totalMinutes / 60).toFixed(totalMinutes % 60 === 0 ? 0 : 1)}h planned`,
      completedText: `${completedCheckable}/${totalCheckable} done`,
      schoolEventsCount: schoolTimed.length,
      dueTodayCount,
      overdueCount,
      overlapCount: overlaps.size,
      overlaps,
    };
  }

  function renderScheduleGrid(summary) {
    const startHour = Math.max(4, Math.min(9, Number(preferences.day_start_hour) || 6));
    const endHour = Math.max(18, Math.min(23, Number(preferences.day_end_hour) || 22));
    const totalHours = endHour - startHour + 1;
    const pxPerHour = 66;
    const totalHeight = totalHours * pxPerHour;
    const startMins = startHour * 60;
    const endMins = (endHour + 1) * 60;

    const schoolBlocks = (overlays.scheduledSchoolBlocks || []).map((b) => ({
      ...b,
      _isSchoolOverlay: true,
    }));
    const personalTimed = blocks
      .filter((b) => b.start_time && b.end_time)
      .map((b) => ({
        ...b,
        _isSchoolOverlay: false,
      }));

    let combined = sortTimeBlocks([...schoolBlocks, ...personalTimed]);
    if (categoryFilter === "school") {
      combined = combined.filter((b) => b._isSchoolOverlay);
    } else if (categoryFilter === "personal") {
      combined = combined.filter((b) => !b._isSchoolOverlay);
    } else if (categoryFilter !== "all") {
      combined = combined.filter((b) => b.category_key === categoryFilter);
    }

    // Simple greedy column layout so overlapping time blocks sit side-by-side cleanly without clipping
    const positioned = [];
    const activeColumns = [];
    for (const block of combined) {
      const s = timeToMinutes(block.start_time);
      const e = timeToMinutes(block.end_time);
      if (s === null || e === null || e <= s) continue;
      // Release finished columns
      for (let i = activeColumns.length - 1; i >= 0; i -= 1) {
        if (activeColumns[i].end <= s) activeColumns.splice(i, 1);
      }
      const usedCols = new Set(activeColumns.map((c) => c.col));
      let col = 0;
      while (usedCols.has(col)) col += 1;
      const entry = { block, start: s, end: e, col, colCount: 1 };
      activeColumns.push(entry);
      positioned.push(entry);
    }
    // Compute max simultaneous columns per overlapping cluster
    for (const item of positioned) {
      let maxCol = item.col;
      for (const other of positioned) {
        if (other.start < item.end && item.start < other.end) {
          if (other.col > maxCol) maxCol = other.col;
        }
      }
      item.colCount = Math.min(3, maxCol + 1);
    }

    const hourRowsHtml = Array.from({ length: totalHours }, (_, idx) => {
      const hr = startHour + idx;
      const timeStr = `${String(hr).padStart(2, "0")}:00`;
      const endTimeStr = `${String(Math.min(23, hr + 1)).padStart(2, "0")}:00`;
      const label = formatTimeDisplay(timeStr);
      const top = idx * pxPerHour;
      return `
        <div class="sf-dp-hour-row" style="top:${top}px;height:${pxPerHour}px">
          <div class="sf-dp-hour-label">${esc(label)}</div>
          <button
            type="button"
            class="sf-dp-hour-slot"
            data-dp-slot-start="${esc(timeStr)}"
            data-dp-slot-end="${esc(endTimeStr)}"
            aria-label="Schedule activity at ${esc(label)}"
            title="Click to add a block at ${esc(label)}"
          >
            <span class="sf-dp-hour-halfline" aria-hidden="true"></span>
          </button>
        </div>
      `;
    }).join("");

    // Current time hairline when viewing today
    let nowLineHtml = "";
    if (activeDate === toLocalDateKey()) {
      const now = new Date();
      const nowMins = now.getHours() * 60 + now.getMinutes();
      if (nowMins >= startMins && nowMins <= endMins) {
        const nowTop = ((nowMins - startMins) / 60) * pxPerHour;
        nowLineHtml = `<div class="sf-dp-now-line" style="top:${nowTop.toFixed(1)}px" aria-hidden="true"><span class="sf-dp-now-time">${esc(
          formatTimeDisplay(minutesToTime(nowMins))
        )}</span></div>`;
      }
    }

    const blocksHtml = positioned
      .map(({ block, start, end, col, colCount }) => {
        const clampedStart = Math.max(startMins, Math.min(endMins - 15, start));
        const clampedEnd = Math.max(clampedStart + 25, Math.min(endMins, end));
        const top = ((clampedStart - startMins) / 60) * pxPerHour;
        const height = Math.max(38, ((clampedEnd - clampedStart) / 60) * pxPerHour - 3);
        const widthPct = 100 / colCount;
        const leftPct = Math.min(col, colCount - 1) * widthPct;
        const safeColor = sanitizeHexColor(block.color_hex, "#2563eb");
        const catLabel = resolveCategoryLabel(block.category_key, block.category_label);
        const durLabel = formatDurationMinutes(block.start_time, block.end_time);
        const isOverlap = summary.overlaps.has(String(block.id));
        const isCompact = height < 56;
        const kindLabel = block._isSchoolOverlay
          ? catLabel
          : block.block_kind === "preset"
            ? `${catLabel} · Routine`
            : catLabel;

        return `
          <article
            class="sf-dp-block${block.is_completed ? " is-done" : ""}${block._isSchoolOverlay ? " is-school" : ""}${isCompact ? " is-compact" : ""}"
            style="--dp-color:${safeColor};top:${top.toFixed(1)}px;height:${height.toFixed(1)}px;left:calc(${leftPct.toFixed(2)}% + 2px);width:calc(${widthPct.toFixed(2)}% - 6px);"
            data-dp-block-id="${esc(block.id)}"
          >
            <div class="sf-dp-block-head">
              ${
                block._isSchoolOverlay
                  ? `<span class="sf-dp-color-dot" style="background:${safeColor}" aria-hidden="true"></span>`
                  : `<button type="button" class="sf-dp-check-btn${block.is_completed ? " is-checked" : ""}" data-dp-toggle="${esc(
                      block.id
                    )}" aria-label="${block.is_completed ? "Mark incomplete" : "Mark complete"}" aria-pressed="${
                      block.is_completed ? "true" : "false"
                    }">${block.is_completed ? "✓" : ""}</button>`
              }
              <div class="sf-dp-block-title-wrap">
                <strong class="sf-dp-block-title">${esc(block.title)}</strong>
                <div class="sf-dp-block-meta">
                  <span>${esc(formatTimeDisplay(block.start_time))} – ${esc(formatTimeDisplay(block.end_time))}</span>
                  ${durLabel ? `<span aria-hidden="true">·</span><span>${esc(durLabel)}</span>` : ""}
                  <span aria-hidden="true">·</span>
                  <span>${esc(kindLabel)}</span>
                  ${isOverlap ? `<span aria-hidden="true">·</span><span class="sf-dp-overlap-flag">Overlap</span>` : ""}
                </div>
              </div>
              ${
                block._isSchoolOverlay
                  ? `<span class="sf-dp-readonly-tag">School</span>`
                  : `<div class="sf-dp-block-actions">
                      <button type="button" class="sf-dp-icon-btn" data-dp-edit="${esc(block.id)}" aria-label="Edit ${esc(block.title)}" title="Edit">Edit</button>
                      <button type="button" class="sf-dp-icon-btn is-danger" data-dp-delete="${esc(block.id)}" aria-label="Delete ${esc(block.title)}" title="Remove">×</button>
                    </div>`
              }
            </div>
            ${
              !isCompact && block.notes
                ? `<p class="sf-dp-block-notes">${esc(block.notes)}</p>`
                : ""
            }
          </article>
        `;
      })
      .join("");

    return `
      <div class="sf-dp-timeline-wrap">
        <div class="sf-dp-timeline-canvas" style="height:${totalHeight}px">
          ${hourRowsHtml}
          <div class="sf-dp-blocks-layer">
            ${nowLineHtml}
            ${blocksHtml}
          </div>
        </div>
        ${
          !positioned.length
            ? `<div class="sf-dp-empty-inline">
                <p>No time blocks scheduled for this view yet. Click any time slot above, use Quick Add, or apply your daily routine presets.</p>
                <button type="button" class="secondary btn-sm" data-dp-action="apply-presets">Apply Daily Routine</button>
              </div>`
            : ""
        }
      </div>
    `;
  }

  function renderRightPanel() {
    ensureQuickAddDefaults();
    const cats = preferences.categories || [];
    const flexibleTasks = blocks.filter((b) => !b.start_time || !b.end_time);
    const dueItems = Array.isArray(overlays.dueItems) ? overlays.dueItems : [];
    const announcements = Array.isArray(overlays.announcements) ? overlays.announcements : [];

    const goalsHtml = (dayState.goals || []).length
      ? dayState.goals
          .map(
            (g, idx) => `
          <li class="sf-dp-goal-row${g.done ? " is-done" : ""}">
            <button type="button" class="sf-dp-check-btn${g.done ? " is-checked" : ""}" data-dp-goal-toggle="${idx}" aria-label="Toggle goal ${idx + 1}" aria-pressed="${
              g.done ? "true" : "false"
            }">${g.done ? "✓" : ""}</button>
            <span class="sf-dp-goal-text">${esc(g.text)}</span>
            <button type="button" class="sf-dp-icon-btn is-danger" data-dp-goal-remove="${idx}" aria-label="Remove goal">×</button>
          </li>
        `
          )
          .join("")
      : `<li class="sf-dp-muted-line">Set up to 3–5 clear daily goals to anchor your schedule.</li>`;

    const tasksHtml = flexibleTasks.length
      ? flexibleTasks
          .map((t) => {
            const safeColor = sanitizeHexColor(t.color_hex, "#2563eb");
            return `
              <li class="sf-dp-task-row${t.is_completed ? " is-done" : ""}">
                <button type="button" class="sf-dp-check-btn${t.is_completed ? " is-checked" : ""}" data-dp-toggle="${esc(
                  t.id
                )}" aria-pressed="${t.is_completed ? "true" : "false"}" aria-label="Toggle task">${
                  t.is_completed ? "✓" : ""
                }</button>
                <div class="sf-dp-task-body">
                  <span class="sf-dp-task-title">${esc(t.title)}</span>
                  <span class="sf-dp-task-meta">
                    <span class="sf-dp-color-dot" style="background:${safeColor}" aria-hidden="true"></span>
                    ${esc(resolveCategoryLabel(t.category_key))}
                    ${t.priority === "high" ? " · High priority" : ""}
                  </span>
                </div>
                <div class="sf-dp-task-actions">
                  <button type="button" class="sf-dp-icon-btn" data-dp-edit="${esc(t.id)}" title="Schedule or edit">Schedule</button>
                  <button type="button" class="sf-dp-icon-btn is-danger" data-dp-delete="${esc(t.id)}" aria-label="Delete task">×</button>
                </div>
              </li>
            `;
          })
          .join("")
      : `<li class="sf-dp-muted-line">No flexible tasks yet. Add one above without a fixed time slot.</li>`;

    const dueItemsHtml = dueItems.length
      ? dueItems
          .slice(0, 8)
          .map((item) => {
            const safeColor = sanitizeHexColor(item.color_hex, "#4338ca");
            const dueLabel = item.due_date
              ? item.is_due_today
                ? "Due today"
                : item.is_overdue
                  ? `Overdue (${item.due_date})`
                  : `Due ${item.due_date}`
              : "No due date";
            return `
              <li class="sf-dp-school-item">
                <div class="sf-dp-school-item-main">
                  <div class="sf-dp-school-item-head">
                    <span class="sf-dp-color-dot" style="background:${safeColor}" aria-hidden="true"></span>
                    <strong>${esc(item.title)}</strong>
                  </div>
                  <div class="sf-dp-school-item-meta">
                    <span>${esc(item.category_label || "Assignment")}</span>
                    ${item.subject ? `<span aria-hidden="true">·</span><span>${esc(item.subject)}</span>` : ""}
                    <span aria-hidden="true">·</span>
                    <span class="${item.is_overdue ? "is-urgent" : ""}">${esc(dueLabel)}</span>
                    ${
                      scope === "student" && item.status
                        ? `<span aria-hidden="true">·</span><span>${esc(item.status)}</span>`
                        : ""
                    }
                  </div>
                </div>
                <button
                  type="button"
                  class="secondary btn-sm sf-dp-schedule-btn"
                  data-dp-schedule-item="${esc(item.id)}"
                >${esc(copy.scheduleActionLabel)}</button>
              </li>
            `;
          })
          .join("")
      : `<li class="sf-dp-muted-line">No pending assignments or assessments for your active scope.</li>`;

    const announcementsHtml = announcements.length
      ? announcements
          .slice(0, 4)
          .map(
            (ann) => `
          <li class="sf-dp-notice-row">
            <strong>${esc(ann.title)}</strong>
            ${ann.body ? `<p>${esc(ann.body.slice(0, 160))}${ann.body.length > 160 ? "…" : ""}</p>` : ""}
          </li>
        `
          )
          .join("")
      : `<li class="sf-dp-muted-line">No active school announcements for you right now.</li>`;

    return `
      <aside class="sf-dp-sidebar" aria-label="Daily focus, goals, quick add, and school items">
        <!-- Quick Add -->
        <section class="sf-dp-side-section">
          <div class="sf-dp-side-head">
            <h3>Quick Add</h3>
            <div class="sf-dp-seg" role="group" aria-label="Quick add mode">
              <button type="button" class="${quickAddMode === "timed" ? "active" : ""}" data-dp-quick-mode="timed">Time Block</button>
              <button type="button" class="${quickAddMode === "task" ? "active" : ""}" data-dp-quick-mode="task">Task Only</button>
            </div>
          </div>
          <form class="sf-dp-quick-form" data-dp-form="quick-add">
            <input
              type="text"
              name="title"
              maxlength="160"
              required
              placeholder="${quickAddMode === "timed" ? "Add activity (e.g., Revise Algebra)" : "Add flexible task for today"}"
              aria-label="Activity title"
            />
            ${
              quickAddMode === "timed"
                ? `<div class="sf-dp-time-pair">
                    <label>
                      <span>Start</span>
                      <input type="time" name="start_time" value="15:00" required />
                    </label>
                    <label>
                      <span>End</span>
                      <input type="time" name="end_time" value="16:00" required />
                    </label>
                  </div>`
                : ""
            }
            <div class="sf-dp-quick-row">
              <select name="category_key" aria-label="Activity category">
                ${cats
                  .map(
                    (c) =>
                      `<option value="${esc(c.key)}" ${c.key === quickAddCategory ? "selected" : ""}>${esc(
                        c.label
                      )}</option>`
                  )
                  .join("")}
              </select>
              <div class="sf-dp-swatches" role="radiogroup" aria-label="Activity color">
                ${PLANNER_COLOR_SWATCHES.slice(0, 6)
                  .map(
                    (sw) => `
                  <button
                    type="button"
                    class="sf-dp-swatch${quickAddColor.toLowerCase() === sw.hex ? " is-selected" : ""}"
                    style="background:${sw.hex}"
                    data-dp-quick-color="${sw.hex}"
                    aria-label="${esc(sw.name)} color"
                    title="${esc(sw.name)}"
                  ></button>
                `
                  )
                  .join("")}
              </div>
              <button type="submit" class="btn-sm">Add</button>
            </div>
          </form>
        </section>

        <!-- Preach My Gospel: Daily Focus & Top Goals -->
        <section class="sf-dp-side-section">
          <div class="sf-dp-side-head">
            <h3>Daily Focus &amp; Goals</h3>
            <button type="button" class="secondary btn-sm" data-dp-action="save-journal" ${
              savingJournal ? "disabled" : ""
            }>${savingJournal ? "Saving…" : "Save"}</button>
          </div>
          <label class="sf-dp-field-label">
            <span>Main focus for this day</span>
            <input
              type="text"
              maxlength="220"
              value="${esc(dayState.daily_focus)}"
              placeholder="${esc(copy.focusPlaceholder)}"
              data-dp-input="daily-focus"
            />
          </label>
          <ul class="sf-dp-goals-list">${goalsHtml}</ul>
          ${
            (dayState.goals || []).length < 5
              ? `<form class="sf-dp-goal-add" data-dp-form="add-goal">
                  <input type="text" name="goal_text" maxlength="180" placeholder="Add a daily goal and press Enter" aria-label="New daily goal" />
                  <button type="submit" class="secondary btn-sm">Add Goal</button>
                </form>`
              : ""
          }
        </section>

        <!-- Flexible Checklist Tasks -->
        <section class="sf-dp-side-section">
          <div class="sf-dp-side-head">
            <h3>Unscheduled Tasks</h3>
            <span class="sf-dp-count-text">${flexibleTasks.filter((t) => t.is_completed).length}/${flexibleTasks.length}</span>
          </div>
          <ul class="sf-dp-tasks-list">${tasksHtml}</ul>
        </section>

        <!-- Role-Scoped School Items (Assignments, Assessments, Due Dates, Announcements) -->
        <section class="sf-dp-side-section">
          <div class="sf-dp-side-head">
            <h3>${esc(copy.schoolItemsTitle)}</h3>
            <span class="sf-dp-count-text">${dueItems.length} item${dueItems.length === 1 ? "" : "s"}</span>
          </div>
          <ul class="sf-dp-school-list">${dueItemsHtml}</ul>
          <div class="sf-dp-subdivider">
            <h4>Relevant Announcements</h4>
            <ul class="sf-dp-notices-list">${announcementsHtml}</ul>
          </div>
        </section>

        <!-- Evening Review & Reflection -->
        <section class="sf-dp-side-section">
          <div class="sf-dp-side-head">
            <h3>Evening Review &amp; Reflection</h3>
            <button type="button" class="secondary btn-sm" data-dp-action="save-journal" ${
              savingJournal ? "disabled" : ""
            }>Save Note</button>
          </div>
          <textarea
            rows="3"
            maxlength="2000"
            placeholder="${esc(copy.reflectionPlaceholder)}"
            data-dp-input="reflection"
            aria-label="Evening review and reflection"
          >${esc(dayState.reflection)}</textarea>
        </section>
      </aside>
    `;
  }

  function renderBlockModal() {
    if (!blockModalState) return "";
    const { mode, draft, id } = blockModalState;
    const cats = preferences.categories || [];
    return `
      <div class="sf-dp-modal-backdrop" data-dp-modal-close="block">
        <div class="sf-dp-modal" role="dialog" aria-modal="true" aria-labelledby="sfDpBlockModalTitle">
          <div class="sf-dp-modal-head">
            <h3 id="sfDpBlockModalTitle">${mode === "edit" ? "Edit Planner Activity" : "Schedule Activity"}</h3>
            <button type="button" class="sf-dp-icon-btn" data-dp-modal-close="block" aria-label="Close modal">×</button>
          </div>
          <form class="sf-dp-modal-form" data-dp-form="block-modal">
            <label class="sf-dp-field-label">
              <span>Activity title</span>
              <input type="text" name="title" maxlength="160" required value="${esc(draft.title)}" placeholder="e.g., Personal Scripture & Study / Lesson Prep" />
            </label>
            <div class="sf-dp-modal-row">
              <label class="sf-dp-field-label">
                <span>Date</span>
                <input type="date" name="plan_date" required value="${esc(draft.plan_date)}" />
              </label>
              <label class="sf-dp-field-label">
                <span>Priority</span>
                <select name="priority">
                  <option value="low" ${draft.priority === "low" ? "selected" : ""}>Low</option>
                  <option value="normal" ${draft.priority === "normal" ? "selected" : ""}>Normal</option>
                  <option value="high" ${draft.priority === "high" ? "selected" : ""}>High</option>
                </select>
              </label>
            </div>
            <label class="sf-dp-checkbox-line">
              <input type="checkbox" name="is_timed" ${draft.isTimed ? "checked" : ""} data-dp-modal-toggle-timed />
              <span>Schedule in a specific time block</span>
            </label>
            ${
              draft.isTimed
                ? `<div class="sf-dp-modal-row">
                    <label class="sf-dp-field-label">
                      <span>Start time</span>
                      <input type="time" name="start_time" required value="${esc(draft.start_time)}" />
                    </label>
                    <label class="sf-dp-field-label">
                      <span>End time</span>
                      <input type="time" name="end_time" required value="${esc(draft.end_time)}" />
                    </label>
                  </div>`
                : ""
            }
            <div class="sf-dp-modal-row">
              <label class="sf-dp-field-label">
                <span>Category</span>
                <select name="category_key" data-dp-modal-category>
                  ${cats
                    .map(
                      (c) =>
                        `<option value="${esc(c.key)}" ${c.key === draft.category_key ? "selected" : ""}>${esc(
                          c.label
                        )}</option>`
                    )
                    .join("")}
                </select>
              </label>
              <label class="sf-dp-field-label">
                <span>Custom color</span>
                <div class="sf-dp-color-picker-row">
                  <input type="color" name="color_hex" value="${esc(sanitizeHexColor(draft.color_hex, "#2563eb"))}" aria-label="Custom activity color" />
                  <div class="sf-dp-swatches">
                    ${PLANNER_COLOR_SWATCHES.map(
                      (sw) =>
                        `<button type="button" class="sf-dp-swatch${
                          draft.color_hex.toLowerCase() === sw.hex ? " is-selected" : ""
                        }" style="background:${sw.hex}" data-dp-modal-color="${sw.hex}" title="${esc(
                          sw.name
                        )}" aria-label="${esc(sw.name)}"></button>`
                    ).join("")}
                  </div>
                </div>
              </label>
            </div>
            <label class="sf-dp-field-label">
              <span>Notes &amp; preparation steps</span>
              <textarea name="notes" rows="3" maxlength="1000" placeholder="Optional details, pages to read, or reminders">${esc(
                draft.notes
              )}</textarea>
            </label>
            <div class="sf-dp-modal-foot">
              ${
                mode === "edit" && id
                  ? `<button type="button" class="secondary is-danger-btn" data-dp-modal-delete="${esc(id)}">Delete</button>`
                  : `<span></span>`
              }
              <div class="sf-dp-modal-foot-right">
                <button type="button" class="secondary" data-dp-modal-close="block">Cancel</button>
                <button type="submit">${mode === "edit" ? "Save Changes" : "Add to Planner"}</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function renderCustomizeModal() {
    if (!customizeModalOpen || !customizeDraft) return "";
    const catsHtml = (customizeDraft.categories || [])
      .map(
        (cat, idx) => `
      <div class="sf-dp-custom-row">
        <input type="color" value="${esc(sanitizeHexColor(cat.color, "#2563eb"))}" data-dp-pref-cat-color="${idx}" aria-label="Color for ${esc(cat.label)}" />
        <input type="text" maxlength="48" value="${esc(cat.label)}" data-dp-pref-cat-label="${idx}" aria-label="Category name" />
        ${
          customizeDraft.categories.length > 1
            ? `<button type="button" class="sf-dp-icon-btn is-danger" data-dp-pref-cat-del="${idx}" aria-label="Remove category">×</button>`
            : ""
        }
      </div>
    `
      )
      .join("");

    const presetsHtml = (customizeDraft.presets || [])
      .map(
        (preset, idx) => `
      <div class="sf-dp-preset-row">
        <label class="sf-dp-preset-toggle">
          <input type="checkbox" ${preset.enabled ? "checked" : ""} data-dp-pref-preset-enabled="${idx}" />
          <input type="text" maxlength="120" value="${esc(preset.title)}" data-dp-pref-preset-title="${idx}" aria-label="Preset title" />
        </label>
        <div class="sf-dp-preset-controls">
          <input type="time" value="${esc(preset.start_time)}" data-dp-pref-preset-start="${idx}" aria-label="Preset start time" />
          <span>to</span>
          <input type="time" value="${esc(preset.end_time)}" data-dp-pref-preset-end="${idx}" aria-label="Preset end time" />
          <input type="color" value="${esc(sanitizeHexColor(preset.color_hex, "#b45309"))}" data-dp-pref-preset-color="${idx}" aria-label="Preset color" />
        </div>
      </div>
    `
      )
      .join("");

    return `
      <div class="sf-dp-modal-backdrop" data-dp-modal-close="customize">
        <div class="sf-dp-modal sf-dp-modal--wide" role="dialog" aria-modal="true" aria-labelledby="sfDpCustomizeTitle">
          <div class="sf-dp-modal-head">
            <h3 id="sfDpCustomizeTitle">Customize Colors &amp; Automatic Daily Presets</h3>
            <button type="button" class="sf-dp-icon-btn" data-dp-modal-close="customize" aria-label="Close modal">×</button>
          </div>
          <div class="sf-dp-modal-tabs" role="tablist">
            <button type="button" role="tab" class="${customizeTab === "categories" ? "active" : ""}" data-dp-pref-tab="categories">Activity Colors &amp; Categories</button>
            <button type="button" role="tab" class="${customizeTab === "presets" ? "active" : ""}" data-dp-pref-tab="presets">Automatic Routine Presets</button>
          </div>
          <div class="sf-dp-modal-body">
            ${
              customizeTab === "categories"
                ? `<p class="sf-dp-muted-line">Personalize activity labels and colors for your planner. Colors are always paired with clear text labels.</p>
                   <div class="sf-dp-custom-list">${catsHtml}</div>
                   <button type="button" class="secondary btn-sm" data-dp-pref-add-cat>+ Add Custom Category</button>
                   <div class="sf-dp-modal-row" style="margin-top:14px">
                     <label class="sf-dp-field-label">
                       <span>Day starts at (hour)</span>
                       <select data-dp-pref-start-hour>
                         ${[5, 6, 7, 8]
                           .map(
                             (h) =>
                               `<option value="${h}" ${Number(customizeDraft.day_start_hour) === h ? "selected" : ""}>${esc(
                                 formatTimeDisplay(`${String(h).padStart(2, "0")}:00`)
                               )}</option>`
                           )
                           .join("")}
                       </select>
                     </label>
                     <label class="sf-dp-field-label">
                       <span>Day ends at (hour)</span>
                       <select data-dp-pref-end-hour>
                         ${[20, 21, 22, 23]
                           .map(
                             (h) =>
                               `<option value="${h}" ${Number(customizeDraft.day_end_hour) === h ? "selected" : ""}>${esc(
                                 formatTimeDisplay(`${String(h).padStart(2, "0")}:00`)
                               )}</option>`
                           )
                           .join("")}
                       </select>
                     </label>
                   </div>`
                : `<label class="sf-dp-checkbox-line">
                     <input type="checkbox" ${customizeDraft.auto_apply_presets ? "checked" : ""} data-dp-pref-auto-apply />
                     <span>Automatically populate enabled routine blocks (breakfast, lunch, dinner, breaks) when opening a new day</span>
                   </label>
                   <div class="sf-dp-presets-list">${presetsHtml}</div>`
            }
          </div>
          <div class="sf-dp-modal-foot">
            <button type="button" class="secondary" data-dp-pref-reset>Restore Role Defaults</button>
            <div class="sf-dp-modal-foot-right">
              <button type="button" class="secondary" data-dp-modal-close="customize">Cancel</button>
              <button type="button" data-dp-pref-save>Save Preferences</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    if (!containerEl) return;
    const summary = computeSummaryMetrics();
    const weekDays = buildWeekDateKeys(activeDate);
    const todayKey = toLocalDateKey();
    const cats = preferences.categories || [];

    const filterBtnsHtml = `
      <div class="sf-dp-filter-bar" role="group" aria-label="Filter schedule items">
        <button type="button" class="${categoryFilter === "all" ? "active" : ""}" data-dp-filter="all">All</button>
        <button type="button" class="${categoryFilter === "school" ? "active" : ""}" data-dp-filter="school">School Schedule</button>
        <button type="button" class="${categoryFilter === "personal" ? "active" : ""}" data-dp-filter="personal">My Blocks</button>
        ${cats
          .map(
            (c) => `
          <button type="button" class="${categoryFilter === c.key ? "active" : ""}" data-dp-filter="${esc(c.key)}">
            <span class="sf-dp-color-dot" style="background:${sanitizeHexColor(c.color)}" aria-hidden="true"></span>
            ${esc(c.label)}
          </button>
        `
          )
          .join("")}
      </div>
    `;

    containerEl.innerHTML = `
      <div class="sf-dp-shell" data-dp-portal="${esc(scope)}">
        <header class="sf-dp-header">
          <div class="sf-dp-header-title">
            <h2>${esc(copy.heading)}</h2>
            <p class="sf-dp-subtitle">${esc(copy.subtitle)}</p>
          </div>
          <div class="sf-dp-header-actions">
            <button type="button" class="secondary btn-sm" data-dp-action="apply-presets">Apply Routine</button>
            <button type="button" class="secondary btn-sm" data-dp-action="customize">Colors &amp; Presets</button>
            <button type="button" class="btn-sm" data-dp-action="new-block">+ New Block</button>
          </div>
        </header>

        <div class="sf-dp-date-bar">
          <div class="sf-dp-date-nav">
            <button type="button" class="secondary btn-sm" data-dp-date-shift="-1" aria-label="Previous day">← Prev</button>
            <button type="button" class="secondary btn-sm" data-dp-date-today>Today</button>
            <button type="button" class="secondary btn-sm" data-dp-date-shift="1" aria-label="Next day">Next →</button>
            <strong class="sf-dp-date-heading">${esc(formatPlannerDateHeading(activeDate))}</strong>
          </div>
          <div class="sf-dp-metrics-line" aria-live="polite">
            <span>${esc(summary.plannedHoursText)}</span>
            <span aria-hidden="true">·</span>
            <span>${esc(summary.completedText)}</span>
            <span aria-hidden="true">·</span>
            <span>${summary.schoolEventsCount} school period${summary.schoolEventsCount === 1 ? "" : "s"}</span>
            ${
              summary.dueTodayCount
                ? `<span aria-hidden="true">·</span><span class="is-accent">${summary.dueTodayCount} due today</span>`
                : ""
            }
            ${
              summary.overdueCount
                ? `<span aria-hidden="true">·</span><span class="is-urgent">${summary.overdueCount} overdue</span>`
                : ""
            }
          </div>
        </div>

        <div class="sf-dp-week-strip" role="tablist" aria-label="Week days">
          ${weekDays
            .map(
              (d) => `
            <button
              type="button"
              role="tab"
              aria-selected="${d.dateKey === activeDate ? "true" : "false"}"
              class="sf-dp-week-day${d.dateKey === activeDate ? " is-active" : ""}${
                d.dateKey === todayKey ? " is-today" : ""
              }"
              data-dp-select-date="${esc(d.dateKey)}"
            >
              <span class="sf-dp-week-short">${esc(d.dayShort)}</span>
              <span class="sf-dp-week-num">${esc(String(d.dayNum))}</span>
            </button>
          `
            )
            .join("")}
        </div>

        ${errorText ? `<div class="sf-dp-error-banner" role="alert">${esc(errorText)}</div>` : ""}

        ${
          loading
            ? `<div class="sf-dp-loading" role="status">Loading your schedule for ${esc(
                formatPlannerDateHeading(activeDate)
              )}…</div>`
            : `<div class="sf-dp-spread">
                <div class="sf-dp-main-col">
                  ${filterBtnsHtml}
                  ${renderScheduleGrid(summary)}
                </div>
                ${renderRightPanel()}
              </div>`
        }

        ${renderBlockModal()}
        ${renderCustomizeModal()}
      </div>
    `;
  }

  // Event delegation on containerEl
  function onClick(event) {
    const target = event.target;
    if (!target || !containerEl.contains(target)) return;

    const shiftBtn = target.closest("[data-dp-date-shift]");
    if (shiftBtn) {
      loadDate(shiftDateKey(activeDate, Number(shiftBtn.dataset.dpDateShift || 0)));
      return;
    }
    if (target.closest("[data-dp-date-today]")) {
      loadDate(toLocalDateKey());
      return;
    }
    const selectDateBtn = target.closest("[data-dp-select-date]");
    if (selectDateBtn) {
      loadDate(selectDateBtn.dataset.dpSelectDate);
      return;
    }
    const filterBtn = target.closest("[data-dp-filter]");
    if (filterBtn) {
      categoryFilter = filterBtn.dataset.dpFilter || "all";
      render();
      return;
    }
    const quickModeBtn = target.closest("[data-dp-quick-mode]");
    if (quickModeBtn) {
      quickAddMode = quickModeBtn.dataset.dpQuickMode === "task" ? "task" : "timed";
      render();
      return;
    }
    const quickColorBtn = target.closest("[data-dp-quick-color]");
    if (quickColorBtn) {
      quickAddColor = sanitizeHexColor(quickColorBtn.dataset.dpQuickColor, "#2563eb");
      render();
      return;
    }
    const actionBtn = target.closest("[data-dp-action]");
    if (actionBtn) {
      const act = actionBtn.dataset.dpAction;
      if (act === "new-block") openBlockModal("create");
      else if (act === "apply-presets") applyDailyRoutinePresets();
      else if (act === "customize") openCustomizeModal("categories");
      else if (act === "save-journal") saveDayJournal();
      return;
    }
    const slotBtn = target.closest("[data-dp-slot-start]");
    if (slotBtn) {
      openBlockModal("create", {
        isTimed: true,
        start_time: slotBtn.dataset.dpSlotStart,
        end_time: slotBtn.dataset.dpSlotEnd,
      });
      return;
    }
    const toggleBtn = target.closest("[data-dp-toggle]");
    if (toggleBtn) {
      toggleBlockComplete(toggleBtn.dataset.dpToggle);
      return;
    }
    const editBtn = target.closest("[data-dp-edit]");
    if (editBtn) {
      const existing = blocks.find((b) => b.id === editBtn.dataset.dpEdit);
      if (existing) {
        openBlockModal("edit", {
          ...existing,
          isTimed: Boolean(existing.start_time && existing.end_time),
        });
      }
      return;
    }
    const deleteBtn = target.closest("[data-dp-delete]");
    if (deleteBtn) {
      deleteBlock(deleteBtn.dataset.dpDelete);
      return;
    }
    const scheduleItemBtn = target.closest("[data-dp-schedule-item]");
    if (scheduleItemBtn) {
      const itemId = scheduleItemBtn.dataset.dpScheduleItem;
      const item = (overlays.dueItems || []).find((i) => String(i.id) === String(itemId));
      if (item) {
        const prefix = scope === "parent" ? "Check-in" : scope === "student" ? "Study" : "Prep";
        openBlockModal("create", {
          title: `${prefix}: ${item.title}`,
          isTimed: true,
          start_time: "16:30",
          end_time: "17:30",
          category_key: scope === "student" ? "assignment" : scope === "parent" ? "homework_support" : "prep",
          color_hex: item.color_hex || "#4338ca",
          priority: item.is_due_today || item.is_overdue ? "high" : "normal",
          notes: [item.subject, item.due_date ? `Due ${item.due_date}` : "", item.instructions]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 400),
          block_kind: "linked_school_item",
          source_ref_type: item.source_ref_type,
          source_ref_id: String(item.id),
        });
      }
      return;
    }
    const goalToggleBtn = target.closest("[data-dp-goal-toggle]");
    if (goalToggleBtn) {
      const idx = Number(goalToggleBtn.dataset.dpGoalToggle);
      if (dayState.goals[idx]) {
        dayState.goals[idx].done = !dayState.goals[idx].done;
        render();
        saveDayJournal({ silent: true });
      }
      return;
    }
    const goalRemoveBtn = target.closest("[data-dp-goal-remove]");
    if (goalRemoveBtn) {
      const idx = Number(goalRemoveBtn.dataset.dpGoalRemove);
      dayState.goals = dayState.goals.filter((_, i) => i !== idx);
      render();
      saveDayJournal({ silent: true });
      return;
    }

    // Modal controls
    const closeModal = target.closest("[data-dp-modal-close]");
    if (closeModal && (target === closeModal || !target.closest(".sf-dp-modal") || closeModal.tagName === "BUTTON")) {
      const which = closeModal.dataset.dpModalClose;
      if (which === "block") blockModalState = null;
      if (which === "customize") {
        customizeModalOpen = false;
        customizeDraft = null;
      }
      render();
      return;
    }
    const modalColorBtn = target.closest("[data-dp-modal-color]");
    if (modalColorBtn && blockModalState) {
      blockModalState.draft.color_hex = sanitizeHexColor(modalColorBtn.dataset.dpModalColor, "#2563eb");
      render();
      return;
    }
    const modalDeleteBtn = target.closest("[data-dp-modal-delete]");
    if (modalDeleteBtn && blockModalState) {
      const id = modalDeleteBtn.dataset.dpModalDelete;
      blockModalState = null;
      deleteBlock(id);
      return;
    }
    const prefTabBtn = target.closest("[data-dp-pref-tab]");
    if (prefTabBtn) {
      customizeTab = prefTabBtn.dataset.dpPrefTab === "presets" ? "presets" : "categories";
      render();
      return;
    }
    if (target.closest("[data-dp-pref-add-cat]") && customizeDraft) {
      const nextNum = customizeDraft.categories.length + 1;
      const swatch = PLANNER_COLOR_SWATCHES[nextNum % PLANNER_COLOR_SWATCHES.length];
      customizeDraft.categories.push({
        key: `custom_${Date.now().toString(36).slice(-4)}_${nextNum}`,
        label: `Custom Activity ${nextNum}`,
        color: swatch.hex,
      });
      render();
      return;
    }
    const delCatBtn = target.closest("[data-dp-pref-cat-del]");
    if (delCatBtn && customizeDraft) {
      const idx = Number(delCatBtn.dataset.dpPrefCatDel);
      customizeDraft.categories = customizeDraft.categories.filter((_, i) => i !== idx);
      render();
      return;
    }
    if (target.closest("[data-dp-pref-reset]") && customizeDraft) {
      customizeDraft.categories = getDefaultCategoriesForRole(scope, currentRole());
      customizeDraft.presets = getDefaultPresetsForRole(scope, currentRole());
      customizeDraft.auto_apply_presets = true;
      customizeDraft.day_start_hour = 6;
      customizeDraft.day_end_hour = 22;
      render();
      return;
    }
    if (target.closest("[data-dp-pref-save]") && customizeDraft) {
      savePreferences(customizeDraft);
      return;
    }
  }

  function onInput(event) {
    const target = event.target;
    if (!target || !containerEl.contains(target)) return;

    if (target.dataset?.dpInput === "daily-focus") {
      dayState.daily_focus = target.value;
      return;
    }
    if (target.dataset?.dpInput === "reflection") {
      dayState.reflection = target.value;
      return;
    }
    if (target.hasAttribute("data-dp-modal-toggle-timed") && blockModalState) {
      blockModalState.draft.isTimed = Boolean(target.checked);
      render();
      return;
    }
    if (target.hasAttribute("data-dp-modal-category") && blockModalState) {
      blockModalState.draft.category_key = target.value;
      const matched = (preferences.categories || []).find((c) => c.key === target.value);
      if (matched) blockModalState.draft.color_hex = matched.color;
      render();
      return;
    }
    if (target.name === "category_key" && target.closest('[data-dp-form="quick-add"]')) {
      quickAddCategory = target.value;
      const matched = (preferences.categories || []).find((c) => c.key === target.value);
      if (matched) {
        quickAddColor = matched.color;
        render();
      }
      return;
    }

    // Customize modal bindings
    if (!customizeDraft) return;
    if (target.dataset?.dpPrefCatColor !== undefined) {
      const idx = Number(target.dataset.dpPrefCatColor);
      if (customizeDraft.categories[idx]) customizeDraft.categories[idx].color = target.value;
    } else if (target.dataset?.dpPrefCatLabel !== undefined) {
      const idx = Number(target.dataset.dpPrefCatLabel);
      if (customizeDraft.categories[idx]) customizeDraft.categories[idx].label = target.value;
    } else if (target.dataset?.dpPrefPresetEnabled !== undefined) {
      const idx = Number(target.dataset.dpPrefPresetEnabled);
      if (customizeDraft.presets[idx]) customizeDraft.presets[idx].enabled = Boolean(target.checked);
    } else if (target.dataset?.dpPrefPresetTitle !== undefined) {
      const idx = Number(target.dataset.dpPrefPresetTitle);
      if (customizeDraft.presets[idx]) customizeDraft.presets[idx].title = target.value;
    } else if (target.dataset?.dpPrefPresetStart !== undefined) {
      const idx = Number(target.dataset.dpPrefPresetStart);
      if (customizeDraft.presets[idx]) customizeDraft.presets[idx].start_time = target.value;
    } else if (target.dataset?.dpPrefPresetEnd !== undefined) {
      const idx = Number(target.dataset.dpPrefPresetEnd);
      if (customizeDraft.presets[idx]) customizeDraft.presets[idx].end_time = target.value;
    } else if (target.dataset?.dpPrefPresetColor !== undefined) {
      const idx = Number(target.dataset.dpPrefPresetColor);
      if (customizeDraft.presets[idx]) customizeDraft.presets[idx].color_hex = target.value;
    } else if (target.hasAttribute("data-dp-pref-auto-apply")) {
      customizeDraft.auto_apply_presets = Boolean(target.checked);
    } else if (target.hasAttribute("data-dp-pref-start-hour")) {
      customizeDraft.day_start_hour = Number(target.value) || 6;
    } else if (target.hasAttribute("data-dp-pref-end-hour")) {
      customizeDraft.day_end_hour = Number(target.value) || 22;
    }
  }

  async function onSubmit(event) {
    const form = event.target?.closest?.("[data-dp-form]");
    if (!form || !containerEl.contains(form)) return;
    event.preventDefault();
    const formType = form.dataset.dpForm;

    if (formType === "quick-add") {
      const fd = new FormData(form);
      const title = String(fd.get("title") || "").trim();
      if (!title) return;
      const catKey = String(fd.get("category_key") || quickAddCategory || "study");
      const startTime = quickAddMode === "timed" ? String(fd.get("start_time") || "") : null;
      const endTime = quickAddMode === "timed" ? String(fd.get("end_time") || "") : null;
      try {
        await createBlock({
          title,
          plan_date: activeDate,
          start_time: startTime,
          end_time: endTime,
          category_key: catKey,
          color_hex: quickAddColor || getCategoryMap().get(catKey)?.color || "#2563eb",
          block_kind: quickAddMode === "timed" ? "custom" : "task",
          priority: "normal",
        });
      } catch (err) {
        notify(err?.message || "Could not add activity.", "error");
      }
      return;
    }

    if (formType === "add-goal") {
      const fd = new FormData(form);
      const text = String(fd.get("goal_text") || "").trim().slice(0, 180);
      if (!text) return;
      dayState.goals = [...(dayState.goals || []), { id: `goal-${Date.now().toString(36)}`, text, done: false }].slice(0, 5);
      render();
      await saveDayJournal({ silent: true });
      return;
    }

    if (formType === "block-modal" && blockModalState) {
      const fd = new FormData(form);
      const isTimed = Boolean(fd.get("is_timed"));
      const payload = {
        title: String(fd.get("title") || "").trim(),
        plan_date: String(fd.get("plan_date") || activeDate),
        start_time: isTimed ? String(fd.get("start_time") || "") : null,
        end_time: isTimed ? String(fd.get("end_time") || "") : null,
        category_key: String(fd.get("category_key") || "study"),
        color_hex: sanitizeHexColor(fd.get("color_hex"), blockModalState.draft.color_hex),
        priority: String(fd.get("priority") || "normal"),
        notes: String(fd.get("notes") || "").trim(),
        block_kind: isTimed ? blockModalState.draft.block_kind || "custom" : "task",
        source_ref_type: blockModalState.draft.source_ref_type || null,
        source_ref_id: blockModalState.draft.source_ref_id || null,
      };
      try {
        if (blockModalState.mode === "edit" && blockModalState.id) {
          await updateBlock(blockModalState.id, payload);
        } else {
          await createBlock(payload);
        }
        blockModalState = null;
        if (payload.plan_date !== activeDate) {
          await loadDate(payload.plan_date);
        } else {
          render();
        }
      } catch (err) {
        notify(err?.message || "Please check start/end times and try again.", "error");
      }
    }
  }

  function onKeyDown(event) {
    if (event.key === "Escape") {
      if (blockModalState || customizeModalOpen) {
        blockModalState = null;
        customizeModalOpen = false;
        customizeDraft = null;
        render();
      }
    }
  }

  if (containerEl) {
    containerEl.addEventListener("click", onClick);
    containerEl.addEventListener("input", onInput);
    containerEl.addEventListener("change", onInput);
    containerEl.addEventListener("submit", onSubmit);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("keydown", onKeyDown);
  }

  return {
    refresh: (opts = {}) => loadDate(opts.date || activeDate, opts),
    setDate: (dateKey) => loadDate(dateKey),
    reset: () => {
      activeSchoolIdentity = "";
      blocks = [];
      dayState = { plan_date: activeDate, daily_focus: "", goals: [], reflection: "", presets_applied: false };
      overlays = { scheduledSchoolBlocks: [], assignments: [], assessments: [], dueItems: [], announcements: [] };
      blockModalState = null;
      customizeModalOpen = false;
      if (containerEl) containerEl.innerHTML = "";
    },
    destroy: () => {
      if (containerEl) {
        containerEl.removeEventListener("click", onClick);
        containerEl.removeEventListener("input", onInput);
        containerEl.removeEventListener("change", onInput);
        containerEl.removeEventListener("submit", onSubmit);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("keydown", onKeyDown);
      }
    },
    getStorageMode: () => storageMode,
    getActiveDate: () => activeDate,
  };
}
