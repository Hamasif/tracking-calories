"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import NextImage from "next/image"
import { Camera, Images as ImagesIcon, Maximize2, Search, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

const MEAL_TYPE_META: Record<string, { label: string; emoji: string }> = {
  sarapan: { label: "Sarapan", emoji: "🌅" },
  siang: { label: "Makan siang", emoji: "☀️" },
  malam: { label: "Makan malam", emoji: "🌙" },
  snack: { label: "Snack", emoji: "🍬" },
}

const MEAL_FILTERS = [
  { value: "semua", label: "Semua" },
  { value: "sarapan", label: "Sarapan", emoji: "🌅" },
  { value: "siang", label: "Siang", emoji: "☀️" },
  { value: "malam", label: "Malam", emoji: "🌙" },
  { value: "snack", label: "Snack", emoji: "🍬" },
]

interface HistoryItem {
  /** id MealItem — untuk hapus per item */
  id: string
  name: string
  estimatedCalorie: number
  portion: string | null
  quantity: number
  protein: number
  carbs: number
  fat: number
}

interface ScanEntry {
  id: string
  date: string
  createdAt: string
  mealType: string
  imageUrl: string | null
  totalCalorie: number
  itemCount: number
  macros: { protein: number; carbs: number; fat: number }
  items: HistoryItem[]
}

function dateKeyOf(iso: string) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`
}

function dateLabelOf(key: string) {
  const [y, m, d] = key.split("-").map(Number)
  const now = new Date()
  const todayKey = dateKeyOf(now.toISOString())
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (key === todayKey) return "Hari ini"
  if (key === dateKeyOf(yesterday.toISOString())) return "Kemarin"
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  })
}

function timeLabelOf(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
}

function round1(value: number) {
  return Math.round(value * 10) / 10
}

export default function HistoryPage() {
  const router = useRouter()
  const [entries, setEntries] = useState<ScanEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [mealType, setMealType] = useState("semua")
  const [query, setQuery] = useState("")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null)
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    loadHistory()
  }, [mealType, dateFrom, dateTo])

  async function loadHistory() {
    setLoading(true)
    try {
      const params = new URLSearchParams({ mealType, limit: "100" })
      if (dateFrom) params.set("from", dateFrom)
      if (dateTo) params.set("to", dateTo)
      const res = await fetch(`/api/scan-history?${params.toString()}`)
      const data = await res.json()
      setEntries(data.entries ?? [])
    } catch {
      setEntries([])
    } finally {
      setLoading(false)
    }
  }

  /** Hapus satu kartu entri (semua item dalam satu hari + waktu makan) */
  async function deleteEntry(id: string) {
    if (!confirm("Hapus semua item pada catatan ini?")) return
    setDeletingEntryId(id)
    try {
      const res = await fetch(`/api/meal-logs/${id}`, { method: "DELETE" })
      if (!res.ok) throw new Error("gagal hapus catatan")
      await loadHistory()
    } catch {
      alert("Gagal menghapus catatan")
    } finally {
      setDeletingEntryId(null)
    }
  }

  /** Hapus satu item makanan dari dalam kartu */
  async function deleteItem(itemId: string) {
    if (!confirm("Hapus item makanan ini?")) return
    setDeletingItemId(itemId)
    try {
      const res = await fetch(`/api/meal-items/${itemId}`, { method: "DELETE" })
      if (!res.ok) throw new Error("gagal hapus item")
      await loadHistory()
    } catch {
      alert("Gagal menghapus item")
    } finally {
      setDeletingItemId(null)
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((entry) =>
      entry.items.some(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.portion ?? "").toLowerCase().includes(q)
      )
    )
  }, [entries, query])

  const groups = useMemo(() => {
    const map = new Map<string, ScanEntry[]>()
    for (const entry of filtered) {
      const key = dateKeyOf(entry.date)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(entry)
    }
    return Array.from(map.entries()).map(([key, list]) => ({ key, list }))
  }, [filtered])

  const totalItems = filtered.reduce((sum, e) => sum + e.itemCount, 0)

  return (
    <div className="space-y-6">
      {/* Header halaman */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">Riwayat Makan</h2>
          <p className="text-sm text-ink-soft">
            Semua makanan yang pernah kamu catat beserta fotonya
          </p>
        </div>
        <span className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink-soft shadow-soft">
          <ImagesIcon className="h-4 w-4 text-brand-600" />
          {filtered.length} catatan · {totalItems} item
        </span>
      </div>

      {/* Filter waktu makan + pencarian */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="scroll-x -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {MEAL_FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setMealType(f.value)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                mealType === f.value
                  ? "bg-brand-500 text-white shadow-soft"
                  : "bg-white text-ink-soft shadow-soft hover:text-ink"
              }`}
            >
              {f.emoji ? `${f.emoji} ` : ""}
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama makanan..."
            className="h-10 w-full rounded-full border border-black/10 bg-white pl-9 pr-3 text-sm text-ink shadow-soft focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
      </div>

      {/* Filter rentang tanggal */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-ink-soft">Dari</span>
        <input
          type="date"
          value={dateFrom}
          max={dateTo || undefined}
          onChange={(e) => setDateFrom(e.target.value)}
          className="h-10 rounded-2xl border border-black/10 bg-white px-3 text-sm text-ink shadow-soft focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        <span className="text-xs font-semibold text-ink-soft">sampai</span>
        <input
          type="date"
          value={dateTo}
          min={dateFrom || undefined}
          onChange={(e) => setDateTo(e.target.value)}
          className="h-10 rounded-2xl border border-black/10 bg-white px-3 text-sm text-ink shadow-soft focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        {(dateFrom || dateTo) && (
          <button
            onClick={() => {
              setDateFrom("")
              setDateTo("")
            }}
            className="flex items-center gap-1 rounded-full bg-white px-3 py-2 text-sm font-semibold text-ink-soft shadow-soft transition-colors hover:text-ink"
          >
            <X className="h-3.5 w-3.5" /> Reset tanggal
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-3xl bg-white/70 shadow-soft" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="flex flex-col items-center p-10 text-center">
          <span className="mb-3 text-4xl">📷</span>
          <h3 className="text-base font-bold text-ink">
            {entries.length === 0 ? "Belum ada riwayat" : "Tidak ada yang cocok"}
          </h3>
          <p className="mb-4 text-sm text-ink-soft">
            {entries.length === 0
              ? "Setiap kali kamu mencatat makanan — lewat scan foto/AI maupun input manual — hasilnya akan tersimpan di sini lengkap dengan foto dan rincian tiap item."
              : "Coba ganti kata kunci, filter waktu makan, atau rentang tanggal."}
          </p>
          {entries.length === 0 && (
            <Button onClick={() => router.push("/scan")}>
              <Camera className="h-4 w-4" /> Scan Makanan
            </Button>
          )}
        </Card>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.key} className="space-y-4">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-bold uppercase tracking-wider text-ink-soft">
                  {dateLabelOf(group.key)}
                </h3>
                <span className="h-px flex-1 bg-black/5" />
              </div>

              <div className="space-y-4">
                {group.list.map((entry) => {
                  const meta = MEAL_TYPE_META[entry.mealType] ?? {
                    label: entry.mealType,
                    emoji: "🍱",
                  }
                  return (
                    <Card key={entry.id} className="overflow-hidden hover:shadow-lift">
                      <div className="flex flex-col sm:flex-row">
                        {/* Foto hasil scan */}
                        <div className="relative h-52 w-full shrink-0 bg-canvas sm:h-auto sm:w-52">
                          {entry.imageUrl ? (
                            <>
                              <NextImage
                                src={entry.imageUrl}
                                alt={`Foto ${entry.mealType}`}
                                fill
                                className="object-cover"
                                sizes="(max-width: 640px) 100vw, 208px"
                              />
                              <button
                                onClick={() => setPreview(entry.imageUrl)}
                                aria-label="Lihat foto besar"
                                className="absolute bottom-3 right-3 flex h-9 items-center gap-1.5 rounded-full bg-ink/70 px-3 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-ink"
                              >
                                <Maximize2 className="h-3.5 w-3.5" /> Foto
                              </button>
                            </>
                          ) : (
                            <div className="flex h-full items-center justify-center text-4xl">
                              🍱
                            </div>
                          )}
                        </div>

                        {/* Rincian per item */}
                        <div className="min-w-0 flex-1 p-4 sm:p-5">
                          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
                              {meta.emoji} {meta.label}
                            </span>
                            <span className="text-xs font-medium text-ink-soft">
                              {timeLabelOf(entry.createdAt)}
                            </span>
                            <span className="ml-auto text-sm font-bold text-ink">
                              {entry.totalCalorie.toLocaleString("id-ID")}
                              <span className="ml-0.5 text-xs font-medium text-ink-soft">
                                {" "}
                                kal
                              </span>
                            </span>
                            <button
                              onClick={() => deleteEntry(entry.id)}
                              disabled={deletingEntryId === entry.id}
                              aria-label="Hapus catatan ini"
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink-soft shadow-soft transition-colors hover:bg-stat-rose/10 hover:text-stat-rose disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="space-y-2.5">
                            {entry.items.map((item, index) => (
                              <div
                                key={`${entry.id}-${index}`}
                                className="flex items-center gap-3 rounded-2xl bg-canvas/70 p-3"
                              >
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-ink-soft shadow-soft">
                                  {index + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-semibold text-ink">
                                    {item.name}
                                  </p>
                                  <p className="text-xs text-ink-soft">
                                    {[
                                      item.portion,
                                      `${item.estimatedCalorie} kal${
                                        item.quantity > 1 ? ` × ${item.quantity}` : ""
                                      }`,
                                      `${round1(item.protein * item.quantity)}P · ${round1(
                                        item.carbs * item.quantity
                                      )}K · ${round1(item.fat * item.quantity)}L`,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                </div>
                                <button
                                  onClick={() => deleteItem(item.id)}
                                  disabled={deletingItemId === item.id}
                                  aria-label={`Hapus ${item.name}`}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-ink-soft shadow-soft transition-colors hover:bg-stat-rose/10 hover:text-stat-rose disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </Card>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Lightbox foto besar */}
      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 p-4 backdrop-blur-sm"
          onClick={() => setPreview(null)}
        >
          <div className="relative h-[80vh] w-full max-w-2xl">
            <NextImage
              src={preview}
              alt="Foto scan"
              fill
              className="object-contain"
              sizes="(max-width: 768px) 100vw, 672px"
            />
          </div>
          <button
            onClick={() => setPreview(null)}
            aria-label="Tutup"
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink shadow-soft"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  )
}