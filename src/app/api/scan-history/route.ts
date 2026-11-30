export const dynamic = "force-dynamic";

import { prisma } from "@/lib/prisma";
import { DEFAULT_USER_ID } from "@/lib/constants";

const MEAL_TYPES = ["sarapan", "siang", "malam", "snack"] as const;

interface HistoryItem {
  /** id MealItem — dipakai untuk hapus per item dari Riwayat */
  id: string;
  name: string;
  estimatedCalorie: number;
  portion: string | null;
  quantity: number;
  protein: number;
  carbs: number;
  fat: number;
}

/**
 * Riwayat = semua catatan makanan (scan foto/AI maupun input manual).
 * Sumber datanya adalah MealLog — setiap scan juga menulis MealLog/MealItem/Food
 * pada transaksi yang sama (lihat src/app/api/scan/route.ts), sehingga seluruh
 * pencatatan, termasuk yang manual, tampil di sini dengan foto bila tersedia.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit")) || 60, 200);
  const mealType = searchParams.get("mealType");
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  // Filter rentang tanggal (inklusif, batas awal/akhir hari lokal)
  const dateFilter: { gte?: Date; lte?: Date } = {};
  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  if (fromDate && !Number.isNaN(fromDate.getTime())) {
    fromDate.setHours(0, 0, 0, 0);
    dateFilter.gte = fromDate;
  }
  if (toDate && !Number.isNaN(toDate.getTime())) {
    toDate.setHours(23, 59, 59, 999);
    dateFilter.lte = toDate;
  }

  const logs = await prisma.mealLog.findMany({
    where: {
      userId: DEFAULT_USER_ID,
      // Lewati log kosong (mis. dibuat oleh POST /api/meal-logs tanpa item)
      items: { some: {} },
      ...(Object.keys(dateFilter).length > 0 ? { date: dateFilter } : {}),
      ...(mealType && mealType !== "semua" && MEAL_TYPES.includes(mealType as never)
        ? { mealType }
        : {}),
    },
    include: { items: { include: { food: true } } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
  });

  const entries = logs
    .map((log) => {
      const items: HistoryItem[] = log.items.map((item) => {
        const food = item.food;
        return {
          id: item.id,
          name: food.name,
          estimatedCalorie: food.estimatedCalorie,
          portion: food.serving ?? null,
          quantity: Math.max(1, item.quantity || 1),
          protein: food.protein,
          carbs: food.carbs,
          fat: food.fat,
        };
      });

      const totalCalorie = items.reduce(
        (sum, i) => sum + i.estimatedCalorie * i.quantity,
        0
      );
      const protein = items.reduce((sum, i) => sum + i.protein * i.quantity, 0);
      const carbs = items.reduce((sum, i) => sum + i.carbs * i.quantity, 0);
      const fat = items.reduce((sum, i) => sum + i.fat * i.quantity, 0);

      const imageUrl =
        log.items.find((item) => item.food.imageUrl)?.food.imageUrl ?? null;

      return {
        id: log.id,
        date: log.date.toISOString(),
        createdAt: log.createdAt.toISOString(),
        mealType: log.mealType,
        imageUrl,
        totalCalorie,
        itemCount: items.length,
        macros: {
          protein: Math.round(protein * 10) / 10,
          carbs: Math.round(carbs * 10) / 10,
          fat: Math.round(fat * 10) / 10,
        },
        items,
      };
    })
    .filter((entry) =>
      q
        ? entry.items.some(
            (item) =>
              item.name.toLowerCase().includes(q) ||
              (item.portion ?? "").toLowerCase().includes(q)
          )
        : true
    );

  return Response.json({ entries, total: entries.length });
}