/**
 * Mesin rekomendasi makanan sehat (rules-based, tanpa DB).
 *
 * Prinsip:
 * - Sisa kalori hari ini dibagi rata ke slot waktu makan yang masih datang,
 *   jadi tiap waktu makan dapat "budget" kalori.
 * - Setiap makanan dapat skor sehat dari makro + tag gizi.
 * - Makanan yang sudah dimakan hari ini dihindari (variasi menu).
 * - Hasil bisa digeser dengan `offset` untuk tombol "Ganti" (rotasi list).
 *
 * Semua fungsi murni agar mudah diuji dan dipakai di API maupun nanti di UI.
 */
import { MACRO_TARGETS, MEAL_SLOTS, MIN_SLOT_CALORIE } from "@/lib/constants"

export interface FoodInput {
  id: string
  name: string
  estimatedCalorie: number
  protein: number
  carbs: number
  fat: number
  category: string | null
  serving: string | null
  tags: string[]
}

export interface EatenInput {
  name: string
  mealType: string
  quantity: number
  estimatedCalorie: number
  protein?: number
  carbs?: number
  fat?: number
}

export interface EngineInput {
  foods: FoodInput[]
  eatenToday: EatenInput[]
  targetCalorie: number
  now?: Date
  offset?: number
}

export interface Suggestion {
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

export interface SlotPlan {
  mealType: string
  label: string
  emoji: string
  budgetKal: number
  isNext: boolean
  done: boolean
  suggestions: Suggestion[]
}

export interface RecommendationPlan {
  consumed: number
  remaining: number
  target: number
  proteinRemaining: number
  carbsRemaining: number
  fatRemaining: number
  openSlots: number
  slots: SlotPlan[]
}

export const SLOTS_PER_PAGE = 3

const TAG_BONUS: Record<string, number> = {
  sehat: 12,
  "rendah kalori": 6,
  "tinggi serat": 6,
  "rendah lemak": 6,
  probiotik: 4,
  "tinggi protein": 8,
}

const TAG_PENALTY: Record<string, number> = {
  "tinggi lemak": -10,
  "cepat saji": -8,
  "gula tambah": -8,
}

function calorieOf(food: FoodInput) {
  return food.estimatedCalorie > 0 ? food.estimatedCalorie : 1
}

export function healthScore(food: FoodInput): number {
  const kcal = calorieOf(food)
  const proteinDensity = (food.protein * 4) / kcal
  const fatRatio = (food.fat * 9) / kcal

  let score = 50 + proteinDensity * 120 - fatRatio * 80

  if (food.estimatedCalorie > 600) score -= 20
  else if (food.estimatedCalorie > 450) score -= 12
  else if (food.estimatedCalorie > 300) score -= 6

  for (const tag of food.tags) {
    score += TAG_BONUS[tag] ?? 0
    score += TAG_PENALTY[tag] ?? 0
  }

  return Math.max(0, Math.min(100, Math.round(score)))
}

function reasonOf(food: FoodInput, fitPct: number): string {
  const kcal = calorieOf(food)
  const proteinDensity = (food.protein * 4) / kcal
  const fatRatio = (food.fat * 9) / kcal
  const parts: string[] = []

  if (food.tags.includes("tinggi protein") || proteinDensity >= 0.25) {
    parts.push(`Padat protein ${Math.round(food.protein)}g`)
  }
  if (food.tags.includes("rendah kalori")) parts.push("Rendah kalori")
  if (food.tags.includes("rendah lemak") || (fatRatio <= 0.25 && food.fat > 0)) {
    parts.push("Rendah lemak")
  }
  if (food.tags.includes("tinggi serat")) parts.push("Kaya serat")
  if (food.tags.includes("probiotik")) parts.push("Probiotik")
  if (food.tags.includes("cepat saji")) parts.push("Cepat saji")
  if (fatRatio >= 0.45) parts.push(`Lemak ${Math.round(food.fat)}g`)
  if (fitPct >= 100) parts.push("Pas untuk slot ini")

  if (parts.length === 0) parts.push(food.serving ? `Porsi ${food.serving}` : "Porsi wajar")
  return parts.slice(0, 3).join(" · ")
}

function rotate<T>(list: T[], offset: number, count: number): T[] {
  if (list.length === 0) return []
  const start = ((offset % list.length) + list.length) % list.length
  const out: T[] = []
  for (let i = 0; i < Math.min(count, list.length); i += 1) {
    out.push(list[(start + i) % list.length])
  }
  return out
}

function normalizeName(name: string) {
  return name.trim().toLowerCase()
}

function budgetOf(remaining: number, openSlots: number) {
  if (openSlots <= 0) return 0
  const budget = remaining / openSlots
  if (budget < MIN_SLOT_CALORIE) return openSlots > 1 ? MIN_SLOT_CALORIE : Math.max(0, remaining)
  return Math.round(budget)
}

export function buildRecommendationPlan(input: EngineInput): RecommendationPlan {
  const now = input.now ?? new Date()
  const offset = input.offset ?? 0

  const consumed = input.eatenToday.reduce(
    (sum, i) => sum + i.estimatedCalorie * i.quantity,
    0
  )
  const remaining = Math.max(0, input.targetCalorie - consumed)

  const proteinEaten = input.eatenToday.reduce(
    (sum, i) => sum + (i.protein ?? 0) * i.quantity,
    0
  )
  const carbsEaten = input.eatenToday.reduce((sum, i) => sum + (i.carbs ?? 0) * i.quantity, 0)
  const fatEaten = input.eatenToday.reduce((sum, i) => sum + (i.fat ?? 0) * i.quantity, 0)

  const slotStatus = MEAL_SLOTS.map((slot) => ({
    ...slot,
    done: now.getHours() >= slot.untilHour,
  }))
  const openSlotCount = slotStatus.filter((s) => !s.done).length
  const firstOpenIndex = slotStatus.findIndex((s) => !s.done)

  const eatenNames = new Set(input.eatenToday.map((i) => normalizeName(i.name)))
  let pool = input.foods.filter((f) => !eatenNames.has(normalizeName(f.name)))
  if (pool.length < 4) pool = input.foods

  const usedIds = new Set<string>()

  const slots: SlotPlan[] = slotStatus.map((slot, index) => {
    const budget = budgetOf(remaining, openSlotCount)
    const isNext = index === firstOpenIndex

    let candidates = pool
      .filter((f) => f.estimatedCalorie <= budget * 1.15)
      .sort((a, b) => healthScore(b) - healthScore(a) || a.estimatedCalorie - b.estimatedCalorie)

    if (candidates.length === 0) {
      candidates = [...pool].sort(
        (a, b) => a.estimatedCalorie - b.estimatedCalorie || healthScore(b) - healthScore(a)
      )
    }

    // Utamakan makanan yang belum dipakai slot lain di layar yang sama
    const fresh = candidates.filter((f) => !usedIds.has(f.id))
    const ranked = (fresh.length >= 2 ? fresh : candidates)
      .map((f) => ({ food: f, score: healthScore(f) }))
      .sort((a, b) => b.score - a.score || a.food.estimatedCalorie - b.food.estimatedCalorie)
      .map((entry) => entry.food)

    const picked = rotate(ranked, offset + index, SLOTS_PER_PAGE)
    picked.forEach((f) => usedIds.add(f.id))

    const suggestions: Suggestion[] = picked.map((food) => {
      const fitPct = budget > 0 ? Math.min(999, Math.round((food.estimatedCalorie / budget) * 100)) : 0
      return {
        id: food.id,
        name: food.name,
        serving: food.serving,
        tags: food.tags,
        estimatedCalorie: food.estimatedCalorie,
        protein: food.protein,
        carbs: food.carbs,
        fat: food.fat,
        score: healthScore(food),
        fitPct,
        reason: reasonOf(food, fitPct),
      }
    })

    return {
      mealType: slot.value,
      label: slot.label,
      emoji: slot.emoji,
      budgetKal: budget,
      isNext,
      done: slot.done,
      suggestions,
    }
  })

  return {
    consumed,
    remaining,
    target: input.targetCalorie,
    proteinRemaining: Math.max(0, Math.round((MACRO_TARGETS.protein - proteinEaten) * 10) / 10),
    carbsRemaining: Math.max(0, Math.round((MACRO_TARGETS.carbs - carbsEaten) * 10) / 10),
    fatRemaining: Math.max(0, Math.round((MACRO_TARGETS.fat - fatEaten) * 10) / 10),
    openSlots: openSlotCount,
    slots,
  }
}