export const DEFAULT_USER_ID = "00000000-0000-0000-0000-000000000001";

/** Target makronutrisi harian (gram) — dipakai dashboard & rekomendasi sehat. */
export const MACRO_TARGETS = {
  protein: 100,
  carbs: 250,
  fat: 65,
} as const;

/** Slot waktu makan: label, emoji, dan akhir jam (24h) untuk menghitung "slot berikutnya". */
export const MEAL_SLOTS = [
  { value: "sarapan", label: "Sarapan", emoji: "🌅", untilHour: 11 },
  { value: "siang", label: "Makan siang", emoji: "☀️", untilHour: 15 },
  { value: "malam", label: "Makan malam", emoji: "🌙", untilHour: 19 },
  { value: "snack", label: "Snack", emoji: "🍬", untilHour: 24 },
] as const;

/** Menu minimum untuk slot agar sisa kalori seimbang. */
export const MIN_SLOT_CALORIE = 120;