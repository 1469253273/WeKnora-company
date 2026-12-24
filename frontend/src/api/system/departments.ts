import { del, get, post, put } from '@/utils/request'

export interface Department {
  id: string
  name: string
  parent_id: string
  organization_id: string
  sort_order: number
  created_at: string
  updated_at: string
  path?: string
  level?: number
  member_count?: number
}

export interface DepartmentRosterError {
  row: number
  identifier?: string
  message: string
}

export interface DepartmentRosterImportResult {
  total: number
  assigned: number
  updated: number
  unchanged: number
  failed: number
  errors: DepartmentRosterError[]
}

export interface CreateDepartmentPayload {
  name: string
  parent_id?: string
  sort_order?: number
  organization_id?: string
}

export interface UpdateDepartmentPayload {
  name?: string
  parent_id?: string
  sort_order?: number
  organization_id?: string
}

export interface DepartmentOrganizationOption {
  id: string
  name: string
  description?: string
  searchable?: boolean
  require_approval?: boolean
}

interface DepartmentListEnvelope {
  success: boolean
  data: {
    departments: Department[]
    total: number
  }
}

interface DepartmentEnvelope {
  success: boolean
  data: Department
}

export async function listDepartments(): Promise<Department[]> {
  const response = (await get('/api/v1/system/admin/departments')) as DepartmentListEnvelope
  return response.data?.departments ?? []
}

export async function listDepartmentOrganizations(): Promise<DepartmentOrganizationOption[]> {
  const response = (await get('/api/v1/system/admin/departments/organizations')) as {
    success: boolean
    data: { organizations: DepartmentOrganizationOption[] }
  }
  return response.data?.organizations ?? []
}

export async function createDepartment(payload: CreateDepartmentPayload): Promise<Department> {
  const response = (await post('/api/v1/system/admin/departments', payload)) as DepartmentEnvelope
  return response.data
}

export async function updateDepartment(
  id: string,
  payload: UpdateDepartmentPayload,
): Promise<Department> {
  const response = (await put(`/api/v1/system/admin/departments/${id}`, payload)) as DepartmentEnvelope
  return response.data
}

export async function deleteDepartment(id: string): Promise<void> {
  await del(`/api/v1/system/admin/departments/${id}`)
}

export async function importDepartmentRoster(csv: string): Promise<DepartmentRosterImportResult> {
  const response = (await post('/api/v1/system/admin/departments/import-roster', { csv })) as {
    success: boolean
    data: DepartmentRosterImportResult
  }
  return response.data
}
