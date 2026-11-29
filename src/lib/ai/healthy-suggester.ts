/**
 * Ide rekomendasi makanan sehat via Groq (teks).
 *
 * Dipakai tombol "Minta ide AI" di halaman Rekomendasi. Hasil AI divalidasi
 * dengan Zod dan nantinya disimpan ke tabel Food oleh API (source: "ai").
 * Tanpa GROQ_API_KEY atau saat API gagal, pemanggil jatuh ke mode rules.
 */
import { z } from "zod"

export interface HealthyIdea {
  name: string
  mealType: "sarapan" | "siang" | "malam" | "snack"
  serving: string
  estimatedCalorie: number
  protein: number
  carbs: number
  fat: number
  tags: string[]
  reason: string
}

const ALLOWED_TAGS = [
  "tinggi protein",
  "rendah kalori",
  "rendah lemak",
  "tinggi serat",
  "sumber karbo",
  "probiotik",
  "sehat",
  "cepat saji",
  "gula tambah",
  "minuman",
  "netral",
]

const HealthyIdeaSchema = z.object({
  name: z.string().min(1),
  mealType: z.enum(["sarapan", "siang", "malam", "snack"]),
  serving: z.string().min(1),
  estimatedCalorie: z.number().nonnegative(),
  protein: z.number().nonnegative().default(0),
  carbs: z.number().nonnegative().default(0),
  fat: z.number().nonnegative().default(0),
  tags: z.array(z.string()).default([]),
  reason: z.string().default(""),
})

const HealthyIdeasSchema = z.object({
  items: z.array(HealthyIdeaSchema),
})

const TAG_VOCAB = ALLOWED_TAGS.join(", ")

const SYSTEM_PROMPT = `Kamu adalah ahli gizi yang membantu pengguna aplikasi tracking kalori berbahasa Indonesia.
Tugasmu: sarankan makanan SEHAT yang umum ditemukan di Indonesia, sesuai slot waktu makan yang diminta.

Aturan:
- Pilih makanan bergizi seimbang: ada sumber protein, karbo kompleks, dan/atau sayur-buah.
- Wajar, terjangkau, dan mudah dibuat/dibeli di Indonesia.
- Estimasi kalori dan makro harus realistis untuk porsi yang kamu sebut.
- Gunakan HANYA tag dari daftar: ${TAG_VOCAB}
- Jangan mengulang makanan yang sudah dimakan pengguna (akan diberitahu bila perlu dihindari).

Balas HANYA dengan JSON valid (tanpa markdown, tanpa penjelasan) dengan format:
{
  "items": [
    {
      "name": "nama makanan dalam Bahasa Indonesia",
      "mealType": satu dari "sarapan"|"siang"|"malam"|"snack",
      "serving": "porsi wajar, mis. '1 mangkuk sedang'",
      "estimatedCalorie": estimasi kalori integer,
      "protein": gram protein (desimal),
      "carbs": gram karbohidrat (desimal),
      "fat": gram lemak (desimal),
      "tags": ["label", "dari", "daftar"],
      "reason": "alasan singkat maksimal 6 kata, mis. 'Tinggi protein dan serat'"
    }
  ]
}
Setiap slot yang diminta harus diisi maksimal 4 makanan.`

export interface HealthySuggestionsResult {
  items: HealthyIdea[]
  source: "groq" | "fallback"
  message: string | null
}

function fallback(message: string): HealthySuggestionsResult {
  return { items: [], source: "fallback", message }
}

/**
 * @param slots slot waktu makan yang ingin diberi ide
 * @param eatenNames nama makanan yang sudah dimakan hari ini (untuk dihindari)
 * @param remaining sisa kalori hari ini (untuk ukuran porsi yang masuk akal)
 */
export async function suggestHealthyIdeas(
  slots: string[],
  eatenNames: string[],
  remaining: number
): Promise<HealthySuggestionsResult> {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) {
    return fallback(
      "AI belum dikonfigurasi (GROQ_API_KEY kosong). Rekomendasi memakai katalog makanan Anda."
    )
  }

  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.GROQ_TEXT_MODEL ?? process.env.GROQ_VISION_MODEL ?? "qwen/qwen3.8-27b",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              `Slot waktu makan: ${slots.join(", ")}.`,
              `Sisa kalori pengguna hari ini: ${remaining} kalori.`,
              eatenNames.length > 0
                ? `Hindari makanan ini: ${eatenNames.join(", ")}.`
                : "Tidak ada makanan yang sudah dimakan hari ini.",
              "Berikan maksimal 4 makanan sehat per slot.",
            ].join("\n"),
          },
        ],
        temperature: 0.4,
        max_completion_tokens: 1400,
        response_format: { type: "json_object" },
      }),
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => "")
      console.error(`[suggestHealthyIdeas] Groq API ${res.status}: ${detail.slice(0, 300)}`)
      if (res.status === 401) {
        return fallback("API key Groq tidak valid. Periksa GROQ_API_KEY.")
      }
      if (res.status === 429) {
        return fallback("Groq rate limit tercapai. Coba lagi beberapa saat.")
      }
      return fallback("Ide AI gagal diambil. Rekomendasi memakai katalog makanan Anda.")
    }

    const data = await res.json()
    const raw: string = data.choices?.[0]?.message?.content ?? ""
    const jsonMatch = raw.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error("Respons AI tidak mengandung JSON")

    const parsed = HealthyIdeasSchema.parse(JSON.parse(jsonMatch[0]))
    const validTags = new Set(ALLOWED_TAGS)

    const items = parsed.items
      .map((item) => ({
        name: item.name.trim(),
        mealType: item.mealType,
        serving: item.serving.trim(),
        estimatedCalorie: Math.round(item.estimatedCalorie),
        protein: Math.round(item.protein * 10) / 10,
        carbs: Math.round(item.carbs * 10) / 10,
        fat: Math.round(item.fat * 10) / 10,
        tags: item.tags.map((t) => t.trim().toLowerCase()).filter((t) => validTags.has(t)),
        reason: item.reason.trim().slice(0, 80),
      }))
      .filter((item) => item.name && item.estimatedCalorie > 0)
      .slice(0, 16)

    if (items.length === 0) {
      return fallback("AI tidak memberi ide yang valid. Rekomendasi memakai katalog Anda.")
    }

    return { items, source: "groq", message: null }
  } catch (err) {
    console.error("[suggestHealthyIdeas]", err)
    return fallback("Ide AI gagal diproses. Rekomendasi memakai katalog makanan Anda.")
  }
}