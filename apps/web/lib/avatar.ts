/** Colours chosen to stay legible with white initials on top. */
export const AVATAR_COLORS = ["#3a7bd5", "#d75a2c", "#1a8f4c", "#8e5bd0", "#c2417a", "#0f8b9e", "#b8790a", "#5b6b7f"];

/** Stable string hash so the same name always lands on the same colour. */
export function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/** First letter of the first and last word ("Dennis Ibay" -> "DI"); one letter for a single name. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toUpperCase();
}
