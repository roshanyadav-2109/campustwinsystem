// Directory vocabulary shared by the directory, profile and map screens (no server-only code, so client parts can use it).

export const PRIVACY_FIELDS: { field: string; label: string; hint?: string }[] = [
  { field: "email", label: "Email" }, { field: "phone", label: "Phone" },
  { field: "employer", label: "Where you work", hint: "Employer, role and career history" },
  { field: "higher_studies", label: "Higher studies" }, { field: "city", label: "City on the directory and map" }, { field: "country", label: "Country" },
  { field: "linkedin", label: "LinkedIn link" }, { field: "links", label: "Other links" }, { field: "headline", label: "Headline" }, { field: "bio", label: "About you" },
  { field: "photo", label: "Photo" }, { field: "industry", label: "Industry" }, { field: "skills", label: "Skills" }, { field: "work_mode", label: "Work mode" },
];
export const LEVELS: { v: string; label: string }[] = [
  { v: "none", label: "Only me and the alumni office" }, { v: "batch", label: "My batch" }, { v: "chapter", label: "My chapters" },
  { v: "alumni", label: "All verified alumni" }, { v: "public", label: "Anyone signed in to this network" },
];
// What a field shows until the alumnus chooses (the same defaults as the database).
export const DEFAULT_LEVEL: Record<string, string> = {
  city: "alumni", country: "alumni", headline: "alumni", photo: "alumni", bio: "alumni", skills: "alumni", industry: "alumni", work_mode: "alumni",
};
export const levelOf = (field: string, chosen: Record<string, string>) => chosen[field] ?? DEFAULT_LEVEL[field] ?? "none";

export const VERIFIED_VIA: Record<string, string> = {
  institution_record: "Institution record", claim: "Claimed with an office code", batch_admin: "Batch admin", proof: "Document proof", office: "Alumni office",
};

// City centres (0.1 degree, never a street) used to place a city on the map. A city not listed here simply has no map position.
const CITIES: Record<string, [number, number]> = {
  "delhi": [28.6, 77.2], "new delhi": [28.6, 77.2], "mumbai": [19.1, 72.9], "bengaluru": [13.0, 77.6], "bangalore": [13.0, 77.6], "chennai": [13.1, 80.3],
  "kolkata": [22.6, 88.4], "hyderabad": [17.4, 78.5], "pune": [18.5, 73.9], "ahmedabad": [23.0, 72.6], "jaipur": [26.9, 75.8], "lucknow": [26.8, 80.9],
  "chandigarh": [30.7, 76.8], "gurgaon": [28.5, 77.0], "gurugram": [28.5, 77.0], "noida": [28.6, 77.4], "bhopal": [23.3, 77.4], "indore": [22.7, 75.9],
  "nagpur": [21.1, 79.1], "patna": [25.6, 85.1], "surat": [21.2, 72.8], "kochi": [10.0, 76.3], "thiruvananthapuram": [8.5, 77.0], "coimbatore": [11.0, 77.0],
  "visakhapatnam": [17.7, 83.2], "vadodara": [22.3, 73.2], "ludhiana": [30.9, 75.9], "amritsar": [31.6, 74.9], "dehradun": [30.3, 78.0], "ranchi": [23.3, 85.3],
  "bhubaneswar": [20.3, 85.8], "guwahati": [26.1, 91.7], "raipur": [21.3, 81.6], "mysuru": [12.3, 76.6], "mysore": [12.3, 76.6], "nashik": [20.0, 73.8],
  "london": [51.5, -0.1], "new york": [40.7, -74.0], "san francisco": [37.8, -122.4], "seattle": [47.6, -122.3], "chicago": [41.9, -87.6], "boston": [42.4, -71.1],
  "toronto": [43.7, -79.4], "vancouver": [49.3, -123.1], "dubai": [25.2, 55.3], "abu dhabi": [24.5, 54.4], "doha": [25.3, 51.5], "singapore": [1.3, 103.8],
  "hong kong": [22.3, 114.2], "tokyo": [35.7, 139.7], "sydney": [-33.9, 151.2], "melbourne": [-37.8, 145.0], "auckland": [-36.8, 174.8], "paris": [48.9, 2.4],
  "berlin": [52.5, 13.4], "frankfurt": [50.1, 8.7], "amsterdam": [52.4, 4.9], "dublin": [53.3, -6.3], "zurich": [47.4, 8.5], "kathmandu": [27.7, 85.3],
  "dhaka": [23.8, 90.4], "colombo": [6.9, 79.9], "muscat": [23.6, 58.4], "riyadh": [24.7, 46.7], "kuwait city": [29.4, 48.0], "johannesburg": [-26.2, 28.0],
};
export function cityPoint(city: string | null | undefined): { lat: number; lng: number } | null {
  const p = CITIES[(city ?? "").trim().toLowerCase()];
  return p ? { lat: p[0], lng: p[1] } : null;
}
