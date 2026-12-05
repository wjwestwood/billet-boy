# Billet Boy

## Google Sheets and Apps Script setup

The interface stays on GitHub Pages. A Google Apps Script web app runs as the Sheet owner and handles settings reads, estimate saves, and estimate retrieval. The Sheet remains private; visitors do not receive direct Sheets access. The app password is entered in the page and checked by Apps Script. Never put the password in this repository or in `index.html`.

### Configure the Apps Script project

1. Open the private spreadsheet and choose **Extensions → Apps Script**.
2. Replace the editor's `Code.gs` with this repository's `Code.gs`.
3. Add an HTML file named `Bridge` and paste in this repository's `Bridge.html`.
4. In **Project Settings → Script properties**, add:

   | Property | Value |
   | --- | --- |
   | `SPREADSHEET_ID` | The ID between `/d/` and `/edit` in the Sheet URL |
   | `APP_PASSWORD` | Any non-empty password you choose; a stronger, less guessable password is safer |
   | `ALLOWED_ORIGIN` | `https://wjwestwood.github.io` (origin only, no path or trailing slash) |

   Keep the password only in Script Properties and share it directly with intended users. Apps Script project editors can access the Sheet and the password, so grant editor access carefully.
   To use VS Code Live Preview on `http://127.0.0.1:3000`, set this property to `https://wjwestwood.github.io,http://127.0.0.1:3000` while previewing. The local origin is restricted to that exact loopback address and port; remove it from the property when finished.
5. In the Apps Script editor, select `authorizeDriveAccess` from the function dropdown and click **Run**. Approve the Drive authorization as the Sheet owner; this creates or renames the private `Billet Boy Estimate Images` folder in the owner's Drive. Apps Script uses the owner's Drive authorization, but does not share the images publicly.
6. Choose **Deploy → New deployment → Web app**. Set **Execute as** to you (the Sheet owner). Approve any requested Sheets access as the owner. To avoid Google sign-in, choose **Anyone** if your Workspace permits it. The app password will gate the Sheet and image operations. If your organization disallows public deployments, choose the organization-only option; users may then also need to sign in to Google.
7. Copy the deployed web app URL ending in `/exec` and set it as `APPS_SCRIPT_WEB_APP_URL` in `index.html`. Commit and push the updated page to GitHub Pages.

The Apps Script URL is publicly reachable when deployed as **Anyone**, but all Sheet operations require the app password. Use a strong, unique password and do not add it to the code or GitHub. The browser keeps only a short-lived session token in tab session storage; Apps Script sessions expire after six hours. The bridge accepts messages only from the exact origins listed in `ALLOWED_ORIGIN`.

After setup, enter the app password once per browser tab session. Use **Refresh Google Sheet** to reload changed settings. New estimate saves also snapshot the alternate-quantity prices in `quoteData`; when a screenshot is attached, it is saved in Drive and its file ID is stored there. Retrieval uses these saved values rather than recalculating prices with current settings. Estimates saved before this update do not contain recoverable screenshots or historical alternate-quantity prices.

### Updating the app

- For changes to `index.html`, push the update to GitHub Pages.
- For changes to `Code.gs` or `Bridge.html`, copy the changed file into the matching Apps Script project file, save, then use **Deploy → Manage deployments → Edit → New version → Deploy**. Updating the existing deployment keeps its `/exec` URL.
- If you create a new deployment instead, update `APPS_SCRIPT_WEB_APP_URL` in `index.html` to the new URL and push that page change too.
- Keep `APP_PASSWORD`, `SPREADSHEET_ID`, and `ALLOWED_ORIGIN` in Script Properties; never copy the password into the source files.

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

The app appends one row per estimate. `quoteData` contains the quote fields as JSON, including the private Drive image file ID and saved alternate-quantity totals when present. Image bytes are stored in the owner's private Drive folder, not in the Sheet.

Enter an `estimateNumber` beside **Save estimate to Sheet** and choose **Retrieve** to print or save that estimate as a PDF. Retrieved PDFs use the saved row's totals, so later setting changes do not alter historical prices. Estimates saved with image and alternate-quantity support also retrieve their screenshot and saved quantity prices; older estimates without those saved fields omit them.

Keep the spreadsheet restricted; it does not need to be shared with app users. The Apps Script owner must have permission to read and write it. Estimate rows can contain customer and part details, so restrict access to the workbook and the Apps Script project.
