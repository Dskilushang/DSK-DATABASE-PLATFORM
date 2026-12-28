export const COLUMN_TYPES = [
  { value: "text", label: "Texte court", icon: "Aa", input: "text" as const },
  { value: "longtext", label: "Texte long", icon: "¶", input: "textarea" as const },
  { value: "number", label: "Nombre", icon: "#", input: "number" as const },
  { value: "boolean", label: "Oui / Non", icon: "◐", input: "checkbox" as const },
  { value: "date", label: "Date", icon: "📅", input: "date" as const },
  { value: "email", label: "E-mail", icon: "@", input: "email" as const },
  { value: "url", label: "Lien", icon: "🔗", input: "url" as const },
  { value: "json", label: "JSON", icon: "{}", input: "textarea" as const },
] as const;

export type ColumnType = (typeof COLUMN_TYPES)[number]["value"];

export const COLUMN_TYPE_VALUES = COLUMN_TYPES.map((type) => type.value) as readonly string[];

export function isColumnType(value: string): value is ColumnType {
  return (COLUMN_TYPE_VALUES as readonly string[]).includes(value);
}

export function columnTypeMeta(type: string) {
  return COLUMN_TYPES.find((item) => item.value === type) ?? COLUMN_TYPES[0];
}

export function slugify(input: string): string {
  const base = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base.length > 0 ? base : `base-${Math.random().toString(36).slice(2, 7)}`;
}

export function keyForColumn(columnId: number): string {
  return `c${columnId}`;
}

/** Converts a raw string coming from an HTML form / input into a stored value. */
export function coerceValue(type: string, raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;

  if (type === "boolean") {
    if (typeof raw === "boolean") return raw;
    return raw === "true" || raw === "on" || raw === "1";
  }

  const text = typeof raw === "string" ? raw : String(raw);

  switch (type) {
    case "number": {
      const trimmed = text.trim();
      if (trimmed === "") return null;
      const parsed = Number(trimmed.replace(",", "."));
      return Number.isFinite(parsed) ? parsed : null;
    }
    case "json": {
      const trimmed = text.trim();
      if (trimmed === "") return null;
      try {
        return JSON.parse(trimmed) as unknown;
      } catch {
        return text;
      }
    }
    case "text":
    case "longtext":
    case "email":
    case "url":
    case "date":
    default: {
      const trimmed = text.trim();
      return trimmed === "" ? null : trimmed;
    }
  }
}

export function valueToString(type: string, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (type === "boolean") return value ? "true" : "false";
  if (type === "json") {
    try {
      return typeof value === "string" ? value : JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function validateValue(type: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (type === "email") {
    const text = String(value).trim();
    if (text !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)) {
      return "Adresse e-mail invalide";
    }
  }

  if (type === "url") {
    const text = String(value).trim();
    if (text !== "" && !/^https?:\/\/\S+$|^www\.\S+$/i.test(text)) {
      return "Lien invalide (http:// ou https://)";
    }
  }

  if (type === "date") {
    const text = String(value).trim();
    if (text !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      return "Date attendue au format AAAA-MM-JJ";
    }
  }

  if (type === "json") {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    try {
      JSON.parse(text);
      return null;
    } catch {
      return "JSON invalide";
    }
  }

  return null;
}

export function formatCell(type: string, value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (type === "boolean") return value ? "Oui" : "Non";
  if (type === "json") {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  }
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}
