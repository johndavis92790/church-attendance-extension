// Google Sheets API utility functions

/**
 * Fetches and processes data from a Google Sheet
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {string} sheetName - Name of the sheet to fetch from
 * @param {string} token - OAuth token for Google Sheets API
 * @returns {Promise<Array>} - Array of data from the sheet
 */
async function fetchSheetData(spreadsheetId, sheetName, token) {
  try {
    const fetchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetName)}`;
    const response = await fetch(fetchUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch sheet data: ${errorText}`);
    }

    const data = await response.json();
    return data.values || [];
  } catch (error) {
    console.error("Error fetching sheet data:", error);
    throw error;
  }
}

/**
 * Process sheet data into a structured format
 * @param {Array} values - Raw values from Google Sheet
 * @returns {Object} - Processed data with headers and members
 */
function processSheetData(values) {
  if (!values || values.length < 1) {
    return { headers: [], members: [] };
  }

  const headers = values[0];
  const members = [];

  // Skip the header row and process each member
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row[0]) continue; // Skip empty rows

    const member = {
      name: row[0],
      gender: row[1] || "",
    };

    // Add attendance dates (starting from column 2)
    for (let j = 2; j < headers.length; j++) {
      if (headers[j]) {
        member[headers[j]] = row[j] || "";
      }
    }

    members.push(member);
  }

  return {
    headers,
    members,
  };
}

/**
 * Get metadata for a spreadsheet
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {string} token - OAuth token
 * @returns {Promise<Object>} - Spreadsheet metadata
 */
async function getSpreadsheetMetadata(spreadsheetId, token) {
  const metadataUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
  const response = await fetch(metadataUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to get spreadsheet metadata: ${errorText}`);
  }

  return await response.json();
}

/**
 * Sort a Google Sheet by the first column
 * @param {string} token - OAuth token
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {number} sheetId - ID of the specific sheet to sort
 * @returns {Promise<Response>} - API response
 */
async function sortSheet(token, spreadsheetId, sheetId) {
  console.log(`Sorting sheet with ID ${sheetId}`);

  const sortRequest = {
    requests: [
      {
        sortRange: {
          range: {
            sheetId: sheetId,
            startRowIndex: 1, // Skip header row
            startColumnIndex: 0,
          },
          sortSpecs: [
            {
              dimensionIndex: 0, // Sort by first column (names)
              sortOrder: "ASCENDING",
            },
          ],
        },
      },
    ],
  };

  const sortUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`;
  const sortResponse = await fetch(sortUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(sortRequest),
  });

  return sortResponse;
}

/**
 * Check if a sheet exists in a spreadsheet
 * @param {Object} metadata - Spreadsheet metadata
 * @param {string} sheetName - Name of sheet to find
 * @returns {Object} - { exists: boolean, sheetId: number | null }
 */
function findSheet(metadata, sheetName) {
  let exists = false;
  let sheetId = null;

  if (metadata && metadata.sheets) {
    for (const sheet of metadata.sheets) {
      if (sheet.properties.title === sheetName) {
        exists = true;
        sheetId = sheet.properties.sheetId;
        break;
      }
    }
  }

  return { exists, sheetId };
}

/**
 * Create a new sheet in a spreadsheet
 * @param {string} token - OAuth token
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {string} sheetName - Name of the new sheet
 * @param {boolean} debugMode - If true, will simulate the API call
 * @returns {Promise<{response: Response, sheetId: number}>} - API response and new sheet ID
 */
async function createSheet(token, spreadsheetId, sheetName, debugMode = false) {
  const createSheetRequest = {
    requests: [
      {
        addSheet: {
          properties: {
            title: sheetName,
          },
        },
      },
    ],
  };

  const batchUpdateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`;
  console.log(
    `Creating new sheet '${sheetName}' via API call to ${batchUpdateUrl}`,
  );
  console.log(
    "Create sheet payload:",
    JSON.stringify(createSheetRequest, null, 2),
  );

  let createSheetResponse;
  if (!debugMode) {
    createSheetResponse = await fetch(batchUpdateUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(createSheetRequest),
    });
  } else {
    console.log("DEBUG MODE: Skipping actual sheet creation");
    createSheetResponse = new Response(
      JSON.stringify({
        replies: [
          {
            addSheet: {
              properties: {
                sheetId: 99999,
                title: sheetName,
              },
            },
          },
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (!createSheetResponse.ok) {
    const errorText = await createSheetResponse.text();
    throw new Error(`Failed to create sheet: ${errorText}`);
  }

  const createSheetResult = await createSheetResponse.json();
  const sheetId = createSheetResult.replies[0].addSheet.properties.sheetId;

  return { response: createSheetResponse, sheetId };
}

/**
 * Add a header row to a sheet
 * @param {string} token - OAuth token
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {string} sheetName - Name of the sheet
 * @param {Array<string>} headerRow - Array of header values
 * @param {boolean} debugMode - If true, will simulate the API call
 * @returns {Promise<Response>} - API response
 */
async function addHeaderRow(
  token,
  spreadsheetId,
  sheetName,
  headerRow,
  debugMode = false,
) {
  const addHeaderUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetName)}!A1:${String.fromCharCode(65 + headerRow.length - 1)}1?valueInputOption=RAW`;

  let addHeaderResponse;
  if (!debugMode) {
    addHeaderResponse = await fetch(addHeaderUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        values: [headerRow],
        majorDimension: "ROWS",
      }),
    });
  } else {
    console.log("DEBUG MODE: Skipping actual header row addition");
    addHeaderResponse = new Response(
      JSON.stringify({ updates: { updatedCells: headerRow.length } }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  return addHeaderResponse;
}

/**
 * Append rows to a sheet
 * @param {string} token - OAuth token
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {string} sheetName - Name of the sheet
 * @param {Array<Array<any>>} rows - Rows to append
 * @param {boolean} debugMode - If true, will simulate the API call
 * @returns {Promise<Response>} - API response
 */
async function appendRows(
  token,
  spreadsheetId,
  sheetName,
  rows,
  debugMode = false,
) {
  if (rows.length === 0) {
    return new Response(JSON.stringify({ updates: { updatedRows: 0 } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetName)}!A2:append?valueInputOption=USER_ENTERED`;

  let appendResponse;
  if (!debugMode) {
    appendResponse = await fetch(appendUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        values: rows,
        majorDimension: "ROWS",
      }),
    });
  } else {
    console.log("DEBUG MODE: Skipping actual row append");
    appendResponse = new Response(
      JSON.stringify({
        spreadsheetId: spreadsheetId,
        updates: { updatedRows: rows.length },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  return appendResponse;
}

/**
 * Delete rows from a sheet
 * @param {string} token - OAuth token
 * @param {string} spreadsheetId - ID of the spreadsheet
 * @param {number} sheetId - ID of the specific sheet
 * @param {Array<number>} rowIndices - Array of row indices to delete (0-based)
 * @param {boolean} debugMode - If true, will simulate the API call
 * @returns {Promise<Response>} - API response
 */
async function deleteRows(
  token,
  spreadsheetId,
  sheetId,
  rowIndices,
  debugMode = false,
) {
  if (rowIndices.length === 0) {
    return new Response(JSON.stringify({ replies: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Sort in descending order to avoid index shifting when deleting
  rowIndices.sort((a, b) => b - a);

  // Prepare the delete requests
  const deleteRequests = rowIndices.map((rowIndex) => ({
    deleteDimension: {
      range: {
        sheetId: sheetId,
        dimension: "ROWS",
        startIndex: rowIndex,
        endIndex: rowIndex + 1,
      },
    },
  }));

  const batchUpdateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`;
  console.log(
    "Deleting rows with payload:",
    JSON.stringify(
      {
        requests: deleteRequests,
      },
      null,
      2,
    ),
  );

  let deleteResponse;
  if (!debugMode) {
    deleteResponse = await fetch(batchUpdateUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: deleteRequests,
      }),
    });
  } else {
    console.log("DEBUG MODE: Skipping actual row deletion");
    deleteResponse = new Response(JSON.stringify({ replies: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  return deleteResponse;
}

// Export all functions
export {
  fetchSheetData,
  processSheetData,
  getSpreadsheetMetadata,
  sortSheet,
  findSheet,
  createSheet,
  addHeaderRow,
  appendRows,
  deleteRows,
};
