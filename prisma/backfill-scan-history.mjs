/**
 * Backfill riwayat scan dari data yang sudah ada.
 *
 * Scan lama tersimpan sebagai MealItem -> Food (foto ada di Food.imageUrl).
 * Script ini mengelompokkan item per MealLog berdasarkan foto yang sama,
 * lalu membuat baris ScanHistory supaya muncul di halaman Riwayat.
 *
 * Aman dijalankan berulang: entri yang sudah ada (tanggal + waktu makan + foto sama)
 * tidak akan diduplikasi.
 *
 * Jalankan sekali: node prisma/backfill-scan-history.mjs
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_USER_ID = "00000000-0000-0000-0000-000000000001";

async function main() {
  const logs = await prisma.mealLog.findMany({
    where: { userId: DEFAULT_USER_ID },
    include: { items: { include: { food: true } } },
    orderBy: { date: "asc" },
  });

  const existing = await prisma.scanHistory.findMany({
    where: { userId: DEFAULT_USER_ID },
    select: { date: true, mealType: true, imageUrl: true },
  });
  const existingKeys = new Set(
    existing.map((h) => `${dayKey(h.date)}|${h.mealType}|${h.imageUrl ?? "-"}`)
  );

  let created = 0;
  let skipped = 0;

  for (const log of logs) {
    // Kelompokkan item meal log ini berdasarkan foto (1 foto = 1 kali scan)
    const groups = new Map();
    for (const item of log.items) {
      const imageUrl = item.food.imageUrl;
      if (!imageUrl) continue;
      if (!groups.has(imageUrl)) groups.set(imageUrl, []);
      groups.get(imageUrl).push(item);
    }

    for (const [imageUrl, items] of groups) {
      const key = `${dayKey(log.date)}|${log.mealType}|${imageUrl}`;
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }

      const snapshot = items.map((item) => ({
        name: item.food.name,
        estimatedCalorie: item.food.estimatedCalorie,
        portion: null,
        quantity: item.quantity,
        protein: item.food.protein,
        carbs: item.food.carbs,
        fat: item.food.fat,
      }));

      const totalCalorie = snapshot.reduce(
        (sum, i) => sum + i.estimatedCalorie * i.quantity,
        0
      );
      const protein = snapshot.reduce((sum, i) => sum + i.protein * i.quantity, 0);
      const carbs = snapshot.reduce((sum, i) => sum + i.carbs * i.quantity, 0);
      const fat = snapshot.reduce((sum, i) => sum + i.fat * i.quantity, 0);

      await prisma.scanHistory.create({
        data: {
          userId: DEFAULT_USER_ID,
          date: log.date,
          mealType: log.mealType,
          imageUrl,
          totalCalorie,
          itemCount: snapshot.length,
          protein,
          carbs,
          fat,
          items: snapshot,
        },
      });

      existingKeys.add(key);
      created += 1;
    }
  }

  console.log(
    `Backfill selesai: ${created} riwayat dibuat, ${skipped} dilewati (sudah ada).`
  );
}

function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());