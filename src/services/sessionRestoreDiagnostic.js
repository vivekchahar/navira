const sensitiveAssignmentPattern = /\b(authorization|cookie|token|api[_-]?key|secret)\s*[:=]\s*(?:bearer\s+)?[^\s,;]+/gi
const urlPattern = /https?:\/\/[^\s"'`]+/gi
const jwtPattern = /\b[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g

function sanitizeDiagnosticText(value, fallback) {
  return String(value || fallback)
    .replace(sensitiveAssignmentPattern, '$1=[redacted]')
    .replace(urlPattern, '[redacted-url]')
    .replace(jwtPattern, '[redacted-token]')
    .slice(0, 240)
}

export function createSessionRestoreDiagnostic(error, timestamp = new Date().toISOString()) {
  return {
    operation: 'auth.getSession.initialRestore',
    errorName: sanitizeDiagnosticText(error?.name, 'Error'),
    errorMessage: sanitizeDiagnosticText(error?.message, 'Unknown session restoration failure'),
    timestamp,
  }
}

export function logSessionRestoreFailure(error, isDevelopment, logger = console.error) {
  if (!isDevelopment) return

  logger('[Navira diagnostic]', createSessionRestoreDiagnostic(error))
}
