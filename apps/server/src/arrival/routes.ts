import type { Arrival } from "../../../../packages/contracts/index.ts";

// Fixed Seongsu fixture for this demo. Replace with the measured venue coordinates before rehearsal.
export const demoVenue = {
  latitude: 37.5445,
  longitude: 127.0559,
  qr: "yoyo:venue:seongsu-demo",
  radiusMeters: 120,
  walkMinutes: 5,
};

function radians(degrees: number) {
  return degrees * Math.PI / 180;
}

export function atDemoVenue(input: Arrival) {
  const { latitude, longitude } = input;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return false;
  const dLat = radians(latitude - demoVenue.latitude);
  const dLon = radians(longitude - demoVenue.longitude);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(latitude)) * Math.cos(radians(demoVenue.latitude)) * Math.sin(dLon / 2) ** 2;
  return input.qr === demoVenue.qr && 12_742_000 * Math.asin(Math.sqrt(Math.min(1, a))) <= demoVenue.radiusMeters;
}
