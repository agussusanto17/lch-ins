"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  BookOpenText,
  Check,
  PackagePlus,
  Pencil,
  RotateCcw,
  Search,
  X,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { RichTextEditor } from "@/components/ui/rich-text-editor"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  CLAUSES,
  resolveSlipClauses,
  wordingHtml,
  wordingText,
  type ClassOfBusiness,
  type ClauseOverride,
} from "@/lib/data"
import { useFormOptions } from "@/components/shared/form-options-provider"
import { clauseFitsSlip } from "@/lib/clause-filter"
import {
  CLAUSE_GROUP_SUGGESTIONS,
  CLAUSE_GROUP_TITLE_MAX,
  addClauseToGroup,
  clauseGroupBlocks,
  clauseGroupOf,
  clauseGroupsOfMaster,
  clauseKeyInGroup,
  clauseMasterId,
  groupedClauseOrder,
  installPackage,
  moveClause,
  moveClauseGroup,
  moveClauseToGroup,
  packageToInstall,
  renameClauseGroup,
  type ClauseGroups,
} from "@/lib/clause-groups"
import { coversFor } from "@/lib/form-options"
import { cn } from "@/lib/utils"
import {
  getClausesForPickerAction,
  type ClausePickerItem,
} from "@/app/(app)/placement/actions"

/** Nilai pilihan kelompok: tanpa judul dan kelompok baru. */
const NO_GROUP = "__tanpa_judul__"
const NEW_GROUP = "__kelompok_baru__"

/** Judul kelompok klausula, disimpan saat blur atau Enter supaya tidak bergabung di tengah mengetik. */
function GroupTitleInput({
  title,
  listId,
  onCommit,
}: {
  title: string
  listId: string
  onCommit: (title: string) => void
}) {
  const [draft, setDraft] = React.useState(title)
  const [prev, setPrev] = React.useState(title)
  if (prev !== title) {
    setPrev(title)
    setDraft(title)
  }
  return (
    <Input
      className="h-8 flex-1 text-xs font-semibold"
      aria-label="Judul kelompok klausula"
      list={listId}
      maxLength={CLAUSE_GROUP_TITLE_MAX}
      placeholder="Tanpa judul. Ketik judul kelompok, misalnya Extensions"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          onCommit(draft)
        }
      }}
    />
  )
}

/**
 * Pilihan kelompok tetap: nilai di `groups`, label pilihan, judul kelompok di daftar, dan label
 * pendek penanda di daftar master. Klausula yang sama boleh dipasang di beberapa kelompok tetap.
 */
export interface FixedClauseGroups {
  options: { value: string; label: string; title: string; short?: string }[]
  /** Urutan klausula setelah pilihan atau kelompok berubah, misalnya urutan section cetak. */
  order: (ids: string[], groups: ClauseGroups) => string[]
  /** Petunjuk di atas daftar klausula terpilih. */
  hint: string
}

/**
 * Dua picker slip Property (Section 1 dan 2) berbagi satu permintaan daftar klausula (ratusan KB).
 * Picker yang mount sesudah permintaan selesai mengambil ulang.
 */
let pendingClauses: ReturnType<typeof getClausesForPickerAction> | null = null

function loadPickerClauses() {
  pendingClauses ??= getClausesForPickerAction().finally(() => {
    pendingClauses = null
  })
  return pendingClauses
}

export function ClausePicker({
  cob,
  typeOfCover,
  typeOfCover2,
  selected,
  overrides,
  copies,
  onChange,
  onOverridesChange,
  groups,
  onGroupsChange,
  fixedGroups,
  taken,
  masterClauses: propMasterClauses,
}: {
  cob: ClassOfBusiness
  typeOfCover: string
  /** Type of cover kedua slip Property (Earthquake). */
  typeOfCover2?: string
  selected: string[]
  overrides: Record<string, ClauseOverride>
  /**
   * Salinan klausula di slip; klausula yang sudah nonaktif di master (misalnya EQVET)
   * tampil dari sini supaya tetap terlihat dan bisa dilepas.
   */
  copies?: Record<string, ClauseOverride>
  onChange: (ids: string[]) => void
  onOverridesChange: (overrides: Record<string, ClauseOverride>) => void
  /**
   * Judul kelompok per klausul (slip tanpa section). Bila `onGroupsChange` diisi,
   * daftar terpilih bisa dikelompokkan, misalnya Extensions dan General Conditions.
   */
  groups?: ClauseGroups
  onGroupsChange?: (groups: ClauseGroups) => void
  /**
   * Kelompok tetap menggantikan judul bebas, misalnya section slip Marine Hull jadwal kapal
   * (Harry, 30 November 2026). Butuh `onGroupsChange`.
   */
  fixedGroups?: FixedClauseGroups
  /** Klausula yang sudah dipilih di kelompok section lain slip ini. */
  taken?: string[]
  masterClauses?: ClausePickerItem[]
}) {
  /** Dua picker bisa membuka klausula yang sama, jadi id input dibuat unik per picker. */
  const pickerId = React.useId()
  const [query, setQuery] = React.useState("")
  const [editing, setEditing] = React.useState<string | null>(null)
  /** Editor hanya membaca isi awalnya, jadi reset ke master perlu remount. */
  const [resetTick, setResetTick] = React.useState(0)
  const [fetchedClauses, setFetchedClauses] = React.useState<ClausePickerItem[]>([])
  /** Kelompok tetap tujuan klik di daftar master. */
  const [target, setTarget] = React.useState("")

  React.useEffect(() => {
    if (propMasterClauses && propMasterClauses.length > 0) return
    let active = true
    loadPickerClauses().then((res) => {
      if (active && res.ok && res.data) {
        setFetchedClauses(res.data)
      }
    })
    return () => {
      active = false
    }
  }, [propMasterClauses])

  const pool: ClausePickerItem[] = React.useMemo(() => {
    const list = propMasterClauses ?? (fetchedClauses.length > 0 ? fetchedClauses : null)
    if (list && list.length > 0) return list
    return CLAUSES.map((c) => ({
      id: c.id,
      title: c.title,
      wording: c.wording,
      sourceGroup: c.typeOfCover || "",
      cobName: c.cob === "All" ? null : c.cob,
      coverTypeName: c.typeOfCover || null,
    }))
  }, [propMasterClauses, fetchedClauses])

  const plainWording = React.useMemo(
    () => new Map(pool.map((c) => [c.id, wordingText(c.wording)])),
    [pool]
  )

  const options = useFormOptions()
  const knownCovers = React.useMemo(
    () => coversFor(options, cob).map((c) => c.name),
    [options, cob]
  )

  const fitting = React.useMemo(() => {
    const slipCovers = [typeOfCover, typeOfCover2 ?? ""]
    return pool.filter((c) => clauseFitsSlip(c, cob, slipCovers, knownCovers))
  }, [pool, cob, typeOfCover, typeOfCover2, knownCovers])

  const available = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return fitting
    return fitting.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (plainWording.get(c.id) ?? "").toLowerCase().includes(q)
    )
  }, [fitting, plainWording, query])

  const selectedMasters = React.useMemo(() => new Set(selected.map(clauseMasterId)), [selected])

  // Paket klausul bawaan type of cover (Master Clauses) yang belum terpasang
  // di kelompok mana pun slip ini.
  const packageItems = typeOfCover
    ? packageToInstall(fitting, [...selected, ...(taken ?? [])].map(clauseMasterId))
    : []

  const selectedClauses = React.useMemo(() => {
    const inactive = Object.entries(copies ?? {})
      .filter(([id]) => !pool.some((c) => c.id === clauseMasterId(id)))
      .map(([id, c]) => ({ id, title: c.title, wording: c.wording }))
    return resolveSlipClauses(
      {
        clauseIds: selected,
        clauseOverrides: overrides,
      },
      [...pool, ...inactive]
    ).map((c) => ({ ...c, inactive: inactive.some((i) => i.id === c.id) }))
  }, [selected, overrides, copies, pool])

  const grouping = Boolean(onGroupsChange)
  const fixed = grouping ? fixedGroups : undefined
  /** Urutan klausula: kelompok tetap selalu urut seperti cetak. */
  const ordered = (ids: string[], next: ClauseGroups | undefined) =>
    fixed ? fixed.order(ids, next ?? {}) : ids
  const emit = (ids: string[]) => onChange(ordered(ids, groups))
  /** Kelompok tetap tujuan klik di daftar master; bawaannya pilihan pertama. */
  const targetGroup = fixed
    ? (fixed.options.find((o) => o.value === target) ?? fixed.options[0])?.value ?? ""
    : ""
  const fixedShort = (title: string) => {
    const option = fixed?.options.find((o) => o.value === title)
    return option?.short ?? option?.label ?? (title || "Tanpa section")
  }

  /** Lepas klausula terpilih (per kunci) beserta override dan kelompoknya. */
  function remove(keys: string[]) {
    if (!keys.length) return
    onChange(selected.filter((s) => !keys.includes(s)))
    // Klausula yang dilepas tidak menyimpan override dan kelompok lagi.
    if (keys.some((k) => overrides[k])) {
      const next = { ...overrides }
      for (const k of keys) delete next[k]
      onOverridesChange(next)
    }
    if (onGroupsChange && keys.some((k) => groups?.[k] !== undefined)) {
      const next = { ...groups }
      for (const k of keys) delete next[k]
      onGroupsChange(next)
    }
    if (editing && keys.includes(editing)) setEditing(null)
  }

  function toggle(id: string) {
    // Kelompok tetap: klik di daftar master memasang atau melepas klausula di kelompok tujuan saja,
    // jadi klausula yang sama bisa dipasang di beberapa section (Harry, 1 Desember 2026).
    if (fixed && onGroupsChange) {
      const key = clauseKeyInGroup(selected, groups, id, targetGroup)
      if (key !== undefined) return remove([key])
      const next = addClauseToGroup(selected, groups, overrides, id, targetGroup)
      onGroupsChange(next.groups)
      if (next.overrides !== overrides) onOverridesChange(next.overrides)
      onChange(ordered(next.ids, next.groups))
      return
    }
    const keys = selected.filter((k) => clauseMasterId(k) === id)
    if (keys.length) return remove(keys)
    // Klausula baru masuk kelompok klausula terakhir, jadi daftar bisa diisi
    // kelompok demi kelompok.
    const last = selected[selected.length - 1]
    const title = grouping && last ? clauseGroupOf(groups, last) : ""
    if (title && onGroupsChange) {
      const next = { ...(groups ?? {}), [id]: title }
      onGroupsChange(next)
      onChange(groupedClauseOrder([...selected, id], next))
      return
    }
    onChange([...selected, id])
  }

  const blocks = grouping
    ? clauseGroupBlocks(ordered(selected, groups), groups)
    : [{ title: "", ids: selected }]
  const groupTitles = blocks.map((b) => b.title).filter(Boolean)
  const groupItems = fixed
    ? [
        ...fixed.options.map((o) => ({ label: o.label, value: o.value || NO_GROUP })),
        // Kelompok di luar pilihan (tanpa section atau judul lama) tetap bisa dipilih kembali.
        ...blocks
          .filter((b) => !fixed.options.some((o) => o.value === b.title))
          .map((b) => ({ label: b.title || "Tanpa section", value: b.title || NO_GROUP })),
      ]
    : [
        { label: "Tanpa judul", value: NO_GROUP },
        ...groupTitles.map((t) => ({ label: t, value: t })),
        { label: "Kelompok baru", value: NEW_GROUP },
      ]
  const fixedTitle = (title: string) =>
    fixed?.options.find((o) => o.value === title)?.title ?? (title || "Tanpa section")
  const suggestionsId = `${pickerId}-group-titles`

  /** Klausula master yang sama sudah terpasang di kelompok tetap ini dengan kunci lain. */
  const placedElsewhere = (id: string, value: string) => {
    if (!fixed) return false
    const key = clauseKeyInGroup(selected, groups, clauseMasterId(id), value === NO_GROUP ? "" : value)
    return key !== undefined && key !== id
  }

  function setGroup(id: string, value: string) {
    if (!onGroupsChange || placedElsewhere(id, value)) return
    let title = value === NO_GROUP ? "" : value
    if (value === NEW_GROUP) {
      title = "Kelompok baru"
      for (let n = 2; groupTitles.includes(title); n++) title = `Kelompok baru ${n}`
    }
    const next = moveClauseToGroup(selected, groups, id, title)
    onGroupsChange(next.groups)
    onChange(ordered(next.ids, next.groups))
  }

  function renameGroup(from: string, to: string) {
    if (!onGroupsChange || from === to.trim()) return
    const next = renameClauseGroup(selected, groups, from, to.trim())
    onGroupsChange(next)
    // Judul yang sama dengan kelompok lain menggabungkan keduanya.
    onChange(groupedClauseOrder(selected, next))
  }

  function patchOverride(id: string, patch: Partial<ClauseOverride>) {
    const masterId = clauseMasterId(id)
    const master = pool.find((c) => c.id === masterId) ?? CLAUSES.find((c) => c.id === masterId)
    if (!master) return
    const base = overrides[id] ?? {
      title: master.title,
      wording: wordingHtml(master.wording),
    }
    onOverridesChange({ ...overrides, [id]: { ...base, ...patch } })
  }

  function resetOverride(id: string) {
    const next = { ...overrides }
    delete next[id]
    onOverridesChange(next)
    setResetTick((t) => t + 1)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="h-9 flex-1 sm:max-w-sm">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            placeholder="Cari klausula dari master…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </InputGroup>
        <Badge variant="secondary" className="h-8 px-3">
          <BookOpenText />
          {available.length} klausula relevan
        </Badge>
        {packageItems.length ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (fixed && onGroupsChange) {
                // Kelompok tetap: judul kelompok paket tidak dipakai, klausula masuk kelompok tujuan.
                const added = packageItems.map((c) => c.id).filter((id) => !selectedMasters.has(id))
                const next = { ...(groups ?? {}) }
                if (targetGroup) for (const id of added) next[id] = targetGroup
                onGroupsChange(next)
                onChange(ordered([...selected, ...added], next))
                return
              }
              const next = installPackage(selected, groups, packageItems, grouping)
              if (grouping && next.groups && onGroupsChange) onGroupsChange(next.groups)
              onChange(next.ids)
            }}
          >
            <PackagePlus data-icon="inline-start" />
            Pasang paket klausula ({packageItems.length})
          </Button>
        ) : null}
      </div>

      {fixed ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Pasang ke</span>
            <Select
              items={fixed.options.map((o) => ({ label: o.label, value: o.value }))}
              value={targetGroup}
              onValueChange={(v) => setTarget(String(v))}
            >
              <SelectTrigger size="sm" className="h-9 w-56" aria-label="Section tujuan klausula">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {fixed.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Klik klausula untuk memasang atau melepasnya di section ini. Klausula yang sama
            boleh dipasang di beberapa section; labelnya menandai section lain yang sudah memakainya.
          </p>
        </div>
      ) : null}

      {!typeOfCover ? (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning">
          Isi <strong>Type of Cover</strong> di Informasi Dasar agar klausula
          terfilter sesuai jenis asuransi.
        </p>
      ) : null}

      <ScrollArea className="h-[280px] rounded-lg border">
        <div className="divide-y">
          {available.map((c) => {
            const active = fixed
              ? clauseKeyInGroup(selected, groups, c.id, targetGroup) !== undefined
              : selectedMasters.has(c.id)
            const elsewhere = fixed
              ? clauseGroupsOfMaster(selected, groups, c.id).filter((g) => g !== targetGroup)
              : []
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => toggle(c.id)}
                className={cn(
                  "flex w-full gap-3 p-3 text-left transition-colors hover:bg-muted/60",
                  active && "bg-muted/50"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border-2 transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-muted-foreground/35"
                  )}
                >
                  {active ? <Check className="size-3" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] leading-tight font-semibold">
                      {c.title}
                    </span>
                    <Badge variant="outline" className="shrink-0">
                      {c.sourceGroup || c.cobName || "Umum"}
                    </Badge>
                    {elsewhere.map((g) => (
                      <Badge key={g || "tanpa-section"} variant="secondary" className="shrink-0">
                        {fixedShort(g)}
                      </Badge>
                    ))}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">
                    {plainWording.get(c.id)}
                  </span>
                </span>
              </button>
            )
          })}
          {available.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Tidak ada klausula yang cocok.
            </p>
          ) : null}
        </div>
      </ScrollArea>

      {selectedClauses.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-primary">
              Klausula terpilih ({selectedClauses.length})
            </p>
            <p className="text-[11px] text-muted-foreground">
              Wording bisa diedit untuk slip ini saja. Master Clauses tidak
              berubah.
            </p>
          </div>
          {fixed ? (
            <p className="text-[11px] text-muted-foreground">{fixed.hint}</p>
          ) : grouping ? (
            <p className="text-[11px] text-muted-foreground">
              Beri judul kelompok, misalnya Extensions atau General Conditions,
              lalu pindahkan klausula lewat pilihan kelompoknya. Nomor klausula
              mulai dari 1 di tiap kelompok.
            </p>
          ) : null}
          {grouping && !fixed ? (
            <datalist id={suggestionsId}>
              {[...new Set([...CLAUSE_GROUP_SUGGESTIONS, ...groupTitles])].map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          ) : null}

          <div className="flex flex-col gap-3">
            {blocks.map((block, bi) => (
              <div key={block.title || "tanpa-judul"} className="flex flex-col gap-1.5">
                {fixed ? (
                  <p className="pt-1 text-xs font-semibold">{fixedTitle(block.title)}</p>
                ) : grouping ? (
                  <div className="flex items-center gap-1">
                    <GroupTitleInput
                      title={block.title}
                      listId={suggestionsId}
                      onCommit={(to) => renameGroup(block.title, to)}
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Naikkan kelompok ${block.title || "tanpa judul"}`}
                      disabled={bi === 0}
                      onClick={() =>
                        onChange(moveClauseGroup(selected, groups, block.title, -1))
                      }
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Turunkan kelompok ${block.title || "tanpa judul"}`}
                      disabled={bi === blocks.length - 1}
                      onClick={() =>
                        onChange(moveClauseGroup(selected, groups, block.title, 1))
                      }
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                ) : null}

                {block.ids.map((id, i) => {
                  const c = selectedClauses.find((x) => x.id === id)
                  if (!c) return null
                  const open = editing === c.id
                  return (
                    <div key={c.id} className="rounded-lg bg-muted/60">
                      <div className="flex items-center gap-1.5 px-3 py-2 text-[13px]">
                        <span className="w-6 shrink-0 text-muted-foreground tabular">
                          {i + 1}.
                        </span>
                        <span className="min-w-0 flex-1 truncate">{c.title}</span>

                        {c.inactive ? (
                          <Badge variant="outline" className="shrink-0">
                            Nonaktif di master
                          </Badge>
                        ) : null}
                        {c.overridden ? (
                          <Badge variant="outline" className="shrink-0">
                            Diedit
                          </Badge>
                        ) : null}

                        {grouping ? (
                          <Select
                            items={groupItems}
                            value={block.title || NO_GROUP}
                            onValueChange={(v) => setGroup(c.id, String(v))}
                          >
                            <SelectTrigger
                              size="sm"
                              className={cn("h-8 shrink-0", fixed ? "w-56" : "w-48")}
                              aria-label={`Kelompok ${c.title}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {groupItems.map((g) => (
                                  <SelectItem
                                    key={g.value}
                                    value={g.value}
                                    disabled={placedElsewhere(c.id, g.value)}
                                  >
                                    {g.label}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        ) : null}

                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Naikkan ${c.title}`}
                          disabled={i === 0}
                          className="text-muted-foreground"
                          onClick={() => emit(moveClause(selected, groups, c.id, -1))}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Turunkan ${c.title}`}
                          disabled={i === block.ids.length - 1}
                          className="text-muted-foreground"
                          onClick={() => emit(moveClause(selected, groups, c.id, 1))}
                        >
                          <ArrowDown />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={open}
                          className="text-muted-foreground"
                          onClick={() => setEditing(open ? null : c.id)}
                        >
                          {/* Hasil edit sudah masuk ke slip saat diketik; Save hanya menutup
                              editor. Ke database tetap lewat Simpan Draft. */}
                          {open ? (
                            <>
                              <Check data-icon="inline-start" />
                              Save
                            </>
                          ) : (
                            <>
                              <Pencil data-icon="inline-start" />
                              Edit wording
                            </>
                          )}
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Lepas klausula"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => remove([c.id])}
                        >
                          <X />
                        </Button>
                      </div>

                      {open ? (
                        <div className="flex flex-col gap-3 border-t px-3 py-3">
                          <div className="flex flex-col gap-1.5">
                            <label
                              htmlFor={`${pickerId}-title-${c.id}`}
                              className="text-xs text-muted-foreground"
                            >
                              Judul klausula di slip ini
                            </label>
                            <Input
                              id={`${pickerId}-title-${c.id}`}
                              value={c.title}
                              onChange={(e) =>
                                patchOverride(c.id, { title: e.target.value })
                              }
                            />
                          </div>

                          <RichTextEditor
                            key={`${c.id}-${resetTick}`}
                            value={c.wording}
                            minHeight="10rem"
                            onChange={(html) =>
                              patchOverride(c.id, { wording: html })
                            }
                          />

                          {c.overridden ? (
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] text-muted-foreground">
                                Versi slip ini berbeda dari master.
                              </p>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => resetOverride(c.id)}
                              >
                                <RotateCcw data-icon="inline-start" />
                                Kembalikan ke master
                              </Button>
                            </div>
                          ) : null}
                    </div>
                  ) : null}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
