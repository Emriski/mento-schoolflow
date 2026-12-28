// SchoolFlow Shared Calendar & Events UI Component
// Used across Staff (Admin/Head Teacher/Teacher), Parent, and Student portals.
// Features:
// - Responsive Month Grid + Selected Day Agenda + Upcoming Events Timeline
// - All 10 School Event Categories (Academic, Exams, Holidays, PTA, Staff Meetings, Excursions,
//   Sports, Special Programmes, Resumption, Closing)
// - Strict role-aware UI (staff meetings never visible to parents/students; management modal only for staff)
// - Seamless integration with Daily Planner ("View in Daily Planner") and .ics download

import {
  CALENDAR_AUDIENCES,
  CALENDAR_EVENT_TYPES,
  buildCalendarEventIcs,
  buildMonthGridDays,
  formatCalendarDateRange,
  formatCalendarTimeRange,
  getEventTypeMeta,
  getEventsForDate,
  sanitizeCalendarColor,
  toCalendarDateKey,
} from "./school-calendar-utils.js";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

const WEEKDAY_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function mountSchoolCalendar({
  containerEl,
  portal = "staff",
  getSchoolId = () => "",
  getSchoolName = () => "SchoolFlow",
  getUserId = () => "",
  getRole = () => portal,
  getAccessToken = async () => "",
  onOpenDateInPlanner = null,
  onToast = null,
} = {}) {
  const todayKey = toCalendarDateKey();
  const todayDate = new Date();

  let viewYear = todayDate.getFullYear();
  let viewMonth = todayDate.getMonth();
  let selectedDate = todayKey;
  let activeTypeFilter = "all";
  let searchQuery = "";
  let loading = false;
  let errorText = "";
  let events = [];
  let canManage = false;
  let canManageAll = false;
  let manageableClasses = [];
  let modalState = null; // { mode: 'create'|'edit', draft: {...} }
  let saving = false;
  let loadedSchoolId = "";

  function notify(msg, type = "info") {
    if (typeof onToast === "function") {
      onToast(msg, { type, title: "School Calendar" });
    }
  }

  async function apiRequest(method, body = null) {
    const token = await getAccessToken?.();
    const schoolId = String(getSchoolId?.() || "").trim();
    if (!token || !schoolId) {
      throw new Error("Sign in to your school account to view the School Calendar.");
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      "x-schoolflow-school-id": schoolId,
      "x-schoolflow-portal": portal,
      Accept: "application/json",
    };
    if (body) headers["Content-Type"] = "application/json";
    const res = await fetch("/api/calendar", {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Calendar request failed (${res.status}).`);
    }
    return data;
  }

  async function load({ silent = false } = {}) {
    const schoolId = String(getSchoolId?.() || "").trim();
    if (!schoolId) return;
    loadedSchoolId = schoolId;
    if (!silent) {
      loading = true;
      errorText = "";
      render();
    }
    try {
      const data = await apiRequest("GET");
      if (String(getSchoolId?.() || "").trim() !== schoolId) return;
      events = Array.isArray(data.events) ? data.events : [];
      canManage = Boolean(data.canManage);
      canManageAll = Boolean(data.canManageAll);
      manageableClasses = Array.isArray(data.manageableClasses) ? data.manageableClasses : [];
      errorText = "";
    } catch (err) {
      errorText = err?.message || "Could not load school calendar events.";
    } finally {
      loading = false;
      render();
    }
  }

  function getFilteredEvents() {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (activeTypeFilter !== "all" && ev.event_type !== activeTypeFilter) return false;
      if (!q) return true;
      return (
        String(ev.title || "").toLowerCase().includes(q) ||
        String(ev.description || "").toLowerCase().includes(q) ||
        String(ev.location || "").toLowerCase().includes(q) ||
        String(ev.class_name || "").toLowerCase().includes(q)
      );
    });
  }

  function canEditEvent(ev) {
    if (!canManage || !ev) return false;
    if (canManageAll) return true;
    return String(ev.created_by || "") === String(getUserId?.() || "");
  }

  function openModal(mode, initial = {}) {
    const defaultType = "academic";
    const typeKey = initial.event_type || defaultType;
    const meta = getEventTypeMeta(typeKey);
    modalState = {
      mode,
      id: initial.id || "",
      draft: {
        title: initial.title || "",
        event_type: typeKey,
        audience: !canManageAll ? "class" : initial.audience || (typeKey === "staff_meeting" ? "staff" : "all"),
        class_id: initial.class_id || (manageableClasses[0]?.id || ""),
        start_date: initial.start_date || selectedDate || todayKey,
        end_date: initial.end_date || initial.start_date || selectedDate || todayKey,
        is_all_day: initial.is_all_day !== false,
        start_time: initial.start_time || "09:00",
        end_time: initial.end_time || "10:30",
        location: initial.location || "",
        term: initial.term || "",
        academic_year: initial.academic_year || "",
        description: initial.description || "",
        color_hex: sanitizeCalendarColor(initial.color_hex, meta.color),
        notify: true,
      },
    };
    render();
  }

  function downloadIcs(ev) {
    const ics = buildCalendarEventIcs(ev, getSchoolName?.() || "SchoolFlow");
    if (!ics) return;
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${String(ev.title || "school-event").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderModal() {
    if (!modalState || !canManage) return "";
    const { mode, draft, id } = modalState;
    const availableTypes = canManageAll
      ? CALENDAR_EVENT_TYPES
      : CALENDAR_EVENT_TYPES.filter((t) => !t.staffOnly);
    const availableAudiences = canManageAll
      ? draft.event_type === "staff_meeting"
        ? CALENDAR_AUDIENCES.filter((a) => a.key === "staff" || a.key === "teachers")
        : CALENDAR_AUDIENCES
      : CALENDAR_AUDIENCES.filter((a) => a.key === "class");

    return `
      <div class="sf-dp-modal-backdrop" data-cal-modal-close>
        <div class="sf-dp-modal sf-dp-modal--wide" role="dialog" aria-modal="true" aria-labelledby="sfCalModalTitle">
          <div class="sf-dp-modal-head">
            <h3 id="sfCalModalTitle">${mode === "edit" ? "Edit School Event" : "Add School Calendar Event"}</h3>
            <button type="button" class="sf-dp-icon-btn" data-cal-modal-close aria-label="Close modal">×</button>
          </div>
          <form class="sf-dp-modal-form" data-cal-form="event">
            <label class="sf-dp-field-label">
              <span>Event title</span>
              <input type="text" name="title" maxlength="160" required value="${esc(draft.title)}" placeholder="e.g., First Term Mid-Term Examinations / PTA General Meeting" />
            </label>
            <div class="sf-dp-modal-row">
              <label class="sf-dp-field-label">
                <span>Event category</span>
                <select name="event_type" data-cal-field="event_type">
                  ${availableTypes
                    .map(
                      (t) =>
                        `<option value="${esc(t.key)}" ${t.key === draft.event_type ? "selected" : ""}>${esc(
                          t.label
                        )}</option>`
                    )
                    .join("")}
                </select>
              </label>
              <label class="sf-dp-field-label">
                <span>Audience</span>
                <select name="audience" data-cal-field="audience">
                  ${availableAudiences
                    .map(
                      (a) =>
                        `<option value="${esc(a.key)}" ${a.key === draft.audience ? "selected" : ""}>${esc(
                          a.label
                        )}</option>`
                    )
                    .join("")}
                </select>
              </label>
            </div>
            ${
              draft.audience === "class"
                ? `<label class="sf-dp-field-label">
                    <span>Target class</span>
                    <select name="class_id" required ${!manageableClasses.length ? "disabled" : ""}>
                      ${
                        manageableClasses.length
                          ? manageableClasses
                              .map(
                                (c) =>
                                  `<option value="${esc(c.id)}" ${
                                    String(c.id) === String(draft.class_id) ? "selected" : ""
                                  }>${esc(c.name)}</option>`
                              )
                              .join("")
                          : `<option value="">No assigned classes found</option>`
                      }
                    </select>
                  </label>
                  ${
                    !manageableClasses.length
                      ? `<p class="sf-dp-muted-line" role="status">You are not currently assigned to a class. Ask your school administrator to assign your class before publishing class events.</p>`
                      : ""
                  }`
                : ""
            }
            <div class="sf-dp-modal-row">
              <label class="sf-dp-field-label">
                <span>Start date</span>
                <input type="date" name="start_date" required value="${esc(draft.start_date)}" data-cal-field="start_date" />
              </label>
              <label class="sf-dp-field-label">
                <span>End date</span>
                <input type="date" name="end_date" required value="${esc(draft.end_date)}" data-cal-field="end_date" />
              </label>
            </div>
            <label class="sf-dp-checkbox-line">
              <input type="checkbox" name="is_all_day" ${draft.is_all_day ? "checked" : ""} data-cal-field="is_all_day" />
              <span>All-day event (uncheck to set specific start &amp; end times)</span>
            </label>
            ${
              !draft.is_all_day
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
                <span>Location / Venue</span>
                <input type="text" name="location" maxlength="160" value="${esc(draft.location)}" placeholder="e.g., Main Assembly Hall, Sports Field" />
              </label>
              <label class="sf-dp-field-label">
                <span>Term (optional)</span>
                <input type="text" name="term" maxlength="40" value="${esc(draft.term)}" placeholder="e.g., First Term 2026/2027" />
              </label>
            </div>
            <label class="sf-dp-field-label">
              <span>Details &amp; instructions</span>
              <textarea name="description" rows="3" maxlength="1000" placeholder="Add agenda, items to bring, or important reminders...">${esc(
                draft.description
              )}</textarea>
            </label>
            ${
              mode === "create"
                ? `<label class="sf-dp-checkbox-line">
                    <input type="checkbox" name="notify" ${draft.notify ? "checked" : ""} />
                    <span>Send in-app notification to the target audience</span>
                  </label>`
                : ""
            }
            <div class="sf-dp-modal-foot">
              ${
                mode === "edit" && id
                  ? `<button type="button" class="secondary is-danger-btn" data-cal-delete="${esc(id)}" ${
                      saving ? "disabled" : ""
                    }>Delete Event</button>`
                  : `<span></span>`
              }
              <div class="sf-dp-modal-foot-right">
                <button type="button" class="secondary" data-cal-modal-close>Cancel</button>
                <button type="submit" ${
                  saving || (draft.audience === "class" && !manageableClasses.length) ? "disabled" : ""
                }>${
                  saving ? "Saving…" : mode === "edit" ? "Save Event" : "Publish Event"
                }</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function renderEventCard(ev) {
    const meta = getEventTypeMeta(ev.event_type);
    const safeColor = sanitizeCalendarColor(ev.color_hex, meta.color);
    const editable = canEditEvent(ev);
    const audienceLabel =
      ev.audience === "class" && ev.class_name
        ? `Class: ${ev.class_name}`
        : ev.audience === "staff" || ev.audience === "teachers"
          ? "Staff Only"
          : ev.audience === "parents"
            ? "Parents"
            : ev.audience === "students"
              ? "Students"
              : "Whole School";

    return `
      <article class="sf-cal-event-card" style="--cal-color:${safeColor}">
        <div class="sf-cal-event-head">
          <div class="sf-cal-event-title-wrap">
            <span class="sf-dp-color-dot" style="background:${safeColor}" aria-hidden="true"></span>
            <strong>${esc(ev.title)}</strong>
          </div>
          <span class="sf-cal-event-type-label">${esc(meta.shortLabel)}</span>
        </div>
        <div class="sf-cal-event-meta">
          <span>${esc(formatCalendarDateRange(ev.start_date, ev.end_date))}</span>
          <span aria-hidden="true">·</span>
          <span>${esc(formatCalendarTimeRange(ev))}</span>
          <span aria-hidden="true">·</span>
          <span>${esc(audienceLabel)}</span>
          ${ev.location ? `<span aria-hidden="true">·</span><span>${esc(ev.location)}</span>` : ""}
        </div>
        ${ev.description ? `<p class="sf-cal-event-desc">${esc(ev.description)}</p>` : ""}
        <div class="sf-cal-event-actions">
          ${
            typeof onOpenDateInPlanner === "function"
              ? `<button type="button" class="secondary btn-sm" data-cal-open-planner="${esc(ev.start_date)}">Plan This Day</button>`
              : ""
          }
          <button type="button" class="secondary btn-sm" data-cal-ics="${esc(ev.id)}">Add to Calendar (.ics)</button>
          ${
            editable
              ? `<button type="button" class="secondary btn-sm" data-cal-edit="${esc(ev.id)}">Edit</button>`
              : ""
          }
        </div>
      </article>
    `;
  }

  function render() {
    if (!containerEl) return;
    const filtered = getFilteredEvents();
    const monthDate = new Date(viewYear, viewMonth, 1);
    const monthLabel = monthDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const cells = buildMonthGridDays(viewYear, viewMonth);
    const selectedDayEvents = getEventsForDate(filtered, selectedDate);
    const upcomingEvents = filtered
      .filter((ev) => String(ev.end_date || ev.start_date) >= todayKey)
      .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
      .slice(0, 12);

    const visibleTypes =
      portal === "staff"
        ? CALENDAR_EVENT_TYPES
        : CALENDAR_EVENT_TYPES.filter((t) => !t.staffOnly);

    const gridCellsHtml = cells
      .map((cell) => {
        const dayEvents = getEventsForDate(filtered, cell.dateKey);
        const isToday = cell.dateKey === todayKey;
        const isSelected = cell.dateKey === selectedDate;
        const previews = dayEvents
          .slice(0, 2)
          .map((ev) => {
            const meta = getEventTypeMeta(ev.event_type);
            const c = sanitizeCalendarColor(ev.color_hex, meta.color);
            return `<span class="sf-cal-cell-chip" style="--cal-color:${c}" title="${esc(ev.title)}"><span class="sf-dp-color-dot" style="background:${c}" aria-hidden="true"></span>${esc(ev.title)}</span>`;
          })
          .join("");
        const more = dayEvents.length > 2 ? `<span class="sf-cal-cell-more">+${dayEvents.length - 2} more</span>` : "";

        return `
          <button
            type="button"
            class="sf-cal-cell${cell.inMonth ? "" : " is-outside"}${isToday ? " is-today" : ""}${
              isSelected ? " is-selected" : ""
            }${dayEvents.length ? " has-events" : ""}"
            data-cal-select-date="${esc(cell.dateKey)}"
            aria-label="${esc(cell.dateKey)}, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}"
            aria-pressed="${isSelected ? "true" : "false"}"
          >
            <span class="sf-cal-cell-num">${cell.dayNum}</span>
            <div class="sf-cal-cell-items">${previews}${more}</div>
          </button>
        `;
      })
      .join("");

    containerEl.innerHTML = `
      <div class="sf-cal-shell">
        <header class="sf-cal-header">
          <div>
            <h2>School Calendar &amp; Events</h2>
            <p class="sf-dp-subtitle">
              ${
                portal === "staff"
                  ? "Publish and coordinate academic schedules, exams, holidays, PTA meetings, staff briefings, sports, and resumption dates."
                  : portal === "parent"
                    ? "Track upcoming exams, school holidays, PTA meetings, sports days, excursions, and resumption dates."
                    : "Stay ahead of examinations, holidays, excursions, sports events, and school resumption dates."
              }
            </p>
          </div>
          <div class="sf-cal-header-actions">
            ${
              typeof onOpenDateInPlanner === "function"
                ? `<button type="button" class="secondary btn-sm" data-cal-open-planner="${esc(selectedDate)}">Open Daily Planner</button>`
                : ""
            }
            <button type="button" class="secondary btn-sm" data-cal-refresh ${loading ? "disabled" : ""}>Refresh</button>
            ${
              canManage
                ? `<button type="button" class="btn-sm" data-cal-new>+ Add Event</button>`
                : ""
            }
          </div>
        </header>

        <div class="sf-cal-toolbar">
          <div class="sf-cal-month-nav">
            <button type="button" class="secondary btn-sm" data-cal-month-shift="-1" aria-label="Previous month">←</button>
            <button type="button" class="secondary btn-sm" data-cal-today>Today</button>
            <button type="button" class="secondary btn-sm" data-cal-month-shift="1" aria-label="Next month">→</button>
            <strong class="sf-cal-month-title">${esc(monthLabel)}</strong>
          </div>
          <div class="sf-cal-filters">
            <select data-cal-type-filter aria-label="Filter by event category">
              <option value="all" ${activeTypeFilter === "all" ? "selected" : ""}>All Event Types (${events.length})</option>
              ${visibleTypes
                .map(
                  (t) =>
                    `<option value="${esc(t.key)}" ${activeTypeFilter === t.key ? "selected" : ""}>${esc(t.label)}</option>`
                )
                .join("")}
            </select>
            <input type="search" data-cal-search value="${esc(searchQuery)}" placeholder="Search events, venues…" aria-label="Search school calendar events" />
          </div>
        </div>

        ${
          errorText
            ? `<div class="sf-cal-error" role="alert"><span>${esc(
                errorText
              )}</span><button type="button" class="secondary btn-sm" data-cal-refresh>Retry</button></div>`
            : ""
        }

        <div class="sf-cal-layout">
          <section class="sf-cal-month-card" aria-label="Monthly school calendar">
            <div class="sf-cal-weekdays">
              ${WEEKDAY_HEADERS.map((d) => `<span>${d}</span>`).join("")}
            </div>
            <div class="sf-cal-grid">${gridCellsHtml}</div>
          </section>

          <aside class="sf-cal-agenda-panel" aria-label="Selected day and upcoming school events">
            <section class="sf-cal-side-card">
              <div class="sf-cal-side-head">
                <h3>${esc(formatCalendarDateRange(selectedDate, selectedDate))}</h3>
                ${
                  canManage
                    ? `<button type="button" class="secondary btn-sm" data-cal-new-on-date="${esc(selectedDate)}">+ Add</button>`
                    : ""
                }
              </div>
              <div class="sf-cal-event-list">
                ${
                  loading
                    ? `<p class="sf-dp-muted-line">Loading school calendar…</p>`
                    : selectedDayEvents.length
                      ? selectedDayEvents.map(renderEventCard).join("")
                      : `<p class="sf-dp-muted-line">No school events scheduled on this date.</p>`
                }
              </div>
            </section>

            <section class="sf-cal-side-card">
              <div class="sf-cal-side-head">
                <h3>Upcoming School Events</h3>
                <span class="sf-dp-count-text">${upcomingEvents.length}</span>
              </div>
              <div class="sf-cal-event-list">
                ${
                  loading
                    ? `<p class="sf-dp-muted-line">Loading upcoming events…</p>`
                    : upcomingEvents.length
                      ? upcomingEvents.map(renderEventCard).join("")
                      : `<p class="sf-dp-muted-line">No upcoming school events posted yet.</p>`
                }
              </div>
            </section>
          </aside>
        </div>
      </div>
      ${renderModal()}
    `;
  }

  async function handleFormSubmit(form) {
    if (!modalState || saving) return;
    const fd = new FormData(form);
    const eventType = String(fd.get("event_type") || "academic");
    const meta = getEventTypeMeta(eventType);
    const isAllDay = form.querySelector('[name="is_all_day"]')?.checked !== false;
    const payload = {
      action: modalState.mode === "edit" ? "update" : "create",
      ...(modalState.mode === "edit" ? { id: modalState.id } : {}),
      title: String(fd.get("title") || "").trim(),
      event_type: eventType,
      audience: String(fd.get("audience") || (canManageAll ? "all" : "class")),
      class_id: fd.get("class_id") ? String(fd.get("class_id")) : null,
      start_date: String(fd.get("start_date") || selectedDate),
      end_date: String(fd.get("end_date") || fd.get("start_date") || selectedDate),
      is_all_day: isAllDay,
      start_time: isAllDay ? null : String(fd.get("start_time") || "09:00"),
      end_time: isAllDay ? null : String(fd.get("end_time") || "10:30"),
      location: String(fd.get("location") || "").trim(),
      term: String(fd.get("term") || "").trim(),
      description: String(fd.get("description") || "").trim(),
      color_hex: meta.color,
      notify: form.querySelector('[name="notify"]')?.checked !== false,
    };

    saving = true;
    render();
    try {
      const data = await apiRequest(modalState.mode === "edit" ? "PATCH" : "POST", payload);
      modalState = null;
      saving = false;
      notify(
        payload.action === "create"
          ? `Published "${data?.event?.title || payload.title}" to the School Calendar.`
          : `Updated "${data?.event?.title || payload.title}".`,
        "success"
      );
      await load({ silent: true });
    } catch (err) {
      saving = false;
      notify(err?.message || "Could not save school calendar event.", "error");
      render();
    }
  }

  async function handleDelete(eventId) {
    if (!eventId || saving) return;
    saving = true;
    render();
    try {
      await apiRequest("DELETE", { action: "delete", id: eventId });
      modalState = null;
      saving = false;
      notify("Calendar event removed.", "info");
      await load({ silent: true });
    } catch (err) {
      saving = false;
      notify(err?.message || "Could not delete calendar event.", "error");
      render();
    }
  }

  function onClick(event) {
    const target = event.target;
    if (!target) return;

    if (target.closest("[data-cal-modal-close]")) {
      if (target.hasAttribute("data-cal-modal-close") || target.closest("button[data-cal-modal-close]")) {
        modalState = null;
        render();
        return;
      }
    }

    const shiftBtn = target.closest("[data-cal-month-shift]");
    if (shiftBtn) {
      const delta = Number(shiftBtn.dataset.calMonthShift) || 0;
      const d = new Date(viewYear, viewMonth + delta, 1);
      viewYear = d.getFullYear();
      viewMonth = d.getMonth();
      render();
      return;
    }

    if (target.closest("[data-cal-today]")) {
      const now = new Date();
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
      selectedDate = toCalendarDateKey(now);
      render();
      return;
    }

    if (target.closest("[data-cal-refresh]")) {
      load();
      return;
    }

    if (target.closest("[data-cal-new]")) {
      openModal("create", { start_date: selectedDate, end_date: selectedDate });
      return;
    }

    const newOnDateBtn = target.closest("[data-cal-new-on-date]");
    if (newOnDateBtn) {
      const dt = newOnDateBtn.dataset.calNewOnDate || selectedDate;
      openModal("create", { start_date: dt, end_date: dt });
      return;
    }

    const dateBtn = target.closest("[data-cal-select-date]");
    if (dateBtn) {
      const dt = dateBtn.dataset.calSelectDate;
      if (dt) {
        selectedDate = dt;
        const [y, m] = dt.split("-").map(Number);
        if (y && m) {
          viewYear = y;
          viewMonth = m - 1;
        }
        render();
      }
      return;
    }

    const editBtn = target.closest("[data-cal-edit]");
    if (editBtn) {
      const ev = events.find((e) => String(e.id) === String(editBtn.dataset.calEdit));
      if (ev) openModal("edit", ev);
      return;
    }

    const delBtn = target.closest("[data-cal-delete]");
    if (delBtn) {
      handleDelete(delBtn.dataset.calDelete);
      return;
    }

    const icsBtn = target.closest("[data-cal-ics]");
    if (icsBtn) {
      const ev = events.find((e) => String(e.id) === String(icsBtn.dataset.calIcs));
      if (ev) downloadIcs(ev);
      return;
    }

    const plannerBtn = target.closest("[data-cal-open-planner]");
    if (plannerBtn && typeof onOpenDateInPlanner === "function") {
      onOpenDateInPlanner(plannerBtn.dataset.calOpenPlanner || selectedDate);
    }
  }

  function onInputOrChange(event) {
    const target = event.target;
    if (!target) return;
    if (target.matches("[data-cal-type-filter]")) {
      activeTypeFilter = target.value || "all";
      render();
      return;
    }
    if (target.matches("[data-cal-search]")) {
      searchQuery = target.value || "";
      render();
      return;
    }
    if (modalState && target.matches("[data-cal-field]")) {
      const form = target.closest('[data-cal-form="event"]');
      if (form) {
        const titleEl = form.querySelector('[name="title"]');
        const locEl = form.querySelector('[name="location"]');
        const termEl = form.querySelector('[name="term"]');
        const descEl = form.querySelector('[name="description"]');
        const startTimeEl = form.querySelector('[name="start_time"]');
        const endTimeEl = form.querySelector('[name="end_time"]');
        const classEl = form.querySelector('[name="class_id"]');
        const notifyEl = form.querySelector('[name="notify"]');
        if (titleEl) modalState.draft.title = titleEl.value;
        if (locEl) modalState.draft.location = locEl.value;
        if (termEl) modalState.draft.term = termEl.value;
        if (descEl) modalState.draft.description = descEl.value;
        if (startTimeEl) modalState.draft.start_time = startTimeEl.value;
        if (endTimeEl) modalState.draft.end_time = endTimeEl.value;
        if (classEl && classEl.value) modalState.draft.class_id = classEl.value;
        if (notifyEl) modalState.draft.notify = Boolean(notifyEl.checked);
      }
      const field = target.dataset.calField;
      if (field === "is_all_day") {
        modalState.draft.is_all_day = Boolean(target.checked);
      } else {
        modalState.draft[field] = target.value;
      }
      if (field === "event_type") {
        if (target.value === "staff_meeting" && !["staff", "teachers"].includes(modalState.draft.audience)) {
          modalState.draft.audience = "staff";
        }
      }
      if (field === "start_date" && modalState.draft.end_date < target.value) {
        modalState.draft.end_date = target.value;
      }
      render();
    }
  }

  function onSubmit(event) {
    const form = event.target?.closest?.('[data-cal-form="event"]');
    if (!form) return;
    event.preventDefault();
    handleFormSubmit(form);
  }

  if (containerEl) {
    containerEl.addEventListener("click", onClick);
    containerEl.addEventListener("input", onInputOrChange);
    containerEl.addEventListener("change", onInputOrChange);
    containerEl.addEventListener("submit", onSubmit);
  }

  return {
    refresh: (opts = {}) => load(opts),
    reset: () => {
      loadedSchoolId = "";
      events = [];
      modalState = null;
      if (containerEl) containerEl.innerHTML = "";
    },
    getLoadedSchoolId: () => loadedSchoolId,
  };
}
