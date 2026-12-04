const APP_PASSWORD_PROPERTY = "APP_PASSWORD";
const SPREADSHEET_ID_PROPERTY = "SPREADSHEET_ID";
const ALLOWED_ORIGIN_PROPERTY = "ALLOWED_ORIGIN";
const APP_SESSION_TTL_SECONDS = 21600;
const APP_SESSION_CACHE_PREFIX = "billet-billy-session:";
const STOCK_SHEET_TAB = "Stock";
const PARAMETERS_SHEET_TAB = "Parameters";
const ESTIMATES_SHEET_TAB = "Estimates";
const ESTIMATE_HEADERS = [
  "createdAt", "estimateNumber", "customer", "partName", "quantity", "material",
  "length", "diameter", "unit", "stockId", "stockMaterial", "stockLength",
  "stockDiameter", "stockUnit", "stockPrice", "materialCost", "laborCost",
  "rushCost", "customToolingCost", "pitaCost", "setupCost", "totalCost",
  "notes", "quoteData"
];

function doGet(event) {
  if (event && event.parameter && event.parameter.bridge === "1") {
    const bridge = HtmlService.createTemplateFromFile("Bridge");
    bridge.allowedParentOrigin = getAllowedOrigin_();
    return bridge.evaluate()
      .setTitle("Billet Billy Sheets bridge")
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return HtmlService.createHtmlOutput("This Apps Script project provides the Billet Billy Sheets connection.");
}

function authenticateApp(password) {
  const expectedPassword = PropertiesService.getScriptProperties().getProperty(APP_PASSWORD_PROPERTY);
  if (!expectedPassword) {
    throw new Error("Set APP_PASSWORD in the Apps Script project properties first.");
  }
  if (typeof password !== "string" || password !== expectedPassword) {
    throw new Error("Incorrect app password.");
  }

  const token = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  CacheService.getScriptCache().put(APP_SESSION_CACHE_PREFIX + token, "valid", APP_SESSION_TTL_SECONDS);
  return { token: token };
}

function validateAppSession(token) {
  return Boolean(token && CacheService.getScriptCache().get(APP_SESSION_CACHE_PREFIX + token) === "valid");
}

function getSheetSettings(token) {
  requireAppSession_(token);
  const spreadsheet = getSpreadsheet_();
  return {
    stockValues: getSheetValues_(spreadsheet, STOCK_SHEET_TAB, 7),
    parameterValues: getSheetValues_(spreadsheet, PARAMETERS_SHEET_TAB, 2)
  };
}

function appendEstimate(token, row) {
  requireAppSession_(token);
  if (!Array.isArray(row) || row.length !== ESTIMATE_HEADERS.length) {
    throw new Error("Estimate data must contain exactly 24 columns.");
  }

  const estimateNumber = String(row[1] || "").trim();
  if (!estimateNumber) throw new Error("Estimate number is required.");
  if (typeof row[23] !== "string") throw new Error("Estimate quoteData must be JSON text.");
  try {
    const quoteData = JSON.parse(row[23]);
    if (!quoteData || typeof quoteData !== "object" || Array.isArray(quoteData)) {
      throw new Error("Expected quote fields.");
    }
  } catch (error) {
    throw new Error("Estimate quoteData is invalid JSON.");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getEstimatesSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const existingNumbers = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
      if (existingNumbers.some(values => String(values[0] || "").trim().toUpperCase() === estimateNumber.toUpperCase())) {
        throw new Error(`${estimateNumber} is already in Estimates. Start a new quote before saving.`);
      }
    }
    const values = row.map(value => value == null ? "" : value);
    sheet.getRange(lastRow + 1, 1, 1, ESTIMATE_HEADERS.length).setValues([values]);
  } finally {
    lock.releaseLock();
  }
}

function getEstimateRow(token, estimateNumber) {
  requireAppSession_(token);
  const requestedNumber = String(estimateNumber || "").trim();
  if (!requestedNumber) throw new Error("Enter an estimate number to retrieve.");

  const sheet = getEstimatesSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error(`Estimate ${requestedNumber} was not found in the Estimates tab.`);

  const matches = sheet.getRange(2, 2, lastRow - 1, 1).getValues()
    .reduce((rows, values, index) => {
      if (String(values[0] || "").trim().toUpperCase() === requestedNumber.toUpperCase()) {
        rows.push(index + 2);
      }
      return rows;
    }, []);
  if (!matches.length) throw new Error(`Estimate ${requestedNumber} was not found in the Estimates tab.`);
  if (matches.length > 1) throw new Error(`Estimate ${requestedNumber} appears more than once in the Estimates tab.`);

  return sheet.getRange(matches[0], 1, 1, ESTIMATE_HEADERS.length).getValues()[0]
    .map(value => value instanceof Date ? value.toISOString() : value);
}

function requireAppSession_(token) {
  if (!validateAppSession(token)) {
    throw new Error("App session expired. Enter the app password again.");
  }
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROPERTY);
  if (!spreadsheetId) throw new Error("Set SPREADSHEET_ID in the Apps Script project properties first.");
  return SpreadsheetApp.openById(spreadsheetId);
}

function getAllowedOrigin_() {
  const origin = PropertiesService.getScriptProperties().getProperty(ALLOWED_ORIGIN_PROPERTY);
  if (!origin || !/^https:\/\/[a-z0-9.-]+$/i.test(origin)) {
    throw new Error("Set ALLOWED_ORIGIN to the HTTPS origin of the GitHub Pages app.");
  }
  return origin;
}

function getSheetValues_(spreadsheet, tabName, columnCount) {
  const sheet = spreadsheet.getSheetByName(tabName);
  if (!sheet) throw new Error(`Google Sheet tab '${tabName}' was not found.`);
  const lastRow = sheet.getLastRow();
  if (!lastRow) return [];
  return sheet.getRange(1, 1, lastRow, columnCount).getValues();
}

function getEstimatesSheet_() {
  const sheet = getSpreadsheet_().getSheetByName(ESTIMATES_SHEET_TAB);
  if (!sheet) throw new Error(`Google Sheet tab '${ESTIMATES_SHEET_TAB}' was not found.`);
  const headers = sheet.getRange(1, 1, 1, ESTIMATE_HEADERS.length).getDisplayValues()[0]
    .map(value => String(value).trim());
  if (JSON.stringify(headers) !== JSON.stringify(ESTIMATE_HEADERS)) {
    throw new Error(`Set the Estimates header row to exactly: ${ESTIMATE_HEADERS.join(", ")}.`);
  }
  return sheet;
}
