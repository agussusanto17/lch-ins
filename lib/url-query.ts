// Browser back restores the cached page with its original server props, so
// tabs and filters live in the URL, where the restored page can read them back.
export function replaceQuery(updates: Record<string, string | null>) {
  const params = new URLSearchParams(window.location.search)
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  const query = params.toString()
  if (query === window.location.search.slice(1)) return
  const path = window.location.pathname
  window.history.replaceState(null, "", query ? `${path}?${query}` : path)
}

/** Nilai satu kunci dari `searchParams` halaman; kunci yang tidak ada menjadi teks kosong. */
export function queryValue(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

export const PAGE_SIZES = [10, 25, 50, 100]

export interface Paging {
  page: number
  pageSize: number
}

/** Kunci `page` dan `size`; nilai yang tidak dikenal kembali ke halaman pertama, 10 baris. */
export function parsePaging(sp: Record<string, string | string[] | undefined>): Paging {
  const page = Math.floor(Number(queryValue(sp.page)))
  const size = Number(queryValue(sp.size))
  return {
    page: page >= 1 ? page : 1,
    pageSize: PAGE_SIZES.includes(size) ? size : PAGE_SIZES[0],
  }
}

export function setPaging(sp: URLSearchParams, { page, pageSize }: Paging) {
  if (page > 1) sp.set("page", String(page))
  if (pageSize !== PAGE_SIZES[0]) sp.set("size", String(pageSize))
}
