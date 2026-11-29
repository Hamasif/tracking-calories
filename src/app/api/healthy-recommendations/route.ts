export const dynamic = "force-dynamic";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { DEFAULT_USER_ID } from "@/lib/constants";
import { buildRecommendationPlan, type RecommendationPlan } from "@/lib/recommendations/healthy";
import { suggestHealthyIdeas } from "@/lib/ai/healthy-suggester";

const RequestSchema = z.object({
  slots: z
    .array(z.enum(["sarapan", "siang", "malam", "snack"]))
    .min(1)
    .max(4)
    .default(["sarapan", "siang", "malam", "snack"]),
});

/** Sisa konteks hari ini: kalori & nama makanan yang sudah dimakan. */
async function todayContext() {
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setHours(23, 59, 59, 999);

  const [logs, user, foods] = await Promise.all([
    prisma.mealLog.findMany({
      where: { userId: DEFAULT_USER_ID, date: { gte: dayStart, lte: dayEnd } },
      include: { items: { include: { food: true } } },
    }),
    prisma.user.findUnique({ where: { id: DEFAULT_USER_ID } }),
    prisma.food.findMany({
      select: {
        id: true,
        name: true,
        estimatedCalorie: true,
        protein: true,
        carbs: true,
        fat: true,
        category: true,
        serving: true,
        tags: true,
      },
    }),
  ]);

  const eatenToday = logs.flatMap((log) =>
    log.items.map((item) => ({
      name: item.food.name,
      mealType: log.mealType,
      quantity: item.quantity,
      estimatedCalorie: item.food.estimatedCalorie,
      protein: item.food.protein,
      carbs: item.food.carbs,
      fat: item.food.fat,
    }))
  );

  const target = user?.targetCalorie ?? 2000;
  const consumed = eatenToday.reduce((sum, i) => sum + i.estimatedCalorie * i.quantity, 0);

  return {
    now,
    target,
    consumed,
    remaining: Math.max(0, target - consumed),
    eatenNames: Array.from(new Set(eatenToday.map((i) => i.name))),
    foods: foods.map((food) => ({ ...food, tags: food.tags ?? [] })),
    eatenToday,
  };
}

function loadPlan(ctx: Awaited<ReturnType<typeof todayContext>>, offset: number): RecommendationPlan {
  return buildRecommendationPlan({
    foods: ctx.foods,
    eatenToday: ctx.eatenToday,
    targetCalorie: ctx.target,
    now: ctx.now,
    offset,
  });
}

function offsetOf(req: Request) {
  return Math.max(0, Number(new URL(req.url).searchParams.get("offset")) || 0);
}

export async function GET(req: Request) {
  try {
    const ctx = await todayContext();
    return Response.json({ ...loadPlan(ctx, offsetOf(req)), aiUsed: false, message: null });
  } catch (err) {
    console.error("[api/healthy-recommendations GET]", err);
    return Response.json({ error: "Gagal memuat rekomendasi" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const parsed = RequestSchema.safeParse((await req.json().catch(() => null)) ?? {});
  if (!parsed.success) {
    return Response.json({ error: "Slot waktu makan tidak valid" }, { status: 400 });
  }

  const offset = offsetOf(req);

  try {
    const ctx = await todayContext();

    // Minta ide ke AI; gagal/tanpa key -> pesan, plan tetap dari rules
    const ai = await suggestHealthyIdeas(parsed.data.slots, ctx.eatenNames, ctx.remaining);
    let aiUsed = false;
    let message: string | null = ai.message;

    if (ai.source === "groq" && ai.items.length > 0) {
      aiUsed = true;
      for (const idea of ai.items) {
        const existing = await prisma.food.findFirst({
          where: { name: { equals: idea.name, mode: "insensitive" } },
          select: { id: true, source: true },
        });

        if (existing) {
          if (existing.source === "ai") {
            await prisma.food.update({
              where: { id: existing.id },
              data: {
                estimatedCalorie: idea.estimatedCalorie,
                protein: idea.protein,
                carbs: idea.carbs,
                fat: idea.fat,
                category: idea.mealType,
                serving: idea.serving,
                tags: idea.tags,
              },
            });
          }
          continue;
        }

        await prisma.food.create({
          data: {
            name: idea.name,
            estimatedCalorie: idea.estimatedCalorie,
            category: idea.mealType,
            protein: idea.protein,
            carbs: idea.carbs,
            fat: idea.fat,
            serving: idea.serving,
            tags: idea.tags,
            source: "ai",
          },
        });
      }
      message = null;

      // Katalog berubah -> muat ulang konteks agar ide AI langsung terlihat
      const refreshed = await todayContext();
      return Response.json({ ...loadPlan(refreshed, offset), aiUsed, message });
    }

    return Response.json({ ...loadPlan(ctx, offset), aiUsed, message });
  } catch (err) {
    console.error("[api/healthy-recommendations POST]", err);
    return Response.json({ error: "Gagal memuat ide AI" }, { status: 500 });
  }
}