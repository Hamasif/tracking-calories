/**
 * Kompres gambar di browser sebelum dikirim ke server/AI.
 * - Batasi sisi terpanjang (default 1024px)
 * - JPEG quality 0.82
 * - Selalu menghasilkan "data:image/jpeg;base64,..." yang bersih, termasuk
 *   ketika browser melaporkan mime alias (image/pjpeg, image/x-png, image/apng).
 * Menghindari error batas 4MB body Next.js & hemat token vision.
 * Melempar error kalau browser tidak bisa membaca file (mis. HEIC/AVIF asli).
 */
export async function fileToCompressedDataUrl(
  file: File,
  maxSide = 1024,
  quality = 0.82
): Promise<string> {
  const dataUrl = await readAsDataUrl(file)

  let img: HTMLImageElement
  try {
    img = await loadImage(dataUrl)
  } catch {
    // Browser tidak bisa memdecode file (mis. HEIC/AVIF asli)
    throw new Error(
      "Foto tidak bisa dibuka browser (mungkin format HEIC/AVIF). Gunakan JPEG/PNG."
    )
  }
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height))

  // Sudah kecil & memang JPEG murni — aman dikirim apa adanya
  if (dataUrl.startsWith("data:image/jpeg") && scale >= 1 && file.size < 1_500_000) {
    return dataUrl
  }

  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    throw new Error("Browser tidak mendukung pemrosesan foto ini (canvas 2D).")
  }

  // Isi background putih (hindari hitam dari alpha JPEG)
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

  // Selalu kembalikan hasil encode ulang JPEG (normalisasi mime)
  return canvas.toDataURL("image/jpeg", quality)
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}