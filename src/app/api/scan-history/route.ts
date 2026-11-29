export const dynamic = "force-dynamic";

import { prisma } from "@/lib/prisma";
import { DEFAULT_USER_ID } from "@/lib/constants";

const MEAL_TYPES = ["sarapan", "siang", "malam", "snack"] as const;

interface HistoryItem {
  name: string
  estimatedCalorie: number
  portion: string | null
  quantity: number
  protein: number
  carbs: number
  fat: number
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit")) || 60, 200);
  const mealType = searchParams.get("mealType");
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";

  const scans = await prisma.scanHistory.findMany({
    where: {
      userId: DEFAULT_USER_ID,
      ...(mealType && mealType !== "semua" && MEAL_TYPES.includes(mealType as never)
        ? { mealType }
        : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
  });

  const entries = scans
    .map((scan) => {
      const items = (Array.isArray(scan.items) ? scan.items : []) as unknown as HistoryItem[];
      const normalized = items.map((item) => ({
        name: String(item.name ?? ""),
        estimatedCalorie: Number(item.estimatedCalorie) || 0,
        portion: item.portion ?? null,
        quantity: Math.max(1, Number(item.quantity) || 1),
        protein: Number(item.protein) || 0,
        carbs: Number(item.carbs) || 0,
        fat: Number(item.fat) || 0,
      }));

      const totalCalorie = normalized.reduce(
        (sum, i) => sum + i.estimatedCalorie * i.quantity,
        0
      );
      const protein = normalized.reduce((sum, i) => sum + i.protein * i.quantity, 0);
      const carbs = normalized.reduce((sum, i) => sum + i.carbs * i.quantity, 0);
      const fat = normalized.reduce((sum, i) => sum + i.fat * i.quantity, 0);

      return {
        id: scan.id,
        date: scan.date.toISOString(),
        createdAt: scan.createdAt.toISOString(),
        mealType: scan.mealType,
        imageUrl: scan.imageUrl,
        totalCalorie,
        itemCount: normalized.length,
        macros: {
          protein: Math.round(protein * 10) / 10,
          carbs: Math.round(carbs * 10) / 10,
          fat: Math.round(fat * 10) / 10,
        },
        items: normalized,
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