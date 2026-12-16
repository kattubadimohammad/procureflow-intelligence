/**
 * Pure frontend helper for loading a Sourcing Brief shortlist with one safe retry.
 * Extracted into a plain JavaScript module so it can be unit tested directly with
 * Node's built-in test runner without needing a JSX/React test harness.
 */

const DEFAULT_SHORTLIST_ERROR = 'Unable to load sourcing brief shortlist.';

/**
 * Waits for a short delay before retrying a transient Forge bridge call.
 *
 * @param {number} delayMs
 * @returns {Promise<void>}
 */
function waitMs(delayMs) {
  if (!delayMs || delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

/**
 * Fetches the persisted shortlist for a Sourcing Brief via the Forge bridge,
 * performing one safe retry on transient errors or unsuccessful responses.
 *
 * @param {string} briefId
 * @param {(resolverName: string, payload: object) => Promise<object>} invokeFn
 * @param {object} [options]
 * @param {number} [options.maxRetries=1] Number of retries after the initial attempt
 * @param {number} [options.retryDelayMs=400] Delay between attempts in milliseconds
 * @returns {Promise<{ ok: boolean, shortlist?: object, error?: string, attempts: number }>}
 */
export async function fetchBriefShortlistWithRetry(briefId, invokeFn, options = {}) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return {
      ok: true,
      shortlist: { sourcingBriefId: '', supplierIds: [], updatedAt: null },
      attempts: 0
    };
  }

  const maxRetries = Number.isInteger(options.maxRetries) && options.maxRetries >= 0
    ? options.maxRetries
    : 1;
  const retryDelayMs = typeof options.retryDelayMs === 'number' && options.retryDelayMs >= 0
    ? options.retryDelayMs
    : 400;

  let lastError = DEFAULT_SHORTLIST_ERROR;
  const totalAttempts = 1 + maxRetries;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      const response = await invokeFn('getBriefShortlist', { briefId: normalizedBriefId });
      if (response?.ok && response.shortlist) {
        return {
          ok: true,
          shortlist: response.shortlist,
          attempts: attempt
        };
      }
      lastError = response?.error || DEFAULT_SHORTLIST_ERROR;
    } catch (error) {
      lastError = DEFAULT_SHORTLIST_ERROR;
    }

    if (attempt < totalAttempts) {
      await waitMs(retryDelayMs);
    }
  }

  return {
    ok: false,
    error: lastError,
    attempts: totalAttempts
  };
}
