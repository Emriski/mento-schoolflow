// Reusable accessible in-app modal dialogs and popup-free print helper.
// Replaces blocking window.confirm(), window.prompt(), and window.open()/document.write().

function createModalShell({ title, subtitle = "", tone = "default" }) {
  const backdrop = document.createElement("div");
  backdrop.className = "sf-modal-backdrop sf-dialog-backdrop";
  backdrop.setAttribute("role", "presentation");

  const modal = document.createElement("div");
  modal.className = `sf-modal sf-dialog-modal${tone === "danger" ? " is-danger" : ""}`;
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");

  const head = document.createElement("div");
  head.className = "sf-modal-head";

  const titleWrap = document.createElement("div");
  const heading = document.createElement("h2");
  heading.textContent = title || "Confirm action";
  titleWrap.appendChild(heading);
  if (subtitle) {
    const sub = document.createElement("p");
    sub.className = "muted";
    sub.textContent = subtitle;
    titleWrap.appendChild(sub);
  }

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "icon-btn sf-modal-close";
  closeBtn.setAttribute("aria-label", "Close dialog");
  closeBtn.textContent = "✕";

  head.appendChild(titleWrap);
  head.appendChild(closeBtn);
  modal.appendChild(head);
  backdrop.appendChild(modal);

  return { backdrop, modal, closeBtn };
}

export function openConfirmModal({
  title = "Confirm action",
  message = "",
  details = [],
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const { backdrop, modal, closeBtn } = createModalShell({
      title,
      tone: danger ? "danger" : "default",
    });

    const body = document.createElement("div");
    body.className = "sf-dialog-body";
    if (message) {
      const p = document.createElement("p");
      p.textContent = message;
      body.appendChild(p);
    }
    if (Array.isArray(details) && details.length) {
      const dl = document.createElement("div");
      dl.className = "sf-dialog-details";
      for (const item of details) {
        const row = document.createElement("div");
        row.className = "sf-dialog-detail-row";
        const k = document.createElement("span");
        k.textContent = item.label || "";
        const v = document.createElement("strong");
        v.textContent = item.value || "";
        row.appendChild(k);
        row.appendChild(v);
        dl.appendChild(row);
      }
      body.appendChild(dl);
    }

    const foot = document.createElement("div");
    foot.className = "sf-modal-foot";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "secondary";
    cancelBtn.textContent = cancelLabel;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    if (danger) okBtn.className = "danger";
    okBtn.textContent = confirmLabel;

    foot.appendChild(cancelBtn);
    foot.appendChild(okBtn);
    modal.appendChild(body);
    modal.appendChild(foot);
    document.body.appendChild(backdrop);

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    closeBtn.addEventListener("click", () => finish(false));
    cancelBtn.addEventListener("click", () => finish(false));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) finish(false);
    });
    okBtn.addEventListener("click", () => finish(true));

    setTimeout(() => okBtn.focus(), 10);
  });
}

export function openFormModal({
  title = "Enter details",
  subtitle = "",
  fields = [],
  submitLabel = "Save",
  cancelLabel = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const { backdrop, modal, closeBtn } = createModalShell({
      title,
      subtitle,
      tone: danger ? "danger" : "default",
    });

    const form = document.createElement("form");
    form.className = "sf-dialog-form";

    const errorEl = document.createElement("div");
    errorEl.className = "message error hidden";
    errorEl.setAttribute("role", "alert");
    form.appendChild(errorEl);

    const inputs = new Map();
    let firstFocusable = null;

    for (const field of fields) {
      const wrap = document.createElement("div");
      wrap.className = "field";

      const label = document.createElement("label");
      const inputId = `sfDlg_${field.name}_${Math.random().toString(36).slice(2, 7)}`;
      label.setAttribute("for", inputId);
      label.textContent = field.label || field.name;
      wrap.appendChild(label);

      let control;
      if (field.type === "select") {
        control = document.createElement("select");
        for (const opt of field.options || []) {
          const o = document.createElement("option");
          o.value = opt.value;
          o.textContent = opt.label;
          if (String(opt.value) === String(field.value ?? "")) o.selected = true;
          control.appendChild(o);
        }
      } else if (field.type === "textarea") {
        control = document.createElement("textarea");
        control.rows = field.rows || 3;
        control.value = field.value ?? "";
      } else {
        control = document.createElement("input");
        control.type = field.type || "text";
        control.value = field.value ?? "";
        if (field.min !== undefined) control.min = String(field.min);
        if (field.max !== undefined) control.max = String(field.max);
        if (field.step !== undefined) control.step = String(field.step);
      }

      control.id = inputId;
      control.name = field.name;
      if (field.placeholder) control.placeholder = field.placeholder;
      if (field.required) control.required = true;
      if (field.maxLength) control.maxLength = field.maxLength;
      if (field.minLength) control.minLength = field.minLength;

      wrap.appendChild(control);
      if (field.help) {
        const help = document.createElement("small");
        help.className = "muted";
        help.textContent = field.help;
        wrap.appendChild(help);
      }
      form.appendChild(wrap);
      inputs.set(field.name, { field, control });
      if (!firstFocusable) firstFocusable = control;
    }

    const foot = document.createElement("div");
    foot.className = "sf-modal-foot";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "secondary";
    cancelBtn.textContent = cancelLabel;

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    if (danger) submitBtn.className = "danger";
    submitBtn.textContent = submitLabel;

    foot.appendChild(cancelBtn);
    foot.appendChild(submitBtn);
    form.appendChild(foot);
    modal.appendChild(form);
    document.body.appendChild(backdrop);

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    closeBtn.addEventListener("click", () => finish(null));
    cancelBtn.addEventListener("click", () => finish(null));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) finish(null);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      errorEl.classList.add("hidden");
      errorEl.textContent = "";

      const values = {};
      for (const [name, { field, control }] of inputs.entries()) {
        const raw = control.value;
        if (field.type === "number") {
          const num = Number(raw);
          if (!Number.isFinite(num)) {
            errorEl.textContent = `Enter a valid number for ${field.label || name}.`;
            errorEl.classList.remove("hidden");
            control.focus();
            return;
          }
          if (field.min !== undefined && num < Number(field.min)) {
            errorEl.textContent = `${field.label || name} must be at least ${field.min}.`;
            errorEl.classList.remove("hidden");
            control.focus();
            return;
          }
          if (field.max !== undefined && num > Number(field.max)) {
            errorEl.textContent = `${field.label || name} cannot exceed ${field.max}.`;
            errorEl.classList.remove("hidden");
            control.focus();
            return;
          }
          values[name] = num;
        } else {
          const trimmed = String(raw ?? "").trim();
          if (field.required && !trimmed) {
            errorEl.textContent = `${field.label || name} is required.`;
            errorEl.classList.remove("hidden");
            control.focus();
            return;
          }
          if (field.minLength && trimmed.length < field.minLength) {
            errorEl.textContent = `${field.label || name} must be at least ${field.minLength} characters.`;
            errorEl.classList.remove("hidden");
            control.focus();
            return;
          }
          values[name] = trimmed;
        }
      }
      finish(values);
    });

    setTimeout(() => firstFocusable?.focus(), 10);
  });
}

export function openPromptModal({
  title = "Enter details",
  subtitle = "",
  label = "Reason",
  placeholder = "",
  value = "",
  required = true,
  minLength = 0,
  maxLength = 240,
  submitLabel = "Continue",
  danger = false,
} = {}) {
  return openFormModal({
    title,
    subtitle,
    submitLabel,
    danger,
    fields: [
      {
        name: "value",
        type: "textarea",
        rows: 3,
        label,
        placeholder,
        value,
        required,
        minLength,
        maxLength,
      },
    ],
  }).then((res) => (res ? res.value : null));
}

/**
 * Prints an HTML fragment via a hidden same-origin iframe using srcdoc
 * (no window.open popup blockers, no document.write).
 */
export function printHtmlDocument({ title = "Document", bodyHtml = "", styles = "" }) {
  return new Promise((resolve, reject) => {
    try {
      const iframe = document.createElement("iframe");
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.cssText =
        "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;pointer-events:none;";

      const safeTitle = String(title || "Document").replace(/[&<>"]/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
      }[c]));

      iframe.srcdoc =
        `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title>` +
        `<meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<style>${styles}</style></head><body>${bodyHtml}</body></html>`;

      const cleanup = () => {
        setTimeout(() => {
          iframe.remove();
        }, 1200);
      };

      iframe.addEventListener("load", () => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            cleanup();
            reject(new Error("Could not prepare print preview."));
            return;
          }
          win.addEventListener("afterprint", cleanup, { once: true });
          win.focus();
          setTimeout(() => {
            win.print();
            cleanup();
            resolve();
          }, 120);
        } catch (err) {
          cleanup();
          reject(err);
        }
      });

      document.body.appendChild(iframe);
    } catch (err) {
      reject(err);
    }
  });
}
