import "server-only"

import type { AuditAction, Prisma } from "@/lib/generated/prisma/client"
import { ENTITY_LABELS } from "@/components/audit/audit-fields"
import { prisma } from "@/lib/prisma"
import {
  diffChanges,
  recordAudit,
  type AuditEntry,
} from "@/server/services/audit"

export { diffChanges, recordAudit, type AuditEntry }

export interface AuditLogRecord {
  id: string
  userId: string
  userName: string
  userEmail: string
  userJobTitle: string | null
  entity: string
  entityId: string
  action: AuditAction
  changes: Record<string, { before: unknown; after: unknown }> | null
  createdAt: string
  /** Readable name of the audited record, e.g. client name or policy number. */
  entityLabel: string | null
  /** Display names for the IDs referenced in `changes`, keyed by ID. */
  refNames: Record<string, string>
}

type AuditChanges = Record<string, { before: unknown; after: unknown }>

type AuditRow = Prisma.AuditLogGetPayload<{
  include: {
    user: { select: { id: true; name: true; email: true; jobTitle: true } }
  }
}>

type RefModel =
  | "user"
  | "client"
  | "sppa"
  | "placingSlip"
  | "policy"
  | "claim"
  | "classOfBusiness"
  | "coverType"
  | "occupation"
  | "insurer"
  | "adjuster"
  | "wordingForm"
  | "cobOjkClass"
  | "bankAccount"
  | "lookupValue"
  | "vehicleBrand"
  | "vehicleType"
  | "source"

const ENTITY_MODEL: Record<string, RefModel> = {
  users: "user",
  clients: "client",
  sppa: "sppa",
  placing_slips: "placingSlip",
  policies: "policy",
  claims: "claim",
  classes_of_business: "classOfBusiness",
  cover_types: "coverType",
  insurers: "insurer",
  adjusters: "adjuster",
  wording_forms: "wordingForm",
  cob_ojk_classes: "cobOjkClass",
  bank_accounts: "bankAccount",
  lookup_values: "lookupValue",
  vehicle_brands: "vehicleBrand",
  vehicle_types: "vehicleType",
}

/** Foreign keys that do not point at lookup_values; every other `*Id` key does. */
const FIELD_MODEL: Record<string, RefModel> = {
  userId: "user",
  createdBy: "user",
  createdById: "user",
  releasedBy: "user",
  issuedBy: "user",
  uploadedBy: "user",
  clientId: "client",
  sppaId: "sppa",
  placingSlipId: "placingSlip",
  slipId: "placingSlip",
  policyId: "policy",
  parentPolicyId: "policy",
  efNotePolicyId: "policy",
  claimId: "claim",
  cobId: "classOfBusiness",
  coverTypeId: "coverType",
  coverType2Id: "coverType",
  occupationId: "occupation",
  insurerId: "insurer",
  adjusterId: "adjuster",
  wordingFormId: "wordingForm",
  cobOjkClassId: "cobOjkClass",
  bankAccountId: "bankAccount",
  vehicleBrandId: "vehicleBrand",
  brandId: "vehicleBrand",
  vehicleTypeId: "vehicleType",
  sourceId: "source",
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type NamePairs = Promise<[string, string][]>

const NAME_RESOLVERS: Record<RefModel, (ids: string[]) => NamePairs> = {
  user: (ids) =>
    prisma.user
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  client: (ids) =>
    prisma.client
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  sppa: (ids) =>
    prisma.sppa
      .findMany({
        where: { id: { in: ids } },
        select: { id: true, insuredName: true },
      })
      .then((rows) => rows.map((r) => [r.id, r.insuredName])),
  placingSlip: (ids) =>
    prisma.placingSlip
      .findMany({
        where: { id: { in: ids } },
        select: { id: true, slipNo: true, insuredName: true },
      })
      .then((rows) =>
        rows.map((r) => [r.id, r.slipNo ?? `${r.insuredName} (draft)`])
      ),
  policy: (ids) =>
    prisma.policy
      .findMany({
        where: { id: { in: ids } },
        select: { id: true, policyNo: true },
      })
      .then((rows) => rows.map((r) => [r.id, r.policyNo])),
  claim: (ids) =>
    prisma.claim
      .findMany({ where: { id: { in: ids } }, select: { id: true, claimNo: true } })
      .then((rows) => rows.map((r) => [r.id, r.claimNo])),
  classOfBusiness: (ids) =>
    prisma.classOfBusiness
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  coverType: (ids) =>
    prisma.coverType
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  occupation: (ids) =>
    prisma.occupation
      .findMany({
        where: { id: { in: ids } },
        select: { id: true, code: true, name: true },
      })
      .then((rows) => rows.map((r) => [r.id, `${r.code} - ${r.name}`])),
  insurer: (ids) =>
    prisma.insurer
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  adjuster: (ids) =>
    prisma.adjuster
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  wordingForm: (ids) =>
    prisma.wordingForm
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  cobOjkClass: (ids) =>
    prisma.cobOjkClass
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  bankAccount: (ids) =>
    prisma.bankAccount
      .findMany({
        where: { id: { in: ids } },
        select: { id: true, accountNo: true, bank: { select: { name: true } } },
      })
      .then((rows) => rows.map((r) => [r.id, `${r.bank.name} ${r.accountNo}`])),
  lookupValue: (ids) =>
    prisma.lookupValue
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  vehicleBrand: (ids) =>
    prisma.vehicleBrand
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
  vehicleType: (ids) =>
    prisma.vehicleType
      .findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, brand: { select: { name: true } } },
      })
      .then((rows) => rows.map((r) => [r.id, `${r.brand.name} ${r.name}`])),
  source: (ids) =>
    prisma.source
      .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => [r.id, r.name])),
}

function refModelFor(key: string): RefModel | null {
  return FIELD_MODEL[key] ?? (key.endsWith("Id") ? "lookupValue" : null)
}

/** Name fields read from the snapshot when the record itself has been deleted. */
const SNAPSHOT_NAME_FIELDS = [
  "policyNo",
  "claimNo",
  "slipNo",
  "name",
  "insuredName",
  "accountNo",
  "email",
]

function nameFromSnapshot(changes: AuditChanges | null): string | null {
  if (!changes) return null
  for (const field of SNAPSHOT_NAME_FIELDS) {
    const value = changes[field]?.after ?? changes[field]?.before
    if (typeof value === "string" && value.trim()) return value
  }
  return null
}

async function toAuditRecords(rows: AuditRow[]): Promise<AuditLogRecord[]> {
  const wanted = new Map<RefModel, Set<string>>()
  const want = (model: RefModel | null | undefined, id: unknown) => {
    if (!model || typeof id !== "string" || !UUID_PATTERN.test(id)) return
    if (!wanted.has(model)) wanted.set(model, new Set())
    wanted.get(model)!.add(id)
  }

  for (const r of rows) {
    want(ENTITY_MODEL[r.entity], r.entityId)
    const changes = r.changes as AuditChanges | null
    for (const [key, change] of Object.entries(changes ?? {})) {
      const model = refModelFor(key)
      want(model, change?.before)
      want(model, change?.after)
    }
  }

  const resolved = await Promise.all(
    [...wanted].map(([model, ids]) => NAME_RESOLVERS[model]([...ids]))
  )
  const names = new Map(resolved.flat())

  // Deleted records keep their name in the snapshot of their own Create/Delete log.
  const missing = [...wanted.values()]
    .flatMap((ids) => [...ids])
    .filter((id) => !names.has(id))
  if (missing.length > 0) {
    const snapshots = await prisma.auditLog.findMany({
      where: { entityId: { in: missing }, action: { in: ["Create", "Delete"] } },
      select: { entityId: true, changes: true },
      orderBy: { createdAt: "desc" },
    })
    for (const s of snapshots) {
      const name = nameFromSnapshot(s.changes as AuditChanges | null)
      if (name && !names.has(s.entityId)) names.set(s.entityId, name)
    }
  }

  return rows.map((r) => {
    const changes = (r.changes as AuditChanges | null) || null
    const refNames: Record<string, string> = {}
    for (const change of Object.values(changes ?? {})) {
      for (const value of [change?.before, change?.after]) {
        if (typeof value === "string" && names.has(value)) {
          refNames[value] = names.get(value)!
        }
      }
    }

    return {
      id: r.id,
      userId: r.userId,
      userName: r.user.name,
      userEmail: r.user.email,
      userJobTitle: r.user.jobTitle,
      entity: r.entity,
      entityId: r.entityId,
      action: r.action,
      changes,
      createdAt: r.createdAt.toISOString(),
      entityLabel: names.get(r.entityId) ?? nameFromSnapshot(changes),
      refNames,
    }
  })
}

export interface ListAuditLogsParams {
  search?: string
  entity?: string
  action?: AuditAction
  userId?: string
  /** "YYYY-MM-DD", read as a WIB calendar day. */
  startDate?: string
  endDate?: string
  page?: number
  pageSize?: number
}

export interface ListAuditLogsResult {
  items: AuditLogRecord[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

const auditInclude = {
  user: { select: { id: true, name: true, email: true, jobTitle: true } },
} satisfies Prisma.AuditLogInclude

/** Export is a full download of the filtered result, capped to keep the response small. */
const EXPORT_LIMIT = 5000

function buildAuditWhere(params: ListAuditLogsParams): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {}

  if (params.entity?.trim()) {
    where.entity = { equals: params.entity.trim(), mode: "insensitive" }
  }
  if (params.action) where.action = params.action
  if (params.userId?.trim()) where.userId = params.userId.trim()

  // Day boundaries follow WIB, not the server zone (UTC on Vercel).
  if (params.startDate || params.endDate) {
    where.createdAt = {}
    if (params.startDate) where.createdAt.gte = new Date(`${params.startDate}T00:00:00+07:00`)
    if (params.endDate) where.createdAt.lte = new Date(`${params.endDate}T23:59:59.999+07:00`)
  }

  const q = params.search?.trim()
  if (q) {
    const lower = q.toLowerCase()
    // Users search by the module name they see, so match labels back to entity codes.
    const entities = Object.entries(ENTITY_LABELS)
      .filter(([code, label]) => label.toLowerCase().includes(lower) || code.includes(lower))
      .map(([code]) => code)

    where.OR = [
      { user: { name: { contains: q, mode: "insensitive" } } },
      { user: { email: { contains: q, mode: "insensitive" } } },
      { user: { jobTitle: { contains: q, mode: "insensitive" } } },
      ...(entities.length ? [{ entity: { in: entities } }] : []),
      ...(UUID_PATTERN.test(q) ? [{ entityId: q }, { id: q }] : []),
    ]
  }

  return where
}

export async function listAuditLogs(
  params: ListAuditLogsParams = {}
): Promise<ListAuditLogsResult> {
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 50))
  const where = buildAuditWhere(params)
  const total = await prisma.auditLog.count({ where })
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  // A stale URL can point past the last page after filters narrow the result.
  const page = Math.min(totalPages, Math.max(1, params.page ?? 1))

  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: auditInclude,
  })

  return { items: await toAuditRecords(rows), total, page, pageSize, totalPages }
}

export async function listAuditLogsForExport(
  params: Omit<ListAuditLogsParams, "page" | "pageSize">
): Promise<AuditLogRecord[]> {
  const rows = await prisma.auditLog.findMany({
    where: buildAuditWhere(params),
    orderBy: { createdAt: "desc" },
    take: EXPORT_LIMIT,
    include: auditInclude,
  })
  return toAuditRecords(rows)
}

/** Every account, so an admin can check users who have no activity yet. */
export async function listAuditUsers(): Promise<{ id: string; name: string }[]> {
  return prisma.user.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  })
}

export async function getAuditLogById(
  id: string
): Promise<AuditLogRecord | null> {
  const r = await prisma.auditLog.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          jobTitle: true,
        },
      },
    },
  })

  if (!r) return null

  const [record] = await toAuditRecords([r])
  return record
}

/** Distinct entities for the audit log filter dropdown. */
export async function listAuditEntities(): Promise<string[]> {
  const groups = await prisma.auditLog.groupBy({
    by: ["entity"],
    orderBy: { entity: "asc" },
  })
  return groups.map((g) => g.entity)
}
