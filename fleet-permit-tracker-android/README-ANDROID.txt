FLEET PERMIT TRACKER - ANDROID APP
==================================
What is inside the app
- The tracker (your index.html; starts empty, no personal data is included), made phone friendly. Data is kept on the phone.
- "Open MOI site" button: an in-app browser for https://fees2.moi.gov.qa. It runs the same scripts as the
  Chrome extension (content.js, violation.js): plate/owner identification, fill plate and owner ID,
  check expiry dates against the site, check queue. Dates you accept go straight back into the tracker.
- Daily 9:00 notification while any permit is expired or due soon (uses the "warn within" days setting).
  Notifications are re-planned every time you open the app (they cover the next 60 days).
- Backup: Database > "Save backup file..." (choose Downloads, Google Drive, OneDrive...) or "Share backup...".
  Both write tracker-database.json, the same file the desktop tracker and the Chrome extension use.
- Restore: Database > "Import..." and choose tracker-database.json (or any backup .json, Excel, CSV).

Phone <-> computer
1. Phone: Database > Save backup file... > save inside the cloud folder (e.g. Google Drive "Fleet Data").
2. Computer: that same cloud folder is your "Shared folder". The extension (Sync now) and the desktop tracker read it.
3. Computer to phone: save tracker-database.json from the desktop tracker to the cloud folder, then on the phone
   Database > Import... and pick it. (Import replaces nothing silently: you choose the name and folder in the dialog.)
tracker-database.json contains owner ID numbers. Keep the folder private.

HOW TO GET THE APK (no Android Studio needed)
Option A - GitHub (free):
1. Make a private repository on github.com and upload everything in this folder (keep the .github folder).
2. Open the repository > Actions > "Build Android APK" > Run workflow.
3. When it finishes, open the run and download the artifact "fleet-permit-tracker-apk". Unzip it: app-debug.apk.
4. Copy app-debug.apk to the phone, open it, allow "Install unknown apps" for your file manager/browser.

Option B - Android Studio on a computer:
1. Install Node.js and Android Studio. In this folder run:  npm install   then   npx cap sync android
2. Open the "android" folder in Android Studio, wait for Gradle, then Build > Build APK(s).
   The file is android/app/build/outputs/apk/debug/app-debug.apk

First run on the phone
- Allow notifications when asked. Use "Test notification" in the side menu to check.
- If the helper panel does not appear on the MOI site: Play Store > "Android System WebView" > Update.

Changing the web part later: edit files in www/ (index.html, app-bridge.js), then run  npx cap sync android  and rebuild.
The MOI scripts are in android/app/src/main/assets/moi/ (content.js, violation.js, shim.js).

Known limits
- Not tested on a real phone or against the live MOI site yet (built without an Android device). Field detection on the
  phone layout of the MOI page may need small adjustments.
- Print / PDF report buttons use the browser print function, which Android does not offer here. Use Copy table instead.
- The Chrome extension itself stays for the computer. Android only: iPhone is not covered by this APK.
