export function redactReceiptUrl(url) {
  return url?.replace(/(\/api\/v1\/receipts\/verify\/).*/i, "$1[REDACTED]");
}
