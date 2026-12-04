# Billet Billy

## Google Sheets setup

The app reads settings from the Google Sheet and appends saved estimates to it. Quote drafts remain in the current browser. Settings are read-only in the app; edit them in the Sheet and use **Connect / refresh Google Sheet** to reload.

### Sheet tabs and headers

Create these three tabs with the exact names and header rows below.

**Stock**

```text
id, material, length, diameter, unit, price, inStock, notes
```

Use unique IDs, positive length and diameter, units `in` or `mm`, non-negative prices, and `TRUE`/`FALSE` for `inStock`. The optional `notes` column is for your reference and is ignored by the app.

**Parameters**

```text
key, value, units, notes
```

Add one row for each of these keys:

```text
hourlyRate
rushPercent
materialMarkup
holeSecondsPerMm
threadSecondsPerMm
externalThreadSecondsPerMm
hexSecondsPerMm
firstArticlePenaltyPercent
learningDecayRate
maxBatchSpeedupPercent
batchSpeedupHalfLifeQty
materialRemovalRate:<exact material name>
```

Add one `materialRemovalRate:<exact material name>` row for every material in Stock. Values must be numeric; material removal rates and `batchSpeedupHalfLifeQty` must be greater than zero.

The `units` and `notes` columns document the settings for people editing the Sheet; the app reads only `key` and `value`.

`materialMarkup` is a percentage added to prorated raw Stock cost before it is included in an estimate; for example, 10 adds $10 to $100 of raw material. It does not affect labor or setup.

The Stock and Parameters tabs are seeded with the app's existing example values. Each example row is marked `PLACEHOLDER`; replace and verify the prices, availability, and rates before using the app for customer quotes. The `notes` columns are informational and ignored by the app.

**Estimates**

```text
createdAt, estimateNumber, customer, partName, quantity, material, length, diameter, unit, stockId, stockMaterial, stockLength, stockDiameter, stockUnit, stockPrice, materialCost, laborCost, rushCost, customToolingCost, pitaCost, setupCost, totalCost, notes, quoteData
```

The app appends one row per estimate. `quoteData` contains the quote fields as JSON; pasted part images are not stored in the Sheet.

Enter an `estimateNumber` beside **Save estimate to Sheet** and choose **Retrieve** to print or save that estimate as a PDF. Retrieved PDFs use the saved row's totals, so later setting changes do not alter historical prices. Since the Sheet does not store pasted images or alternate-quantity totals, retrieved PDFs omit those.

### Google Cloud configuration

1. In Google Cloud, enable the **Google Sheets API**.
2. Create an OAuth client ID for a **Web application**. Add the deployed app origin to its authorized JavaScript origins. This app's consent screen is configured for **Internal** access, so only users in the Google Workspace organization can sign in.
3. Keep the workbook restricted; do **not** set it to “Anyone with the link.” Share it with the Google accounts that should use the app. Give those accounts Editor access if they need to save estimates.
4. `GOOGLE_OAUTH_CLIENT_ID` near the top of the script in `index.html` is set to the client ID for `https://wjwestwood.github.io`. The client ID is browser-visible and is not a secret; update it if the OAuth client changes.
5. Serve the app from HTTPS (or localhost during development), then connect to the Sheet with Google sign-in.

The app uses Google sign-in to read settings and append estimates, keeping the workbook private. Each user must approve the Sheets access request; users who save estimates need Editor permission. Google’s Sheets OAuth scope is broad and can grant access to spreadsheets available to the signed-in account, not only this workbook. Review the consent prompt and use an account appropriate for that access. The app keeps the access token in memory only. Estimate rows may contain customer and part information, so limit workbook access appropriately.
