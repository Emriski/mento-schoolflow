// SchoolFlow Landing Page Interactive Enhancements
// - Mounts smooth passing-through photo showcases on hero & capability card images
// - Registers PWA service worker cleanly

import { initPhotoShowcases } from "./photo-showcase.js";
import { registerSchoolFlowServiceWorker } from "./pwa-helper.js";

registerSchoolFlowServiceWorker();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => initPhotoShowcases(), { once: true });
} else {
  initPhotoShowcases();
}
