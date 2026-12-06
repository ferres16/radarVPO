/**
 * Solo se aceptan rutas internas como destino tras login/registro (evita open redirects).
 * Rechaza protocol-relative, backslash tricks, path traversal y caracteres de control.
 */
export function safeNextPath(
  value: string | null | undefined,
  fallback = '/account',
): string {
  if (!value) return fallback;

  // Decode once so encoded tricks (%2e%2e, %5c) are visible to the checks below.
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }

  if (
    !decoded.startsWith('/') ||
    decoded.startsWith('//') ||
    decoded.startsWith('/\\') ||
    decoded.includes('\\') ||
    decoded.includes('://') ||
    /[\u0000-\u001f\u007f]/.test(decoded)
  ) {
    return fallback;
  }

  const pathOnly = decoded.split(/[?#]/, 1)[0] ?? '';
  if (!pathOnly.startsWith('/') || pathOnly.includes('..')) {
    return fallback;
  }

  return decoded;
}

/** Slug de curso/guía en querystrings de checkout: solo caracteres seguros de path. */
export function safeCourseSlug(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/i.test(trimmed)) return null;
  if (trimmed.includes('..')) return null;
  return trimmed;
}
