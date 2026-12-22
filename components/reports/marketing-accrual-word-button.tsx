"use client"

import * as React from "react"
import { FileDown, Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import type { AccrualForm, AccrualFormMeta } from "@/lib/marketing-accrual"

/** Simpan form accrual ke Word untuk melengkapi isian manual, seperti Save Word di Cover Note. */
export function MarketingAccrualWordButton({
  forms,
  meta,
  fileName,
}: {
  forms: AccrualForm[]
  meta: AccrualFormMeta
  fileName: string
}) {
  const [saving, setSaving] = React.useState(false)

  async function save() {
    setSaving(true)
    try {
      const { exportAccrualDocx } = await import("@/lib/marketing-accrual-docx")
      await exportAccrualDocx(forms, meta, fileName)
      toast.success("Form accrual tersimpan ke Word (.docx)", {
        description: `${forms.length} form`,
      })
    } catch (err) {
      console.error(err)
      toast.error("Gagal menyimpan form ke Word")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Button variant="outline" size="sm" disabled={saving || !forms.length} onClick={save}>
      {saving ? (
        <Loader2 data-icon="inline-start" className="animate-spin" />
      ) : (
        <FileDown data-icon="inline-start" />
      )}
      {saving ? "Menyiapkan Word…" : "Save Word"}
    </Button>
  )
}
