import { headers } from "next/headers"
import { connection } from "next/server"

import { Toaster } from "@/components/ui/sonner"
import { requireAccess } from "@/lib/server/session"

export default async function PrintLayout({
  children,
}: {
  children: React.ReactNode
}) {
  await connection()
  const pathname = (await headers()).get("x-pathname") ?? "/"
  await requireAccess(pathname)

  return (
    <div className="min-h-svh bg-muted/50 print:bg-white print:min-h-0 print:overflow-visible print:h-auto">
      {children}
      {/* Pesan dari tombol di halaman cetak, misalnya Save Word. Tidak ikut tercetak. */}
      <div className="print:hidden">
        <Toaster position="top-center" />
      </div>
    </div>
  )
}
