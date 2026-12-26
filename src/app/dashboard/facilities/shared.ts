// What the facilities page and its parts share.
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PHOTO_MAX = 4 * 1024 * 1024;

export type FacilityOpt = { id: number; name: string; kind: string; capacity: number | null; needs_approval: boolean; building: string | null; is_equipment?: boolean; open_from?: string | null; open_to?: string | null };
export type Busy = { id: number; starts_at: string; ends_at: string; status: string; mine: boolean; purpose: string | null; booked_for: string | null };
export type MyBooking = { id: number; series_id: string; starts_at: string; ends_at: string; status: string; purpose: string; decision_note: string | null; facility: { name: string } | null; messages?: BookingMsg[] };
export type BookingMsg = { booking_id: number; id: number; name: string; mine: boolean; body: string; at: string };
export type MyRequest = { id: number; title: string; category: string; priority: string; status: string; location: string | null; created_at: string; done_at: string | null;
  log: { at: string; action: string; note: string | null; by_name: string | null }[] };

export const CATEGORIES: [string, string][] = [["electrical", "Electrical (lights, fans, sockets)"], ["plumbing", "Plumbing (taps, toilets, leaks)"], ["carpentry", "Carpentry (doors, windows)"], ["furniture", "Furniture"], ["ac", "Air conditioning"], ["it", "Computers, projector, Wi-Fi"], ["civil", "Walls, floor, roof"], ["cleaning", "Cleaning"], ["pest", "Pests"], ["security", "Locks and security"], ["other", "Something else"]];
