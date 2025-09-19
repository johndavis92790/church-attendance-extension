// Import needed modules
import * as authUtils from "./auth_utils.js";
import * as sheetsApi from "./sheets_api.js";
import * as movedOutUtils from "./moved_out_utils.js";

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});

// Handle extension installation or update
chrome.runtime.onInstalled.addListener(function (details) {
  console.log("Church Attendance Extension installed");

  // Clear any existing OAuth tokens to force re-authentication with new scopes
  chrome.storage.local.remove("token", function () {
    console.log("Cleared OAuth token");
  });
});

// Handle messages from the side panel
chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  console.log("Message received in background script:", request);

  if (request.action === "authorize") {
    // Use the imported auth module
    authUtils.authorizeUser(sendResponse);
    return true; // Keep the message channel open for sendResponse
  }

  if (request.action === "fetchSheetData") {
    fetchSheetDataHandler(
      request.spreadsheetId,
      request.sheetName,
      authUtils.getStoredToken,
      sheetsApi.fetchSheetData,
      sheetsApi.processSheetData,
      sendResponse,
    );
    return true; // Keep the message channel open for sendResponse
  }

  if (request.action === "updateSheet") {
    console.log(
      "Received updateSheet action with names count:",
      request.names ? request.names.length : 0,
    );

    // Format moved out names if provided
    let formattedMovedOutNames = [];
    if (request.movedOutNames && Array.isArray(request.movedOutNames)) {
      formattedMovedOutNames = request.movedOutNames
        .map((m) => {
          if (typeof m === "string") {
            return { name: m, gender: "" };
          } else if (m && m.name) {
            return { name: m.name, gender: m.gender || "" };
          }
          return null;
        })
        .filter((m) => m !== null); // Remove any invalid entries

      console.log("Formatted moved out names:", formattedMovedOutNames);
    }

    updateSheetWithNames(
      request.names,
      formattedMovedOutNames,
      sendResponse,
      authUtils,
      sheetsApi,
      movedOutUtils,
    );

    return true; // Keep the message channel open for sendResponse
  }
});

/**
 * Handler for fetching and processing sheet data
 */
async function fetchSheetDataHandler(
  spreadsheetId,
  sheetName,
  getStoredToken,
  fetchSheetData,
  processSheetData,
  sendResponse,
) {
  try {
    console.log(`Fetching data from sheet: ${sheetName}`);

    // Get the stored token
    const token = await getStoredToken();
    if (!token) {
      sendResponse({ success: false, error: "No auth token available" });
      return;
    }

    // Fetch raw data from the sheet
    const values = await fetchSheetData(spreadsheetId, sheetName, token);

    // Process the data
    const processedData = processSheetData(values);

    // Store processed data in local storage
    chrome.storage.local.set({ sheetData: processedData }, () => {
      console.log("Sheet data stored in local storage");
    });

    // Send processed data back to the side panel
    sendResponse({
      success: true,
      data: processedData,
    });
  } catch (error) {
    console.error("Error fetching sheet data:", error);
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Update Google Sheets with extracted member names and handle moved out members
 */
async function updateSheetWithNames(memberNames, movedOutNames, sendResponse) {
  console.log("Starting updateSheetWithNames with:", {
    memberCount: memberNames ? memberNames.length : 0,
    movedOutCount: movedOutNames ? movedOutNames.length : 0,
    movedOutNames: movedOutNames ? movedOutNames.map((m) => m.name || m) : [],
  });

  try {
    // Check if we have valid member names
    if (!memberNames || memberNames.length === 0) {
      sendResponse({ success: false, error: "No member names provided." });
      return;
    }

    // Configuration
    const spreadsheetId = "1Yk5Z0bWPao3399GKpHMw_SBxfuZECJvV_Y1uU5rKMJI"; // TODO: Make this configurable
    const sheetName = "Attendance";
    const moveOutsSheetName = "Move Outs 2";

    // Set a flag to track if we're doing dry run or real updates
    const DEBUG_MODE = false; // IMPORTANT: false = real API calls, true = simulate only
    console.log(
      "DEBUG_MODE is set to:",
      DEBUG_MODE ? "true (simulating)" : "false (making real API calls)",
    );

    // Get auth token
    const { getStoredToken } = authUtils;
    const token = await getStoredToken();

    if (!token) {
      sendResponse({ success: false, error: "No auth token available" });
      return;
    }

    // Extract API functions
    const {
      getSpreadsheetMetadata,
      findSheet,
      createSheet,
      appendRows,
      sortSheet,
    } = sheetsApi;

    // Get spreadsheet metadata to find sheet IDs
    console.log("Fetching spreadsheet metadata");
    const metadata = await getSpreadsheetMetadata(spreadsheetId, token);
    console.log(`Metadata received with ${metadata.sheets.length} sheets`);

    // Find or create main attendance sheet
    const { exists: sheetExists, sheetId: attendanceSheetId } = findSheet(
      metadata,
      sheetName,
    );

    if (!sheetExists) {
      sendResponse({
        success: false,
        error: `Sheet "${sheetName}" doesn't exist`,
      });
      return;
    }

    console.log(`Found main attendance sheet with ID ${attendanceSheetId}`);

    // Process list of names to add to the sheet
    const newNamesList = [];
    const newRows = [];

    for (const member of memberNames) {
      // TODO: Check if the name already exists in the sheet
      // For now, we'll just add all names as new rows
      newNamesList.push(member.name);
      newRows.push([member.name, member.gender || ""]);
    }

    // Append the new rows to the sheet
    if (newRows.length > 0) {
      console.log(`Appending ${newRows.length} new rows to the sheet`);
      const appendResponse = await appendRows(
        token,
        spreadsheetId,
        sheetName,
        newRows,
        DEBUG_MODE,
      );

      if (!appendResponse.ok) {
        const errorText = await appendResponse.text();
        throw new Error(`Failed to update sheet with new names: ${errorText}`);
      }

      console.log(
        `Successfully added ${newRows.length} new names to attendance sheet.`,
      );
    } else {
      console.log("No new names to add to the sheet");
    }

    console.log("movedOutNames received:", movedOutNames);

    // Handle moved out members
    let movedOutProcessed = 0;
    if (movedOutNames && movedOutNames.length > 0) {
      console.log(`Processing ${movedOutNames.length} moved out members`);

      // Import moved out processing function
      const { processMovedOutMembers } = movedOutUtils;

      // Process moved out members
      const { processed, errors } = await processMovedOutMembers(
        token,
        spreadsheetId,
        metadata,
        sheetName,
        moveOutsSheetName,
        movedOutNames,
        DEBUG_MODE,
      );

      movedOutProcessed = processed;

      if (errors.length > 0) {
        console.warn("Errors while processing moved out members:", errors);
      }
    }

    // After all operations, sort the main attendance sheet
    if (attendanceSheetId && !DEBUG_MODE) {
      console.log("Sorting the attendance sheet");
      const sortResponse = await sortSheet(
        token,
        spreadsheetId,
        attendanceSheetId,
      );

      if (!sortResponse.ok) {
        console.warn("Failed to sort attendance sheet");
      } else {
        console.log("Successfully sorted attendance sheet");
      }
    }

    // Build response message
    let responseMessage = "";
    if (newNamesList.length > 0) {
      responseMessage += `Added ${newNamesList.length} new names. `;
    } else {
      responseMessage += "No new names added. ";
    }

    if (movedOutProcessed > 0) {
      responseMessage += `Moved ${movedOutProcessed} members to "${moveOutsSheetName}" sheet.`;
    }

    // Log the final outcome for debugging
    console.log("Final outcome:");
    console.log(`- New names added: ${newNamesList.length}`);
    console.log(
      `- Names moved to '${moveOutsSheetName}': ${movedOutProcessed}`,
    );
    if (newNamesList.length > 0) {
      console.log("New names:", newNamesList);
    }
    if (movedOutNames && movedOutNames.length > 0) {
      console.log(
        "Moved out names:",
        movedOutNames.map((m) => m.name || m),
      );
    }

    sendResponse({
      success: true,
      message: responseMessage,
      newNames: newNamesList,
      movedOutCount: movedOutProcessed,
    });
  } catch (error) {
    console.error("Error updating sheet with names:", error);
    sendResponse({ success: false, error: error.message });
  }
}
