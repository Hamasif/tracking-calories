export const dynamic = "force-dynamic";

import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { z } from "zod";
import { put } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { DEFAULT_USER_ID } from "@/lib/constants";

const ScanItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  estimatedCalorie: z.number().int().nonnegative(),
  portion: z.string().trim().max(60).nullable().optional(),
  protein: z.number().nonnegative().optional(),
  carbs: z.number().nonnegative().optional(),
  fat: z.number().nonnegative().optional(),
  quantity: z.number().int().positive().default(1),
});

const ScanSchema = z.object({
  items: z.array(ScanItemSchema).min(1).max(12),
  image: z.string().startsWith("data:image").nullable().optional(),
  date: z.string().optional(),
  mealType: z.enum(["sarapan", "siang", "malam", "snack"]).default("snack"),
});

/**
 * Alias mime yang sering dilaporkan browser/HP → ekstensi file.
 * Tanpa ini, foto valid berformat "image/pjpeg" atau "image/x-png" akan
 * tertolak padahal isinya gambar JPEG/PNG biasa.
 */
const MIME_TO_EXT: Record<string, string> = {
  jpeg: "jpg",
  jpg: "jpg",
  pjpeg: "jpg",
  "x-jpeg": "jpg",
  png: "png",
  "x-png": "png",
  apng: "png",
  webp: "webp",
  gif: "gif",
};

/**
 * Simpan foto sekali, dipakai oleh semua item dari scan ini.
 * - Produksi (Vercel): upload ke Vercel Blob (butuh BLOB_READ_WRITE_TOKEN)
 * - Dev lokal: tulis ke public/uploads (folder dibuat otomatis bila belum ada)
 * Melempar error kalau gagal supaya tidak hilang tanpa jejak.
 */
async function saveImage(dataUrl: string): Promise<string> {
  const match = dataUrl.match(/^data:image\/([^;]+);base64,(.+)$/);
  if (!match) throw new Error("Format foto tidak dikenali (bukan data URL base64)");

  const ext = MIME_TO_EXT[match[1].trim().toLowerCase()];
  if (!ext) {
    throw new Error(`Format foto tidak didukung: ${match[1]}`);
  }

  const buffer = Buffer.from(match[2], "base64");
  const fileName = `${crypto.randomUUID()}.${ext}`;

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blob = await put(fileName, buffer, {
      access: "public",
      addRandomSuffix: true,
      contentType: `image/${ext === "jpg" ? "jpeg" : ext}`,
    });
    return blob.url;
  }

  const uploadDir = path.join(process.cwd(), "public", "uploads");
  await mkdir(uploadDir, { recursive: true });
  const filePath = path.join(uploadDir, fileName);
  await writeFile(filePath, buffer);
  console.log(`[api/scan] foto disimpan: ${fileName} (${buffer.length} bytes)`);
  return `/uploads/${fileName}`;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = ScanSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      { error: "Data tidak valid. Minimal 1 item dengan nama & kalori." },
      { status: 400 }
    );
  }

  const { items, image, date, mealType } = parsed.data;

  let imagePath: string | null = null;
  let imageWarning: string | null = null;
  if (image) {
    try {
      imagePath = await saveImage(image);
    } catch (err) {
      console.error("[api/scan] gagal simpan foto:", err);
      // Foto gagal disimpan tidak membatalkan pencatatan makanan,
      // tapi harus diberitahukan ke pengguna supaya tidak hilang tanpa jejak.
      imageWarning =
        "Foto gagal disimpan — item tetap tercatat tanpa foto. Coba ulangi dengan foto lain.";
    }
  }

  const d = new Date(date ?? new Date());
  d.setHours(0, 0, 0, 0);
  const end = new Date(d);
  end.setHours(23, 59, 59, 999);

  try {
    const result = await prisma.$transaction(async (tx) => {
      let mealLog = await tx.mealLog.findFirst({
        where: { userId: DEFAULT_USER_ID, date: { gte: d, lte: end }, mealType },
      });

      if (!mealLog) {
        mealLog = await tx.mealLog.create({
          data: { userId: DEFAULT_USER_ID, date: d, mealType, totalCalorie: 0 },
        });
      }

      const created: { id: string; name: string; estimatedCalorie: number }[] = [];
      const historyItems: {
        name: string
        estimatedCalorie: number
        portion: string | null
        quantity: number
        protein: number
        carbs: number
        fat: number
      }[] = [];
      let addedCalorie = 0;
      let addedProtein = 0;
      let addedCarbs = 0;
      let addedFat = 0;

      for (const item of items) {
        const food = await tx.food.create({
          data: {
            name: item.name,
            estimatedCalorie: item.estimatedCalorie,
            category: mealType,
            imageUrl: imagePath,
            protein: item.protein ?? 0,
            carbs: item.carbs ?? 0,
            fat: item.fat ?? 0,
          },
        });

        await tx.mealItem.create({
          data: { mealLogId: mealLog.id, foodId: food.id, quantity: item.quantity },
        });

        const protein = item.protein ?? 0;
        const carbs = item.carbs ?? 0;
        const fat = item.fat ?? 0;
        addedCalorie += item.estimatedCalorie * item.quantity;
        addedProtein += protein * item.quantity;
        addedCarbs += carbs * item.quantity;
        addedFat += fat * item.quantity;
        created.push({
          id: food.id,
          name: item.name,
          estimatedCalorie: item.estimatedCalorie,
        });
        historyItems.push({
          name: item.name,
          estimatedCalorie: item.estimatedCalorie,
          portion: item.portion ?? null,
          quantity: item.quantity,
          protein,
          carbs,
          fat,
        });
      }

      await tx.mealLog.update({
        where: { id: mealLog.id },
        data: { totalCalorie: mealLog.totalCalorie + addedCalorie },
      });

      // Catat satu baris riwayat scan (foto + snapshot item) untuk halaman Riwayat
      const history = await tx.scanHistory.create({
        data: {
          userId: DEFAULT_USER_ID,
          date: d,
          mealType,
          imageUrl: imagePath,
          totalCalorie: addedCalorie,
          itemCount: items.length,
          protein: addedProtein,
          carbs: addedCarbs,
          fat: addedFat,
          items: historyItems,
        },
      });

      return { created, addedCalorie, historyId: history.id };
    });

    return Response.json(
      {
        items: result.created,
        totalCalorie: result.addedCalorie,
        imageUrl: imagePath,
        imageWarning,
        historyId: result.historyId,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[api/scan]", err);
    return Response.json({ error: "Gagal menyimpan makanan" }, { status: 500 });
  }
}