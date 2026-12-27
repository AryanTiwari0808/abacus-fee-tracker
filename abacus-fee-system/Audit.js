// ============================================================
// Audit.gs — Append-only audit trail.
//            Called by every write function; never by callers directly.
//            Uses LockService to prevent interleaved writes.
// ============================================================

/**
 * Write one audit entry. Append-only: this function never reads or edits
 * existing rows — it only appends.
 *
 * @param {string} action      - Verb: ADD_STUDENT, RECORD_PAYMENT, etc.
 * @param {string} recordId    - Primary key of the affected record.
 * @param {*}      prevValue   - State before the change (null for inserts).
 * @param {*}      newValue    - State after the change.
 * @param {string} [reason]    - Optional free-text reason / context.
 * @param {string} [user]      - Email; defaults to currentUser_().
 */
function writeAudit_(action, recordId, prevValue, newValue, reason, user) {
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000); // Wait up to 10 s; throws if timeout
    const changeId = nextId_(SH.AUDIT_LOG, 'AUD');
    appendRow_(SH.AUDIT_LOG, [
      changeId,
      new Date().toISOString(),
      user || currentUser_(),
      action,
      recordId || '',
      prevValue  != null ? JSON.stringify(prevValue)  : '',
      newValue   != null ? JSON.stringify(newValue)   : '',
      reason     || ''
    ]);
  } catch (e) {
    // Never let an audit failure swallow the original error.
    // Log it and re-throw so the caller knows.
    Logger.log(`AUDIT WRITE FAILED: ${e.message}`);
    throw new Error(`Audit write failed: ${e.message}`);
  } finally {
    lockRelease_(lock);
  }
}
