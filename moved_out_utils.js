// Utilities for handling moved out church members

/**
 * Process moved out members - move them from attendance sheet to moved out sheet
 * @param {string} token - OAuth token
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {Object} metadata - Spreadsheet metadata
 * @param {string} attendanceSheetName - Name of the main attendance sheet
 * @param {string} moveOutsSheetName - Name of the sheet for moved out members
 * @param {Array<Object>} movedOutNames - Array of moved out member objects
 * @param {boolean} debugMode - If true, simulates API calls without making changes
 * @returns {Promise<{processed: number, errors: Array<string>}>}
 */
async function processMovedOutMembers(
  token,
  spreadsheetId,
  metadata,
  attendanceSheetName,
  moveOutsSheetName,
  movedOutNames,
  debugMode = false,
) {
  // Import necessary functions from sheets_api.js
  const {
    fetchSheetData,
    findSheet,
    createSheet,
    addHeaderRow,
    appendRows,
    deleteRows,
  } = await import("./sheets_api.js");

  console.log(`Processing ${movedOutNames.length} moved out members`);
  console.log(
    "Moved out names:",
    movedOutNames.map((m) => m.name),
  );

  if (!movedOutNames || movedOutNames.length === 0) {
    return { processed: 0, errors: [] };
  }

  const errors = [];
  let processedCount = 0;

  try {
    // 1. Get the current data from the attendance sheet to find rows to remove
    console.log(`Fetching current data from ${attendanceSheetName} sheet`);
    const attendanceValues = await fetchSheetData(
      spreadsheetId,
      attendanceSheetName,
      token,
    );

    // 2. Find the sheetId for the attendance sheet
    let attendanceSheetId = null;
    console.log(`Looking for sheet '${attendanceSheetName}' in metadata`);

    const { exists: attendanceSheetExists, sheetId: foundAttendanceSheetId } =
      findSheet(metadata, attendanceSheetName);

    if (!attendanceSheetExists) {
      throw new Error(
        `Attendance sheet '${attendanceSheetName}' not found in metadata`,
      );
    }

    attendanceSheetId = foundAttendanceSheetId;
    console.log(`Found attendance sheet with ID: ${attendanceSheetId}`);

    // 3. Create a set of moved out names for lookup
    const movedOutNamesSet = new Set(
      movedOutNames.map((member) => member.name),
    );

    // 4. Find the rows to delete (skip header row)
    const rowsToDelete = [];
    const movedOutMatchMap = new Map(); // Track which names were found

    console.log(
      `Attendance sheet has ${attendanceValues.length} rows (including header)`,
    );
    if (attendanceValues.length > 1) {
      console.log(
        "First few names in attendance sheet:",
        attendanceValues
          .slice(1, Math.min(6, attendanceValues.length))
          .map((row) => row[0] || "empty")
          .join(", "),
      );
    }

    console.log(
      "Looking for moved out names:",
      Array.from(movedOutNamesSet).join(", "),
    );

    // Find rows to delete in the attendance sheet
    for (let i = 1; i < attendanceValues.length; i++) {
      if (
        attendanceValues[i][0] &&
        movedOutNamesSet.has(attendanceValues[i][0])
      ) {
        rowsToDelete.push(i);
        movedOutMatchMap.set(attendanceValues[i][0], true);
        console.log(
          `Found moved out name '${attendanceValues[i][0]}' at row ${i}`,
        );
      }
    }

    // Check for moved out names that weren't found
    for (const movedOutName of movedOutNamesSet) {
      if (!movedOutMatchMap.has(movedOutName)) {
        console.log(
          `WARNING: Moved out name '${movedOutName}' was not found in the attendance sheet`,
        );
      }
    }

    // 5. Check if "Move Outs 2" sheet exists or create it
    console.log(`Checking if '${moveOutsSheetName}' sheet exists`);
    const { exists: moveOutsSheetExists, sheetId: moveOutsSheetId } = findSheet(
      metadata,
      moveOutsSheetName,
    );

    let actualMoveOutsSheetId = moveOutsSheetId;

    // Create the sheet if it doesn't exist
    if (!moveOutsSheetExists) {
      console.log(`Sheet '${moveOutsSheetName}' doesn't exist, creating it`);

      try {
        const { sheetId } = await createSheet(
          token,
          spreadsheetId,
          moveOutsSheetName,
          debugMode,
        );
        actualMoveOutsSheetId = sheetId;
        console.log(
          `Created '${moveOutsSheetName}' sheet with ID ${actualMoveOutsSheetId}`,
        );

        // Add header row
        const headerRow = ["Name", "Gender", "Date Moved Out"];
        console.log(`Adding header row to '${moveOutsSheetName}' sheet`);

        const addHeaderResponse = await addHeaderRow(
          token,
          spreadsheetId,
          moveOutsSheetName,
          headerRow,
          debugMode,
        );

        if (!addHeaderResponse.ok) {
          const errorText = await addHeaderResponse.text();
          console.warn(`Failed to add header row: ${errorText}`);
          errors.push(`Failed to add header row: ${errorText}`);
        }
      } catch (error) {
        console.error(`Error creating '${moveOutsSheetName}' sheet:`, error);
        errors.push(`Error creating sheet: ${error.message}`);
        throw error; // Re-throw to stop processing
      }
    } else {
      console.log(
        `Found existing '${moveOutsSheetName}' sheet with ID ${actualMoveOutsSheetId}`,
      );
    }

    // 6. Now delete the rows from the attendance sheet
    if (rowsToDelete.length > 0) {
      console.log(`Deleting ${rowsToDelete.length} rows from attendance sheet`);

      try {
        const deleteResponse = await deleteRows(
          token,
          spreadsheetId,
          attendanceSheetId,
          rowsToDelete,
          debugMode,
        );

        if (!deleteResponse.ok) {
          const errorText = await deleteResponse.text();
          console.warn(`Failed to delete rows: ${errorText}`);
          errors.push(`Failed to delete rows: ${errorText}`);
        } else {
          console.log(
            `Successfully removed ${rowsToDelete.length} members from attendance sheet`,
          );
        }
      } catch (error) {
        console.error("Error deleting rows:", error);
        errors.push(`Error deleting rows: ${error.message}`);
        // Continue processing to add to moved out sheet even if delete fails
      }
    } else {
      console.log("No rows to delete from attendance sheet");
    }

    // 7. Add the moved out members to the "Move Outs 2" sheet
    console.log(
      `Preparing to add ${movedOutNames.length} moved out members to '${moveOutsSheetName}' sheet`,
    );

    // Current date for the moved out timestamp
    const today = new Date();
    const formattedDate = `${today.getMonth() + 1}/${today.getDate()}/${today.getFullYear()}`;

    // Create rows for moved out members with date
    const movedOutRows = movedOutNames.map((member) => [
      member.name,
      member.gender || "",
      formattedDate,
    ]);

    try {
      console.log(
        `Appending ${movedOutRows.length} moved out members to '${moveOutsSheetName}' sheet`,
      );

      const appendResponse = await appendRows(
        token,
        spreadsheetId,
        moveOutsSheetName,
        movedOutRows,
        debugMode,
      );

      if (!appendResponse.ok) {
        const errorText = await appendResponse.text();
        console.warn(`Failed to append moved out members: ${errorText}`);
        errors.push(`Failed to append moved out members: ${errorText}`);
      } else {
        processedCount = movedOutRows.length;
        console.log(
          `Successfully added ${processedCount} moved out members to '${moveOutsSheetName}' sheet`,
        );
      }
    } catch (error) {
      console.error("Error appending moved out members:", error);
      errors.push(`Error appending moved out members: ${error.message}`);
    }
  } catch (error) {
    console.error("Error processing moved out members:", error);
    errors.push(`Error processing moved out members: ${error.message}`);
  }

  return {
    processed: processedCount,
    errors,
  };
}

/**
 * Compare names from website with names in Google Sheet to find moved out members
 * @param {Array<Object>} websiteNames - Names extracted from church website
 * @param {Array<Object>} sheetMembers - Members from Google Sheet
 * @returns {Array<Object>} - Array of moved out members
 */
function findMovedOutMembers(websiteNames, sheetMembers) {
  if (
    !websiteNames ||
    !sheetMembers ||
    websiteNames.length === 0 ||
    sheetMembers.length === 0
  ) {
    return [];
  }

  // Create a set of names from the church website for quick lookup
  const websiteNamesSet = new Set(websiteNames.map((member) => member.name));

  console.log(
    `Looking for moved out members: comparing ${sheetMembers.length} sheet members with ${websiteNames.length} website members`,
  );
  console.log(
    "First few sheet members:",
    sheetMembers.slice(0, 5).map((m) => m.name),
  );
  console.log(
    "First few website members:",
    websiteNames.slice(0, 5).map((m) => m.name),
  );

  // Find members in the sheet that are not on the website
  const movedOutMembers = sheetMembers.filter((sheetMember) => {
    const isMovedOut = !websiteNamesSet.has(sheetMember.name);
    if (isMovedOut) {
      console.log(
        `Member '${sheetMember.name}' is in sheet but not on website - marking as moved out`,
      );
    }
    return isMovedOut;
  });

  if (movedOutMembers.length > 0) {
    console.log(
      `Found ${movedOutMembers.length} members who have moved out:`,
      movedOutMembers,
    );
  } else {
    console.log("No moved out members found");
  }

  return movedOutMembers;
}

// Export all functions
export { processMovedOutMembers, findMovedOutMembers };
