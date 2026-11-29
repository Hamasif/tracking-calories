"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Camera, Check, RefreshCw, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

interface Suggestion {
  id: string
  name: string
  serving: string | null
  tags: string[]
  estimatedCalorie: number
  protein: number
  carbs: number
  fat: number
  score: number
  fitPct: number
  reason: string
}

interface SlotPlan {
  mealType: string
  label: string
  emoji: string
  budgetKal: number
  isNext: boolean
  done: boolean
  suggestions: Suggestion[]
}

interface Plan {
  consumed: number
  remaining: number
  target: number
  proteinRemaining: number
  carbsRemaining: number
  fatRemaining: number
  openSlots: number
  slots: SlotPlan[]
  aiUsed: boolean
  message: string | null
}

const EMPTY_PLAN: Plan = {
  consumed: 0,
  remaining: 0,
  target: 2000,
  proteinRemaining: 0,
  carbsRemaining: 0,
  fatRemaining: 0,
  openSlots: 0,
  slots: [],
  aiUsed: false,
  message: null,
}

function round1(value: number) {
  return Math.round(value * 10) / 10
}

export default function RekomendasiPage() {
  const [plan, setPlan] = useState<Plan>(EMPTY_PLAN)
  const [loading, setLoading] = useState(true)
  const [aiLoading, setAiLoading] = useState(false)
  const [offset, setOffset] = useState(0)
  const [loggedIds, setLoggedIds] = useState<string[]>([])
  const [savingId, setSavingId] = useState<string | null>(null)

  const load = useCallback(async (nextOffset: number) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/healthy-recommendations?offset=${nextOffset}`, {
        cache: "no-store",
      })
      const data = await res.json()
      setPlan(data)
    } catch {
      setPlan(EMPTY_PLAN)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(0)
  }, [load])

  async function askAi() {
    setAiLoading(true)
    try {
      const res = await fetch("/api/healthy-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slots: plan.slots.filter((s) => !s.done).map((s) => s.mealType).length
            ? plan.slots.filter((s) => !s.done).map((s) => s.mealType)
            : ["sarapan", "siang", "malam", "snack"],
        }),
      })
      const data = await res.json()
      setPlan(data)
      setOffset(0)
    } catch {
      setPlan((prev) => ({ ...prev, message: "Ide AI gagal diambil. Coba lagi." }))
    } finally {
      setAiLoading(false)
    }
  }

  async function logFood(suggestion: Suggestion, mealType: string) {
    setSavingId(suggestion.id)
    try {
      const date = new Date().toISOString().split("T")[0]
      const res = await fetch("/api/meal-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          foodId: suggestion.id,
          quantity: 1,
          date,
          mealType,
        }),
      })
      if (!res.ok) throw new Error("gagal mencatat")
      setLoggedIds((prev) => (prev.includes(suggestion.id) ? prev : [...prev, suggestion.id]))
      await load(offset)
    } catch {
      alert("Gagal mencatat makanan ini")
    } finally {
      setSavingId(null)
    }
  }

  const openSlots = plan.slots.filter((s) => !s.done)

  return (
    <div className="space-y-6">
      {/* Header + ringkas sisa kalori */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">Rekomendasi Makanan Sehat</h2>
          <p className="text-sm text-ink-soft">
            Pilihan pas untuk sisa kalori kamu hari ini
          </p>
        </div>
        <Button onClick={askAi} disabled={aiLoading} className="px-5">
          {aiLoading ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" /> Minta ide AI...
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" /> Minta ide AI
            </>
          )}
        </Button>
      </div>

      {/* Strip ringkas */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div>
            <p className="text-xs text-ink-soft">Terkonsumsi</p>
            <p className="text-xl font-bold text-ink">
              {plan.consumed.toLocaleString("id-ID")}
              <span className="ml-1 text-xs font-medium text-ink-soft">
                / {plan.target.toLocaleString("id-ID")} kal
              </span>
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-soft">Sisa kalori</p>
            <p className="text-xl font-bold text-brand-600">
              {plan.remaining.toLocaleString("id-ID")}
              <span className="ml-1 text-xs font-medium text-ink-soft">kal</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-ink-soft">
            <span className="rounded-lg bg-stat-blue/15 px-2 py-1 text-stat-blue">
              Sisa P {round1(plan.proteinRemaining)}g
            </span>
            <span className="rounded-lg bg-stat-amber/15 px-2 py-1 text-stat-amber">
              Sisa K {round1(plan.carbsRemaining)}g
            </span>
            <span className="rounded-lg bg-stat-violet/15 px-2 py-1 text-stat-violet">
              Sisa L {round1(plan.fatRemaining)}g
            </span>
          </div>
        </div>
        {plan.message && (
          <p className="mt-3 rounded-2xl bg-stat-amber/15 px-3 py-2 text-xs font-medium text-ink">
            {plan.message}
          </p>
        )}
        {plan.aiUsed && (
          <p className="mt-3 rounded-2xl bg-brand-50 px-3 py-2 text-xs font-medium text-brand-700">
            Ide dari AI tersimpan ke katalogmu — bisa langsung dicatat!
          </p>
        )}
        {plan.openSlots <= 1 && plan.remaining > 0 && plan.remaining <= 300 && (
          <p className="mt-3 rounded-2xl bg-stat-amber/15 px-3 py-2 text-xs font-medium text-ink">
            Sisa kalori tinggal {plan.remaining.toLocaleString("id-ID")} kal — pilih snack
            ringan ya.
          </p>
        )}
      </Card>

      {/* Rekomendasi per waktu makan */}
      {loading ? (
        <div className="space-y-5">
          {[0, 1].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-3xl bg-white/70 shadow-soft" />
          ))}
        </div>
      ) : openSlots.length === 0 ? (
        <Card className="flex flex-col items-center p-10 text-center">
          <span className="mb-3 text-4xl">🌙</span>
          <h3 className="text-base font-bold text-ink">Semua waktu makan hari ini sudah lewat</h3>
          <p className="mb-4 text-sm text-ink-soft">
            Rekomendasi berikutnya akan muncul besok pagi. Tetap jaga pola makanmu ya.
          </p>
          <Button onClick={() => load(0)}>Muat ulang rekomendasi</Button>
        </Card>
      ) : (
        <div className="space-y-7">
          {openSlots.map((slot) => (
            <section key={slot.mealType} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
                  <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-canvas text-base">
                    {slot.emoji}
                  </span>
                  {slot.label}
                </h3>
                {slot.isNext && (
                  <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-[11px] font-bold text-brand-700">
                    Selanjutnya
                  </span>
                )}
                <span className="text-xs text-ink-soft">
                  Budget ±{slot.budgetKal.toLocaleString("id-ID")} kal
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const next = offset + 1
                    setOffset(next)
                    load(next)
                  }}
                  className="ml-auto text-ink-soft"
                >
                  <RefreshCw className="h-4 w-4" /> Ganti rekomendasi
                </Button>
              </div>

              {slot.suggestions.length === 0 ? (
                <Card className="p-6 text-center text-sm text-ink-soft">
                  Belum ada makanan yang muat budget slot ini.
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {slot.suggestions.map((item) => {
                    const logged = loggedIds.includes(item.id)
                    const overBudget = item.fitPct > 100
                    return (
                      <Card key={`${slot.mealType}-${item.id}`} className="flex flex-col p-4">
                        <div className="mb-1 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="truncate font-bold text-ink">{item.name}</h4>
                            {item.serving && (
                              <p className="text-xs text-ink-soft">{item.serving}</p>
                            )}
                          </div>
                          <span className="shrink-0 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">
                            {item.estimatedCalorie} kal
                          </span>
                        </div>

                        {/* Kecocokan dengan budget slot */}
                        <div className="mb-2 mt-2">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                            <div
                              className={`h-full rounded-full ${
                                overBudget ? "bg-stat-amber" : "bg-brand-500"
                              }`}
                              style={{ width: `${Math.min(100, item.fitPct)}%` }}
                            />
                          </div>
                          <p className="mt-1 text-[11px] text-ink-soft">
                            {overBudget
                              ? `Melebihi ${item.fitPct - 100}% budget slot ini`
                              : `Muat ${item.fitPct}% budget slot ini`}
                          </p>
                        </div>

                        <p className="mb-2 text-xs italic text-ink-soft">{item.reason}</p>

                        {item.tags.length > 0 && (
                          <div className="mb-3 flex flex-wrap gap-1.5">
                            {item.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-lg bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-soft"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mb-3 flex gap-1.5 text-[11px] font-semibold text-ink-soft">
                          <span className="rounded-lg bg-stat-blue/10 px-2 py-1 text-stat-blue">
                            P {round1(item.protein)}g
                          </span>
                          <span className="rounded-lg bg-stat-amber/10 px-2 py-1 text-stat-amber">
                            K {round1(item.carbs)}g
                          </span>
                          <span className="rounded-lg bg-stat-violet/10 px-2 py-1 text-stat-violet">
                            L {round1(item.fat)}g
                          </span>
                        </div>

                        <div className="mt-auto">
                          {logged ? (
                            <span className="flex items-center justify-center gap-1.5 rounded-2xl bg-brand-100 py-2.5 text-sm font-bold text-brand-700">
                              <Check className="h-4 w-4" /> Tercatat
                            </span>
                          ) : (
                            <Button
                              onClick={() => logFood(item, slot.mealType)}
                              disabled={savingId === item.id}
                              className="w-full py-2.5"
                            >
                              Catat ke {slot.label}
                            </Button>
                          )}
                        </div>
                      </Card>
                    )
                  })}
                </div>
              )}
            </section>
          ))}

          {/* Waktu makan yang sudah lewat */}
          {plan.slots.filter((s) => s.done).length > 0 && (
            <p className="text-xs text-ink-faint">
              Sudah lewat hari ini:{" "}
              {plan.slots
                .filter((s) => s.done)
                .map((s) => s.label)
                .join(", ")}
            </p>
          )}

          <Card className="flex flex-col items-center gap-4 p-6 text-center sm:flex-row sm:text-left">
            <span className="text-3xl">🥗</span>
            <div className="flex-1">
              <h3 className="text-base font-bold text-ink">Makananmu belum ada di daftar?</h3>
              <p className="text-sm text-ink-soft">
                Scan piringmu, lalu makanan itu bisa ikut direkomendasikan lain waktu.
              </p>
            </div>
            <Link
              href="/scan"
              className="flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white"
            >
              <Camera className="h-4 w-4" /> Scan Makanan
            </Link>
          </Card>
        </div>
      )}
    </div>
  )
}