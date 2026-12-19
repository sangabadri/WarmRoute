import { CONSTRAINTS, PRIORITY } from "./core.mjs";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseName(value, label = "Name") {
  if (typeof value !== "string") {
    throw new HttpError(400, `${label} is required`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > CONSTRAINTS.maxNameLength) {
    throw new HttpError(
      400,
      `${label} must be between 1 and ${CONSTRAINTS.maxNameLength} characters`,
    );
  }
  return trimmed;
}

export function parseReason(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new HttpError(400, "Reason must be text");
  }
  const trimmed = value.trim();
  if (trimmed.length > CONSTRAINTS.maxReasonLength) {
    throw new HttpError(
      400,
      `Reason must be ${CONSTRAINTS.maxReasonLength} characters or fewer`,
    );
  }
  return trimmed;
}

export function parseLocation(body) {
  const lat = Number(body.location?.lat ?? body.lat);
  const lng = Number(body.location?.lng ?? body.lng);
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    throw new HttpError(400, "Valid map coordinates are required");
  }
  return { lat, lng };
}

export function parsePositiveInt(value, label = "Quantity") {
  const number = Number(value);
  if (
    !Number.isInteger(number) ||
    number <= 0 ||
    number > CONSTRAINTS.maxQuantity
  ) {
    throw new HttpError(
      400,
      `${label} must be a whole number between 1 and ${CONSTRAINTS.maxQuantity}`,
    );
  }
  return number;
}

export function parsePositiveNumber(
  value,
  label = "Value",
  max = CONSTRAINTS.maxRadiusKm,
) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > max) {
    throw new HttpError(
      400,
      `${label} must be a number between 0 and ${max}`,
    );
  }
  return number;
}

export function parseUrgency(value, defaultUrgency = "Normal") {
  if (value === undefined || value === null || value === "") {
    return defaultUrgency;
  }
  if (typeof value !== "string" || !Object.hasOwn(PRIORITY, value)) {
    throw new HttpError(400, "Urgency must be Critical, High, or Normal");
  }
  return value;
}

export function parseActionId(body) {
  if (typeof body.actionId !== "string") {
    throw new HttpError(400, "A unique actionId is required");
  }
  const trimmed = body.actionId.trim();
  if (!trimmed || trimmed.length > CONSTRAINTS.maxNameLength) {
    throw new HttpError(400, "A unique actionId is required");
  }
  return trimmed;
}
