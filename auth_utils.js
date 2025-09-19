// Authentication utility functions for Chrome extension

/**
 * Get OAuth token from Chrome identity
 * @param {boolean} interactive - Whether to prompt user for authorization
 * @returns {Promise<string>} - OAuth token
 */
function getAuthToken(interactive = true) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, function (token) {
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError);
        reject(chrome.runtime.lastError);
        return;
      }

      if (token) {
        // Store token in local storage for future use
        chrome.storage.local.set({ token });
        resolve(token);
      } else {
        reject(new Error("Failed to get auth token"));
      }
    });
  });
}

/**
 * Retrieve the stored OAuth token
 * @returns {Promise<string|null>} - The stored OAuth token or null if not found
 */
function getStoredToken() {
  return new Promise((resolve) => {
    chrome.storage.local.get("token", (data) => {
      resolve(data.token || null);
    });
  });
}

/**
 * Clear the stored OAuth token
 * @returns {Promise<void>}
 */
function clearAuthToken() {
  return new Promise((resolve) => {
    chrome.storage.local.remove("token", () => {
      resolve();
    });
  });
}

/**
 * Revoke the current OAuth token
 * @returns {Promise<void>}
 */
async function revokeAuthToken() {
  const token = await getStoredToken();
  if (!token) return;

  return new Promise((resolve, reject) => {
    chrome.identity.removeCachedAuthToken({ token }, () => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
        return;
      }
      clearAuthToken().then(resolve);
    });
  });
}

/**
 * Authorize user with Google (for use directly in message handlers)
 * @param {function} sendResponse - Chrome message API response callback
 */
function authorizeUser(sendResponse) {
  getAuthToken()
    .then((token) => {
      sendResponse({ success: true, token });
    })
    .catch((error) => {
      sendResponse({ success: false, error: error.message });
    });
}

// Export all functions
export {
  getAuthToken,
  getStoredToken,
  clearAuthToken,
  revokeAuthToken,
  authorizeUser,
};
