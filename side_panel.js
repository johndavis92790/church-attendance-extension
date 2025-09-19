import { findMovedOutMembers } from "./moved_out_utils.js";

document.addEventListener("DOMContentLoaded", function () {
  // DOM elements
  const authorizeButton = document.getElementById("authorize-button");
  const sheetInfoText = document.getElementById("sheet-info");
  const attendanceContainer = document.getElementById("attendance-container");
  const extractContainer = document.getElementById("extract-container");
  const applyAttendanceButton = document.getElementById(
    "apply-attendance-button",
  );
  const resetButton = document.getElementById("reset-button");
  const statusDiv = document.getElementById("status");
  const extractedNamesDiv = document.getElementById("extracted-names");
  const paginationInfoDiv = document.getElementById("pagination-info");

  // Stats elements
  const currentPageCountElement = document.getElementById("current-page-count");
  const newlyAddedCountElement = document.getElementById("newly-added-count");
  const totalUniqueCountElement = document.getElementById("total-unique-count");

  // Hardcoded values
  const spreadsheetId = "1GcL6fnfT2VoXqQOyVEcD2gsW2wl87HC6TcikJ89RIps";
  const sheetName = "attendance test 2";
  const moveOutsSheetName = "Move Outs 2";

  // Store current Google Sheets members for comparison
  let currentSheetMembers = [];

  // Check if already authorized and initialize UI
  initializeUI();

  function initializeUI() {
    chrome.storage.local.get(["token", "attendanceData"], function (data) {
      if (data.token) {
        // Update button text for re-auth case
        authorizeButton.textContent = "Re-connect & Load Attendance Data";
        sheetInfoText.classList.remove("hidden");

        // If we already have attendance data, show the attendance and extract containers
        if (data.attendanceData && data.attendanceData.length > 0) {
          showAttendanceForm();
          showExtractForm();
        }
      }
    });
  }

  // Event listeners
  authorizeButton.addEventListener("click", authorizeAndLoadData);
  applyAttendanceButton.addEventListener("click", applyAttendance);
  document
    .getElementById("extract-names-button")
    .addEventListener("click", extractNames);
  resetButton.addEventListener("click", resetData);

  // Handle connecting to Google account and loading attendance data
  function authorizeAndLoadData() {
    updateStatus("Connecting to Google...");

    // First authorize with Google
    chrome.runtime.sendMessage({ action: "authorize" }, function (response) {
      if (chrome.runtime.lastError) {
        updateStatus("Error: " + chrome.runtime.lastError.message, true);
        return;
      }

      if (response && response.success) {
        updateStatus("Connected to Google. Loading sheet data...");

        // Then fetch sheet data
        chrome.runtime.sendMessage(
          { action: "fetchSheetData", spreadsheetId, sheetName },
          function (sheetResponse) {
            if (chrome.runtime.lastError) {
              updateStatus("Error: " + chrome.runtime.lastError.message, true);
              return;
            }

            if (sheetResponse && sheetResponse.success) {
              // Save current sheet members for moved out detection
              if (sheetResponse.data && sheetResponse.data.members) {
                currentSheetMembers = sheetResponse.data.members;
                console.log(
                  `Stored ${currentSheetMembers.length} members from sheet for comparison`,
                );
              }

              updateStatus("Sheet data loaded successfully!");
              showAttendanceForm();
              showExtractForm();
            } else {
              updateStatus(
                "Error loading sheet data: " +
                  (sheetResponse && sheetResponse.error
                    ? sheetResponse.error
                    : "Unknown error"),
                true,
              );
            }
          },
        );
      } else {
        updateStatus(
          "Error connecting to Google: " +
            (response && response.error ? response.error : "Unknown error"),
          true,
        );
      }
    });
  }

  // Show the attendance form
  function showAttendanceForm() {
    attendanceContainer.classList.remove("hidden");
    chrome.storage.local.get("attendanceData", function (data) {
      if (data.attendanceData && data.attendanceData.length > 0) {
        displayAttendanceData(data.attendanceData);
      }
    });
  }

  // Show the extract form
  function showExtractForm() {
    extractContainer.classList.remove("hidden");
  }

  // Display attendance data
  function displayAttendanceData(data) {
    const tableBody = document.getElementById("attendance-data");
    tableBody.innerHTML = "";

    data.forEach(function (item) {
      const row = document.createElement("tr");

      const nameCell = document.createElement("td");
      nameCell.textContent = item.name;
      row.appendChild(nameCell);

      const dateCell = document.createElement("td");
      dateCell.textContent = item.date || "N/A";
      row.appendChild(dateCell);

      tableBody.appendChild(row);
    });
  }

  // Extract names from the church website
  function extractNames() {
    updateStatus("Extracting names from page...");

    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (!tabs || tabs.length === 0) {
        updateStatus("No active tab found", true);
        return;
      }

      // With ES modules, we need to inject the function as a string
      chrome.scripting.executeScript(
        {
          target: { tabId: tabs[0].id },
          func: () => {
            // This function runs in the context of the web page
            function extractNamesFromPage() {
              try {
                // Check if we're on the right page
                if (!document.querySelector(".directory-members")) {
                  return [];
                }

                const membersElements = document.querySelectorAll(".member");
                const extractedMembers = [];
                const uniqueNames = new Set();

                membersElements.forEach((memberElement) => {
                  const nameElement =
                    memberElement.querySelector(".member-name");
                  if (nameElement && nameElement.textContent) {
                    const name = nameElement.textContent.trim();
                    if (name && !uniqueNames.has(name)) {
                      uniqueNames.add(name);

                      // Extract gender if possible
                      let gender = "";
                      const genderElement =
                        memberElement.querySelector(".gender");
                      if (genderElement) {
                        gender = genderElement.textContent.trim();
                      }

                      extractedMembers.push({ name, gender });
                    }
                  }
                });

                console.log(
                  `Extracted ${extractedMembers.length} names from the page`,
                );
                return extractedMembers;
              } catch (error) {
                console.error("Error extracting names:", error);
                return [];
              }
            }

            // Execute the function and return the result
            return extractNamesFromPage();
          },
        },
        (results) => {
          if (chrome.runtime.lastError) {
            updateStatus("Error: " + chrome.runtime.lastError.message, true);
            return;
          }

          if (!results || results.length === 0 || !results[0].result) {
            updateStatus("No names found on the page", true);
            return;
          }

          const extractedMembers = results[0].result;

          if (extractedMembers.length === 0) {
            updateStatus("No names found on the page", true);
            return;
          }

          updateStatus(`Found ${extractedMembers.length} names on the page`);
          displayExtractedNames(extractedMembers);

          // Store the extracted names
          chrome.storage.local.set(
            { memberNames: extractedMembers },
            function () {
              console.log("Stored extracted names in local storage");
            },
          );

          // Update stats
          updateStats(extractedMembers.length);

          // Check for moved out members
          const movedOutMembers = detectMovedOutMembers(
            extractedMembers,
            currentSheetMembers,
          );
          if (movedOutMembers && movedOutMembers.length > 0) {
            updateStatus(
              `Found ${movedOutMembers.length} members who have moved out`,
              false,
              "warning",
            );
            console.log("Moved out members:", movedOutMembers);
          }
        },
      );
    });
  }

  // Function that uses the imported findMovedOutMembers function
  function detectMovedOutMembers(websiteNames, sheetMembers) {
    console.log("Finding moved out members...");
    console.log("Website names:", websiteNames);
    console.log("Sheet members:", sheetMembers);

    if (
      !websiteNames ||
      !sheetMembers ||
      websiteNames.length === 0 ||
      sheetMembers.length === 0
    ) {
      console.log("Missing data to find moved out members");
      return [];
    }

    // Use the imported function from moved_out_utils.js
    const movedOutMembers = findMovedOutMembers(websiteNames, sheetMembers);
    console.log(`Found ${movedOutMembers.length} moved out members`);
    return movedOutMembers;
  }

  // Apply attendance data to Google Sheet
  function applyAttendance() {
    chrome.storage.local.get("memberNames", function (data) {
      if (!data.memberNames || data.memberNames.length === 0) {
        updateStatus("No member names available", true);
        return;
      }

      updateStatus("Updating attendance sheet...");

      // Find moved out members
      let movedOutMembers = [];
      if (currentSheetMembers && currentSheetMembers.length > 0) {
        movedOutMembers = detectMovedOutMembers(
          data.memberNames,
          currentSheetMembers,
        );
        if (movedOutMembers.length > 0) {
          console.log(`Found ${movedOutMembers.length} moved out members`);
          console.log("Moved out members:", movedOutMembers);
        }
      }

      // Send the names to the background script
      chrome.runtime.sendMessage(
        {
          action: "updateSheet",
          names: data.memberNames,
          movedOutNames: movedOutMembers,
        },
        function (response) {
          if (chrome.runtime.lastError) {
            updateStatus("Error: " + chrome.runtime.lastError.message, true);
            return;
          }

          if (response && response.success) {
            let statusMessage = response.message;

            // Add moved out count to status if applicable
            if (response.movedOutCount > 0) {
              statusMessage += ` Processed ${response.movedOutCount} moved out members.`;
            }

            updateStatus(statusMessage);

            // Update newly added count
            if (response.newNames) {
              newlyAddedCountElement.textContent = response.newNames.length;
            }
          } else {
            updateStatus(
              "Error updating sheet: " +
                (response && response.error ? response.error : "Unknown error"),
              true,
            );
          }
        },
      );
    });
  }

  // Reset stored data
  function resetData() {
    chrome.storage.local.remove(
      ["token", "attendanceData", "memberNames", "sheetData"],
      function () {
        updateStatus("Data reset successfully");
        attendanceContainer.classList.add("hidden");
        extractContainer.classList.add("hidden");
        authorizeButton.textContent = "Connect to Google";
        sheetInfoText.classList.add("hidden");
        extractedNamesDiv.innerHTML = "";
        currentPageCountElement.textContent = "0";
        newlyAddedCountElement.textContent = "0";
        totalUniqueCountElement.textContent = "0";
        paginationInfoDiv.classList.add("hidden");
        currentSheetMembers = [];
      },
    );
  }

  // Display extracted names
  function displayExtractedNames(members) {
    extractedNamesDiv.innerHTML = "";

    // Create a table to display the names
    const table = document.createElement("table");
    table.className = "names-table";

    // Add table header
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Name", "Gender"].forEach((text) => {
      const th = document.createElement("th");
      th.textContent = text;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Add table body
    const tbody = document.createElement("tbody");
    members.forEach((member) => {
      const row = document.createElement("tr");

      const nameCell = document.createElement("td");
      nameCell.textContent = member.name;
      row.appendChild(nameCell);

      const genderCell = document.createElement("td");
      genderCell.textContent = member.gender || "";
      row.appendChild(genderCell);

      tbody.appendChild(row);
    });
    table.appendChild(tbody);

    extractedNamesDiv.appendChild(table);
    paginationInfoDiv.classList.remove("hidden");
  }

  // Update stats
  function updateStats(currentPageCount) {
    currentPageCountElement.textContent = currentPageCount;

    chrome.storage.local.get("attendanceData", function (data) {
      const totalUnique = data.attendanceData ? data.attendanceData.length : 0;
      totalUniqueCountElement.textContent = totalUnique;
    });
  }

  // Update status message
  function updateStatus(message, isError = false, type = "") {
    statusDiv.textContent = message;
    statusDiv.className = "status";

    if (isError) {
      statusDiv.classList.add("error");
    } else if (type === "warning") {
      statusDiv.classList.add("warning");
    } else {
      statusDiv.classList.add("success");
    }
  }
});
