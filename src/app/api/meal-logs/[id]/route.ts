export const dynamic = "force-dynamic";

import { prisma } from "@/lib/prisma";

/**
 * Hapus satu entri riwayat (semua item dalam satu hari + waktu makan).
 * Dipakai tombol hapus di kartu Riwayat. Makanan di katalog tetap ada.
 */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const log = await prisma.mealLog.findUnique({
    where: { id: params.id },
    include: { items: true },
  });

  if (!log) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  // Hapus item dulu, lalu log-nya (MealItem juga sudah cascade dari MealLog)
  await prisma.mealItem.deleteMany({ where: { mealLogId: log.id } });
  await prisma.mealLog.delete({ where: { id: log.id } });

  return Response.json({ success: true, deletedItems: log.items.length });
}