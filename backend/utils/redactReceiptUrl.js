export function redactReceiptUrl(url) {
  return url?.replace(/(\/api\/v1\/company-invitations\/resolve\/).*/i, "$1[REDACTED]")
    .replace(/(\/api\/v1\/receipts\/verify\/).*/i, "$1[REDACTED]");
}
