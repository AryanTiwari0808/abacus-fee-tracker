// ============================================================
// Timers.gs — the jobs that run by themselves.
//
//   chargeLastMonthFees  1st of every month, about 3 am: adds tuition for the month that just ended
//   backupSheet          every night, about 2 am: saves a copy in the FeeTracker_Backups folder
//
// Run setupAllTimers() once from the script editor. Running it again is safe: it replaces
// these two timers and never touches any other (for example the Telegram one).
// ============================================================

/**
 * Fees are billed after the month ends: December's fee is added on 1 January.
 * Safe to run twice: a student who already has the month's charge is skipped.
 */
function chargeLastMonthFees(e) {
  trustTimerRun_(e);
  assertOwner_('chargeLastMonthFees');
  const r = generateMonthlyCharges(fmtPeriod_(addMonths_(new Date(), -1)));
  Logger.log(`Fees for ${r.period}: ${r.created} added, ${r.skipped_joining} joined that month, ${r.skipped_existing} already had it. Rs ${r.credit_used} was already paid early.`);
  return r;
}

/** Run ONCE from the editor. Switches on both timers. */
function setupAllTimers() {
  assertOwner_('setupAllTimers');
  setupDailyBackupTrigger();
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'chargeLastMonthFees')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('chargeLastMonthFees').timeBased().onMonthDay(1).atHour(3).create();
  ScriptApp.getProjectTriggers().forEach(t => Logger.log('Timer on: ' + t.getHandlerFunction()));
}
