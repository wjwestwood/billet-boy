const APP_PASSWORD_PROPERTY = "APP_PASSWORD";
const SPREADSHEET_ID_PROPERTY = "SPREADSHEET_ID";
const ALLOWED_ORIGIN_PROPERTY = "ALLOWED_ORIGIN";
const ESTIMATE_IMAGE_FOLDER_PROPERTY = "ESTIMATE_IMAGE_FOLDER_ID";
const APP_SESSION_TTL_SECONDS = 21600;
const APP_SESSION_CACHE_PREFIX = "billet-billy-session:";
const MAX_ESTIMATE_IMAGE_BYTES = 3 * 1024 * 1024;
const ESTIMATE_IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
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
    bridge.allowedParentOrigins = getAllowedOrigins_();
    return bridge.evaluate()
      .setTitle("Billet Boy Sheets bridge")
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return HtmlService.createHtmlOutput("This Apps Script project provides the Billet Boy Sheets connection.");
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

function authorizeDriveAccess() {
  getEstimateImageFolder_();
}

function getSheetSettings(token) {
  requireAppSession_(token);
  const spreadsheet = getSpreadsheet_();
  return {
    stockValues: getSheetValues_(spreadsheet, STOCK_SHEET_TAB, 7),
    parameterValues: getSheetValues_(spreadsheet, PARAMETERS_SHEET_TAB, 2)
  };
}

function appendEstimate(token, row, imageDataUrl) {
  requireAppSession_(token);
  if (!Array.isArray(row) || row.length !== ESTIMATE_HEADERS.length) {
    throw new Error("Estimate data must contain exactly 24 columns.");
  }

  const estimateNumber = String(row[1] || "").trim();
  if (!estimateNumber) throw new Error("Estimate number is required.");
  if (typeof row[23] !== "string") throw new Error("Estimate quoteData must be JSON text.");
  let quoteData;
  try {
    quoteData = JSON.parse(row[23]);
    if (!quoteData || typeof quoteData !== "object" || Array.isArray(quoteData)) {
      throw new Error("Expected quote fields.");
    }
  } catch (error) {
    throw new Error("Estimate quoteData is invalid JSON.");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let imageFile = null;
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
    delete quoteData.partImageFileId;
    if (imageDataUrl) {
      imageFile = createEstimateImage_(estimateNumber, imageDataUrl);
      quoteData.partImageFileId = imageFile.getId();
    }
    values[23] = JSON.stringify(quoteData);
    sheet.getRange(lastRow + 1, 1, 1, ESTIMATE_HEADERS.length).setValues([values]);
  } catch (error) {
    if (imageFile) {
      try {
        imageFile.setTrashed(true);
      } catch (cleanupError) {
        console.error(`Could not remove the unreferenced image for estimate ${estimateNumber}.`, cleanupError);
      }
    }
    throw error;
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

function getEstimateImage(token, estimateNumber) {
  requireAppSession_(token);
  const row = getEstimateRow(token, estimateNumber);
  let quoteData;
  try {
    quoteData = JSON.parse(String(row[23] || ""));
  } catch (error) {
    throw new Error(`Estimate ${estimateNumber} has invalid quoteData JSON.`);
  }
  if (!quoteData || typeof quoteData !== "object" || Array.isArray(quoteData)) {
    throw new Error(`Estimate ${estimateNumber} has invalid quoteData.`);
  }
  const imageFileId = String(quoteData.partImageFileId || "").trim();
  if (!imageFileId) return "";

  const file = DriveApp.getFileById(imageFileId);
  if (file.isTrashed()) throw new Error(`The screenshot for estimate ${estimateNumber} is in the Drive trash.`);
  const folderId = getEstimateImageFolder_().getId();
  const parents = file.getParents();
  let belongsToEstimateFolder = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folderId) belongsToEstimateFolder = true;
  }
  if (!belongsToEstimateFolder) throw new Error("The estimate screenshot is not in the app's image folder.");

  const mimeType = file.getMimeType();
  if (!ESTIMATE_IMAGE_MIME_TYPES.includes(mimeType)) {
    throw new Error(`The screenshot for estimate ${estimateNumber} has an unsupported image type.`);
  }
  if (file.getSize() > MAX_ESTIMATE_IMAGE_BYTES) {
    throw new Error(`The screenshot for estimate ${estimateNumber} exceeds the 3 MB limit.`);
  }
  const imageBytes = file.getBlob().getBytes();
  return `data:${mimeType};base64,${Utilities.base64Encode(imageBytes)}`;
}

function requireAppSession_(token) {
  if (!validateAppSession(token)) {
    throw new Error("App session expired. Enter the app password again.");
  }
}

function createEstimateImage_(estimateNumber, dataUrl) {
  if (typeof dataUrl !== "string") throw new Error("Estimate screenshot must be a data URL.");
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error("Estimate screenshot must be a PNG, JPEG, WebP, or GIF image.");
  const mimeType = match[1];
  const encodedImage = match[2];
  if (encodedImage.length > Math.ceil(MAX_ESTIMATE_IMAGE_BYTES / 3) * 4) {
    throw new Error("Estimate screenshot exceeds the 3 MB limit.");
  }

  let imageBytes;
  try {
    imageBytes = Utilities.base64Decode(encodedImage);
  } catch (error) {
    throw new Error("Estimate screenshot contains invalid base64 data.");
  }
  if (!imageBytes.length || imageBytes.length > MAX_ESTIMATE_IMAGE_BYTES) {
    throw new Error("Estimate screenshot must be non-empty and no larger than 3 MB.");
  }

  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
  const safeEstimateNumber = estimateNumber.replace(/[^A-Za-z0-9._-]/g, "_");
  const blob = Utilities.newBlob(imageBytes, mimeType, `${safeEstimateNumber}.${extension}`);
  return getEstimateImageFolder_().createFile(blob);
}

function getEstimateImageFolder_() {
  const folderName = "Billet Boy Estimate Images";
  const properties = PropertiesService.getScriptProperties();
  const folderId = properties.getProperty(ESTIMATE_IMAGE_FOLDER_PROPERTY);
  if (folderId) {
    const folder = DriveApp.getFolderById(folderId);
    if (folder.isTrashed()) throw new Error("The app's estimate image folder is in the Drive trash.");
    if (folder.getName() !== folderName) folder.setName(folderName);
    return folder;
  }

  const folder = DriveApp.createFolder(folderName);
  properties.setProperty(ESTIMATE_IMAGE_FOLDER_PROPERTY, folder.getId());
  return folder;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROPERTY);
  if (!spreadsheetId) throw new Error("Set SPREADSHEET_ID in the Apps Script project properties first.");
  return SpreadsheetApp.openById(spreadsheetId);
}

function getAllowedOrigins_() {
  const configuredOrigins = PropertiesService.getScriptProperties().getProperty(ALLOWED_ORIGIN_PROPERTY);
  const origins = configuredOrigins ? configuredOrigins.split(",").map(origin => origin.trim()) : [];
  const isValidOrigin = origin =>
    /^https:\/\/[a-z0-9.-]+$/i.test(origin) ||
    origin === "http://127.0.0.1:3000";
  if (!origins.length || origins.some(origin => !origin || !isValidOrigin(origin)) ||
      new Set(origins).size !== origins.length) {
    throw new Error(
      "Set ALLOWED_ORIGIN to comma-separated HTTPS app origins and, only for local preview, http://127.0.0.1:3000."
    );
  }
  return origins;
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
