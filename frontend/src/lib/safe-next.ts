/**
 * Solo se aceptan rutas internas como destino tras login/registro (evita open redirects).
 * Rechaza protocol-relative, backslash tricks, path traversal y caracteres de control.
 * Valida también la forma decodificada, pero devuelve el valor original (no reescribe %xx).
 */
function looksLikeSafeInternalPath(path: string): boolean {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.startsWith('/\\') ||
    path.includes('\\') ||
    path.includes('://') ||
    /[\u0000-\u001f\u007f]/.test(path)
  ) {
    return false;
  }

  const pathOnly = path.split(/[?#]/, 1)[0] ?? '';
  return pathOnly.startsWith('/') && !pathOnly.includes('..');
}

export function safeNextPath(
  value: string | null | undefined,
  fallback = '/account',
): string {
  if (!value) return fallback;
  if (!looksLikeSafeInternalPath(value)) return fallback;

  try {
    const decoded = decodeURIComponent(value);
    if (!looksLikeSafeInternalPath(decoded)) return fallback;
  } catch {
    // % mal formado: basta con que la ruta cruda sea segura.
  }

  return value;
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
