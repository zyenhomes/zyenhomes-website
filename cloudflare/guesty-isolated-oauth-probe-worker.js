import { checkIsolatedOAuth } from "./guesty-isolated-oauth-connectivity.js";

export const PROBE_EXECUTION_ENABLED = false;

export default {
  fetch(request, env) {
    return checkIsolatedOAuth(request, env, {
      enabled: PROBE_EXECUTION_ENABLED,
      transport: (url, options) => fetch(url, options)
    });
  }
};
