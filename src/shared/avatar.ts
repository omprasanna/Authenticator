const BADGE_PALETTE = [
  '#4f46e5',
  '#7c3aed',
  '#2563eb',
  '#0891b2',
  '#059669',
  '#d97706',
  '#e11d48',
  '#9333ea',
];

export function getIssuerColor(issuer: string): string {
  let hash = 0;
  const text = issuer.toLowerCase();
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return BADGE_PALETTE[Math.abs(hash) % BADGE_PALETTE.length];
}

export function getIssuerInitials(issuer: string): string {
  const clean = issuer.trim();
  if (!clean) return '2F';
  const words = clean.split(/[\s._-]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}
