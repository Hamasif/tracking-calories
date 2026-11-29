/**
 * Backfill tag gizi & porsi wajar untuk makanan yang sudah ada di database.
 *
 * - Makanan dengan nama dikenal (seed) dapat mapping khusus.
 * - Sisanya ditandai otomatis dari makro (kepadatan protein, rasio lemak, dll).
 *
 * Aman dijalankan berulang: hanya mengisi field yang masih kosong.
 * Tanpa tag, mesin rekomendasi tetap bekerja (pakai makro), hanya deskripsi
 * "kenapa sehat" jadi lebih generik.
 *
 * Jalankan sekali: node prisma/backfill-food-tags.mjs
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/** Nama makanan seed -> porsi wajar + label gizi */
const FOOD_TAGS = {
  "Nasi Putih": { serving: "1 centong", tags: ["sumber karbo", "netral"] },
  "Nasi Goreng": { serving: "1 piring", tags: ["cepat saji", "tinggi lemak"] },
  "Mie Goreng": { serving: "1 piring", tags: ["cepat saji", "tinggi lemak"] },
  "Ayam Goreng": { serving: "1 potong", tags: ["tinggi protein", "tinggi lemak"] },
  "Ikan Bakar": { serving: "1 ekor sedang", tags: ["tinggi protein", "rendah lemak", "sehat"] },
  "Sayur Bening": { serving: "1 mangkuk", tags: ["rendah kalori", "tinggi serat", "sehat"] },
  "Roti Tawar": { serving: "2 lembar", tags: ["sumber karbo", "sarapan"] },
  Omelet: { serving: "1 porsi", tags: ["tinggi protein", "sarapan"] },
  "Kopi Hitam": { serving: "1 cangkir", tags: ["minuman", "rendah kalori"] },
  "Teh Manis": { serving: "1 gelas", tags: ["minuman", "gula tambah"] },
  "Salad Buah": { serving: "1 mangkuk", tags: ["rendah kalori", "sehat", "snack"] },
  Yogurt: { serving: "1 cup", tags: ["tinggi protein", "probiotik", "snack"] },
  "Kacang Almond": { serving: "1 genggam", tags: ["tinggi protein", "rendah karbo", "snack"] },
  "Salad Sayur": { serving: "1 mangkuk", tags: ["rendah kalori", "tinggi serat", "sehat"] },
  "Sup Ayam": { serving: "1 mangkuk", tags: ["tinggi protein", "rendah lemak", "sehat"] },
  Cokelat: { serving: "1 batang", tags: ["gula tambah", "snack"] },
  "Ayam goreng tepung (fried chicken)": {
    serving: "1 potong",
    tags: ["cepat saji", "tinggi protein", "tinggi lemak"],
  },
};

/** Tag otomatis dari makro ketika nama tidak dikenal. */
function heuristicTags(food) {
  const tags = [];
  const kcal = food.estimatedCalorie > 0 ? food.estimatedCalorie : 1;
  const proteinDensity = (food.protein * 4) / kcal;
  const fatRatio = (food.fat * 9) / kcal;
  const carbsRatio = (food.carbs * 4) / kcal;

  if (proteinDensity >= 0.25) tags.push("tinggi protein");
  if (kcal <= 120) tags.push("rendah kalori");
  if (fatRatio >= 0.45) tags.push("tinggi lemak");
  else if (fatRatio <= 0.25) tags.push("rendah lemak");
  if (carbsRatio >= 0.55 && kcal <= 250) tags.push("sumber karbo");
  if (kcal <= 200 && proteinDensity >= 0.2) tags.push("sehat");

  return tags.length > 0 ? tags : ["netral"];
}

async function main() {
  const foods = await prisma.food.findMany({
    select: {
      id: true,
      name: true,
      estimatedCalorie: true,
      protein: true,
      carbs: true,
      fat: true,
      serving: true,
      tags: true,
    },
  });

  let updated = 0;

  for (const food of foods) {
    const known = FOOD_TAGS[food.name];
    const tags = known?.tags ?? (food.tags.length === 0 ? heuristicTags(food) : null);
    const serving = known?.serving ?? (food.serving ? null : "1 porsi");
    if (tags === null && serving === null) continue;

    await prisma.food.update({
      where: { id: food.id },
      data: {
        ...(tags ? { tags } : {}),
        ...(serving ? { serving } : {}),
      },
    });
    updated += 1;
  }

  console.log(`Backfill tag selesai: ${updated} makanan diperbarui.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());