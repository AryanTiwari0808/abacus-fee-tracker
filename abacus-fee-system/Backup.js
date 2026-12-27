// ============================================================
// Backup.gs — Daily automated backup + restore documentation.
// ============================================================

/** Name of the Drive folder that receives backup copies. */
const BACKUP_FOLDER_NAME = 'FeeTracker_Backups';

/**
 * backupSheet()
 *
 * Creates a timestamped copy of the active spreadsheet in a
 * Drive folder named FeeTracker_Backups.
 * Creates the folder if it does not exist.
 * Writes a success/failure entry to Audit_Log.
 *
 * Designed to be called by a daily time-driven trigger (see setupDailyBackupTrigger).
 */
function backupSheet(e) {
  trustTimerRun_(e);
  assertOwner_('backupSheet');
  const timestamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd_HH-mm');
  try {
    const ss      = getSpreadsheet_();
    const ssFile  = DriveApp.getFileById(ss.getId());
    const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
    const folder  = folders.hasNext()
      ? folders.next()
      : DriveApp.createFolder(BACKUP_FOLDER_NAME);

    const copyName = `FeeTracker_${timestamp}`;
    ssFile.makeCopy(copyName, folder);

    writeAudit_('BACKUP_SUCCESS', ss.getId(), null, copyName, '', 'SYSTEM');
    Logger.log(`Backup created: ${copyName}`);

  } catch (e) {
    // Log the failure so the owner can check the Audit_Log.
    try {
      writeAudit_('BACKUP_FAILED', '', null, e.message, '', 'SYSTEM');
    } catch (_) { /* ignore double-fault */ }
    Logger.log(`Backup FAILED: ${e.message}`);
    throw e; // Re-throw so Apps Script marks the trigger as errored.
  }
}

/**
 * setupDailyBackupTrigger()
 *
 * Creates a daily time-based trigger that calls backupSheet() at 02:00 IST.
 * Safe to call multiple times — removes existing backup triggers first.
 *
 * Run this function ONCE after deploying the script.
 */
function setupDailyBackupTrigger() {
  assertOwner_('setupDailyBackupTrigger');
  // Remove existing backup triggers to avoid duplicates.
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'backupSheet')
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger('backupSheet')
    .timeBased()
    .atHour(2)           // 02:00 (server time; Apps Script uses UTC, IST = UTC+5:30)
    .everyDays(1)
    .create();

  Logger.log('Daily backup trigger set for 02:00.');
}

// ============================================================
// RESTORE STEPS (manual, no code required)
// ============================================================
//
// If you need to restore the spreadsheet from a backup:
//
// 1. Open Google Drive → navigate to the folder "FeeTracker_Backups".
// 2. Find the most recent backup before the incident
//    (e.g. FeeTracker_2026-10-15_02-00).
// 3. Right-click → "Make a copy" → rename it to "Abacus Fee Tracker (Restored YYYY-MM-DD)".
// 4. Open the copy and verify the Audit_Log tab shows the expected last entry.
// 5. In the Apps Script project of the RESTORED copy:
//    a. Deploy → Manage Deployments → create a new Web App deployment.
//    b. Update the Gemini chat layer's SPREADSHEET_ID in Script Properties.
//    c. Re-run setupDailyBackupTrigger() in the restored script.
// 6. Communicate to all users to switch to the restored spreadsheet URL.
// 7. Do NOT delete the original broken spreadsheet until reconciliation is complete.
//
// ============================================================
