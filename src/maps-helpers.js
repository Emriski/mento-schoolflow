// Modern Google Maps Platform helpers using @googlemaps/js-api-loader,
// Places API (New) PlaceAutocompleteElement, AdvancedMarkerElement, and Routes API (Route.computeRoutes).
// Attribution override applied per AI Studio guidelines: gmp_mcp_codeassist_v1_aistudio.

import { setOptions, importLibrary } from "@googlemaps/js-api-loader";

export const GMP_ATTRIBUTION_ID = "gmp_mcp_codeassist_v1_aistudio";
export const DEFAULT_NG_CENTER = { lat: 6.5244, lng: 3.3792 }; // Lagos, Nigeria fallback center

const CAMPUS_STORAGE_KEY = "schoolflow_campus_location_v1";
const STUDENT_LOCATIONS_KEY = "schoolflow_student_locations_v1";

let quotaBannerInstalled = false;
let mapsBootstrapPromise = null;

// Case A (Auto-Provisioned Demo Key) Tier-1 Quota Defense
export function installMapsQuotaDefense() {
  if (quotaBannerInstalled || typeof window === "undefined") return;
  quotaBannerInstalled = true;

  const showBanner = () => {
    if (document.getElementById("gmpQuotaBanner")) return;
    const banner = document.createElement("div");
    banner.id = "gmpQuotaBanner";
    banner.setAttribute("role", "alert");
    banner.style.cssText =
      "position:sticky;top:0;z-index:9999;background:#fffbeb;border-bottom:1px solid #fde68a;color:#78350f;padding:10px 16px;font-size:13px;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,0.06);";

    const span = document.createElement("span");
    span.appendChild(
      document.createTextNode(
        "Google Maps Platform quota reached. If you are the app owner, visit "
      )
    );
    const link = document.createElement("a");
    link.href =
      "https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "maps developer site";
    link.style.cssText = "text-decoration:underline;font-weight:700;color:#451a03;";
    span.appendChild(link);
    span.appendChild(
      document.createTextNode(" for instructions to update your account.")
    );
    banner.appendChild(span);
    document.body.prepend(banner);
  };

  window.addEventListener("gmp-quota-exceeded", showBanner);

  window.gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
  };

  const origError = console.error;
  console.error = (...args) => {
    origError.apply(console, args);
    const text = args.map((a) => String(a)).join(" ");
    if (text.includes("OverQuotaMapError") || text.includes("QuotaExceededError")) {
      window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
    }
  };
}

function checkQuotaError(err) {
  const text = String(err?.message || err?.status || err || "");
  if (
    err?.status === 429 ||
    text.includes("RESOURCE_EXHAUSTED") ||
    text.includes("OVER_QUERY_LIMIT") ||
    text.includes("QuotaExceededError") ||
    text.includes("OverQuotaMapError")
  ) {
    window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
    return true;
  }
  return false;
}

let mapsConfigPromise = null;
let mapsAuthTokenProvider = null;

export function setMapsAuthTokenProvider(fn) {
  mapsAuthTokenProvider = typeof fn === "function" ? fn : null;
  mapsConfigPromise = null;
}

export function resetMapsAvailabilityCache() {
  mapsConfigPromise = null;
}

/**
 * Checks whether Google Maps is configured on the server without throwing
 * or loading the Maps SDK. Requires an active Supabase session token.
 */
export async function checkMapsAvailability() {
  if (!mapsConfigPromise) {
    mapsConfigPromise = (async () => {
      try {
        const token = mapsAuthTokenProvider
          ? String((await mapsAuthTokenProvider()) || "").trim()
          : "";
        if (!token) {
          mapsConfigPromise = null;
          return { enabled: false, apiKey: "" };
        }
        const res = await fetch("/api/config/maps", {
          cache: "no-store",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          mapsConfigPromise = null;
          return { enabled: false, apiKey: "" };
        }
        if (!res.ok) return { enabled: false, apiKey: "" };
        const data = await res.json().catch(() => ({}));
        const apiKey = typeof data?.apiKey === "string" ? data.apiKey.trim() : "";
        return { enabled: Boolean(data?.enabled && apiKey), apiKey };
      } catch {
        return { enabled: false, apiKey: "" };
      }
    })();
  }
  return mapsConfigPromise;
}

/**
 * Generates a free, zero-API-call Google Maps search/directions link
 * so parents can open school directions even when Maps SDK is disabled.
 */
export function buildExternalMapsUrl(location) {
  if (!location) return "";
  if (typeof location.lat === "number" && typeof location.lng === "number") {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${location.lat},${location.lng}`)}`;
  }
  const query = String(location.formattedAddress || location.name || "").trim();
  if (!query) return "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export async function ensureGoogleMapsLoaded() {
  installMapsQuotaDefense();
  if (!mapsBootstrapPromise) {
    mapsBootstrapPromise = (async () => {
      const cfg = await checkMapsAvailability();
      if (!cfg.enabled || !cfg.apiKey) {
        throw new Error(
          "Interactive Google Maps is currently disabled (no API key configured). Plain-text address fields remain available."
        );
      }
      setOptions({
        key: cfg.apiKey,
        v: "weekly",
        language: "en",
        region: "NG",
      });
      await importLibrary("maps");
      return true;
    })().catch((err) => {
      mapsBootstrapPromise = null;
      throw err;
    });
  }
  return mapsBootstrapPromise;
}

export async function createSchoolMap(containerEl, { center = DEFAULT_NG_CENTER, zoom = 12 } = {}) {
  await ensureGoogleMapsLoaded();
  const { Map } = await importLibrary("maps");
  return new Map(containerEl, {
    center,
    zoom,
    mapId: "DEMO_MAP_ID",
    gestureHandling: "cooperative",
    mapTypeControl: false,
    streetViewControl: false,
    internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
  });
}

export async function createPinMarker({
  map,
  position,
  title = "",
  glyphText = "",
  background = "#292267",
  borderColor = "#1a1547",
  glyphColor = "#ffffff",
  onClick = null,
}) {
  await ensureGoogleMapsLoaded();
  const { AdvancedMarkerElement, PinElement } = await importLibrary("marker");
  const pin = new PinElement({
    background,
    borderColor,
    glyphColor,
    glyphText: String(glyphText || "").slice(0, 3),
  });
  const marker = new AdvancedMarkerElement({
    map,
    position,
    title,
    content: pin,
  });
  if (onClick) {
    // Use standard click listener on weekly channel per CF7
    marker.addListener("click", () => onClick(marker));
  }
  return marker;
}

export async function mountPlaceAutocomplete(
  hostEl,
  { placeholder = "Search address or landmark in Nigeria…", onSelect, onError } = {}
) {
  if (!hostEl) return null;
  await ensureGoogleMapsLoaded();
  const { PlaceAutocompleteElement } = await importLibrary("places");

  hostEl.replaceChildren();
  const widget = new PlaceAutocompleteElement({
    includedRegionCodes: ["ng"],
  });
  widget.setAttribute("internal-usage-attribution-ids", GMP_ATTRIBUTION_ID);
  widget.placeholder = placeholder;
  widget.style.width = "100%";
  hostEl.appendChild(widget);

  widget.addEventListener("gmp-select", async (event) => {
    try {
      const placePrediction = event?.placePrediction;
      if (!placePrediction) return;
      const place = placePrediction.toPlace();
      await place.fetchFields({
        fields: ["id", "displayName", "formattedAddress", "location"],
      });
      const loc = place.location;
      const lat = typeof loc?.lat === "function" ? loc.lat() : loc?.lat;
      const lng = typeof loc?.lng === "function" ? loc.lng() : loc?.lng;
      if (typeof lat !== "number" || typeof lng !== "number") return;
      onSelect?.({
        placeId: place.id || "",
        displayName: place.displayName || "",
        formattedAddress: place.formattedAddress || place.displayName || "",
        lat,
        lng,
      });
    } catch (err) {
      checkQuotaError(err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  });

  return widget;
}

export async function computeSchoolRoute({
  origin,
  destination,
  travelMode = "DRIVE",
  map = null,
}) {
  await ensureGoogleMapsLoaded();
  const { Route } = await importLibrary("routes");
  try {
    const { routes } = await Route.computeRoutes({
      origin,
      destination,
      travelMode,
      fields: ["path", "distanceMeters", "durationMillis", "localizedValues", "viewport"],
      internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
    });
    const route = routes?.[0];
    if (!route) return null;

    const polylines = map
      ? route.createPolylines({
          polylineOptions: {
            strokeColor: "#292267",
            strokeOpacity: 0.9,
            strokeWeight: 5,
          },
        })
      : [];
    if (map) {
      polylines.forEach((p) => p.setMap(map));
      if (route.viewport) map.fitBounds(route.viewport);
    }

    const km =
      typeof route.distanceMeters === "number"
        ? `${(route.distanceMeters / 1000).toFixed(1)} km`
        : route.localizedValues?.distance || "—";
    const mins =
      typeof route.durationMillis === "number"
        ? `${Math.max(1, Math.round(route.durationMillis / 60000))} min`
        : route.localizedValues?.duration || "—";

    return {
      route,
      polylines,
      distanceText: km,
      durationText: mins,
    };
  } catch (err) {
    checkQuotaError(err);
    throw err;
  }
}

export function loadCampusLocation(schoolId) {
  try {
    const all = JSON.parse(localStorage.getItem(CAMPUS_STORAGE_KEY) || "{}");
    const key = String(schoolId || "").trim();
    if (key && key !== "default") {
      return all[key] || null;
    }
    return all.default || null;
  } catch {
    return null;
  }
}

export function saveCampusLocation(schoolId, data) {
  try {
    const all = JSON.parse(localStorage.getItem(CAMPUS_STORAGE_KEY) || "{}");
    const key = String(schoolId || "").trim() || "default";
    all[key] = data;
    localStorage.setItem(CAMPUS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export function loadStudentLocations(schoolId = "default") {
  try {
    const all = JSON.parse(localStorage.getItem(STUDENT_LOCATIONS_KEY) || "{}");
    return all[schoolId || "default"] || {};
  } catch {
    return {};
  }
}

export function saveStudentLocation(schoolId = "default", studentKey, locationData) {
  try {
    const all = JSON.parse(localStorage.getItem(STUDENT_LOCATIONS_KEY) || "{}");
    const key = schoolId || "default";
    if (!all[key]) all[key] = {};
    all[key][studentKey] = locationData;
    localStorage.setItem(STUDENT_LOCATIONS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export function removeStudentLocation(schoolId = "default", studentKey) {
  try {
    const all = JSON.parse(localStorage.getItem(STUDENT_LOCATIONS_KEY) || "{}");
    const key = schoolId || "default";
    if (all[key]) {
      delete all[key][studentKey];
      localStorage.setItem(STUDENT_LOCATIONS_KEY, JSON.stringify(all));
    }
  } catch {
    // ignore
  }
}
