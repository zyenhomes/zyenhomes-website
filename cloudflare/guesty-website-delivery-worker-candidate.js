import { createIsolatedWebsiteIntakeRuntime } from "./guesty-website-intake-runtime.js";
import { executeWebsiteDelivery, WEBSITE_DELIVERY_ENABLED } from "./guesty-website-delivery-candidate.js";

// A separate status-only Worker build. No public route, credentials or default
// provider transport are attached. The fixture imports the adapter directly.
export { createOfflineWebsiteIntake, reconcileWebsiteIntakeOffline } from "./guesty-website-intake-candidate.js";
export { createPreparedWebsiteBookingReader, createWebsiteDeliveryRecoveryReader } from "./guesty-website-prepared-booking.js";
export { rehearseWebsiteDelivery } from "./guesty-website-delivery-candidate.js";
export { createIsolatedWebsiteIntakeRuntime };
export default {
  async fetch(request, env) {
    if (request.method === "GET" && new URL(request.url).pathname === "/")
      return Response.json({ enabled: WEBSITE_DELIVERY_ENABLED, liveWritesEnabled: false });
    if (WEBSITE_DELIVERY_ENABLED) {
      const handle = createIsolatedWebsiteIntakeRuntime({ env, transport: fetch });
      if (handle) return handle(request);
    }
    return Response.json(await executeWebsiteDelivery(), { status: 403 });
  },
};
