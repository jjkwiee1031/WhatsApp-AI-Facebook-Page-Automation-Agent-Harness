// Graph API errors arrive as objects. Interpolating one into a TUI notification
// prints "[object Object]" and hides the reason (e.g. an expired token is a
// code 190 OAuthException), so publishers flatten them to a string here.
function formatGraphError(error) {
  const fb = error?.response?.data?.error;
  if (!fb) return error?.message ?? String(error);

  const code = fb.code != null ? ` ${fb.code}${fb.error_subcode != null ? `/${fb.error_subcode}` : ''}` : '';
  const type = fb.type ? `, ${fb.type}` : '';
  return `${fb.message} (code${code}${type})`;
}

export { formatGraphError };