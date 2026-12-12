// Suggestions for the free-text profile fields (admission quota, qualifying exam, parent income). Plain data, safe in the browser.
export const QUOTA_SCHOOL = ["General", "Staff ward", "Sibling", "RTE 25%", "Management", "Sports", "Defence ward"];
export const QUOTA_HIGHER = ["Government / merit", "Management", "NRI", "Lateral entry", "Sports", "Defence", "Single girl child", "Foreign national", "Other"];
export const quotaOptions = (higherEd: boolean) => (higherEd ? QUOTA_HIGHER : QUOTA_SCHOOL);
export const QUAL_EXAMS = ["Class 10", "Class 12", "Diploma", "Graduation", "Post-graduation", "Entrance exam"];
export const INCOME_BANDS = ["Below 3 lakh", "3 to 6 lakh", "6 to 10 lakh", "10 to 20 lakh", "Above 20 lakh"];
export const OCCUPATIONS = ["Farmer", "Government service", "Private service", "Business", "Self-employed", "Professional", "Homemaker", "Retired", "Daily wage", "Not working"];
