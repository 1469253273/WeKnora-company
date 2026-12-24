<template>
  <section class="department-management" :aria-label="t('system.departmentManagement.title')">
    <div class="department-toolbar">
      <div class="department-toolbar__left">
        <t-input v-model="keyword" clearable class="department-search"
          :placeholder="t('system.departmentManagement.searchPlaceholder')"
          :aria-label="t('system.departmentManagement.searchPlaceholder')">
          <template #prefix-icon><t-icon name="search" size="16px" /></template>
        </t-input>
        <t-button variant="text" shape="square" :loading="loading" :title="t('system.departmentManagement.refresh')"
          :aria-label="t('system.departmentManagement.refresh')" @click="load">
          <template #icon><t-icon name="refresh" size="16px" /></template>
        </t-button>
      </div>
      <div class="department-toolbar__right">
        <t-button variant="outline" :disabled="loading" @click="openImport">
          <template #icon><t-icon name="upload" size="16px" /></template>
          {{ t('system.departmentManagement.roster.action') }}
        </t-button>
        <t-button theme="primary" :disabled="loading" @click="openCreate('')">
          <template #icon><t-icon name="add" size="16px" /></template>
          {{ t('system.departmentManagement.add') }}
        </t-button>
      </div>
    </div>

    <t-alert v-if="loadError" theme="error" :message="loadError" />

    <div v-if="loading && departments.length === 0" class="department-state">
      <t-loading :text="t('system.departmentManagement.loading')" />
    </div>
    <div v-else-if="departments.length === 0" class="department-state">
      <t-icon name="tree-square" size="32px" />
      <p>{{ t('system.departmentManagement.empty') }}</p>
      <t-button theme="primary" @click="openCreate('')">{{ t('system.departmentManagement.add') }}</t-button>
    </div>
    <t-table v-else row-key="id" :data="visibleDepartments" :columns="columns" :loading="loading"
      size="medium" hover class="department-table">
      <template #name="{ row }">
        <div class="department-name" :style="{ paddingLeft: `${Math.max(0, (row.level || 1) - 1) * 20}px` }">
          <span class="department-name__dot" aria-hidden="true" />
          <div class="department-name__text">
            <span class="department-name__title">{{ row.name }}</span>
            <span v-if="row.path && row.path !== row.name" class="department-name__path">{{ row.path }}</span>
          </div>
        </div>
      </template>
      <template #members="{ row }">
        <span>{{ row.member_count ?? 0 }}</span>
      </template>
      <template #space="{ row }">
        <span class="department-space">{{ organizationName(row.organization_id) }}</span>
      </template>
      <template #actions="{ row }">
        <div class="department-actions">
          <t-button variant="text" size="small" @click="openCreate(row.id)">
            {{ t('system.departmentManagement.addChild') }}
          </t-button>
          <t-button variant="text" size="small" @click="openEdit(row)">
            {{ t('system.departmentManagement.edit') }}
          </t-button>
          <t-popconfirm :content="t('system.departmentManagement.deleteConfirm', { name: row.name })"
            theme="danger" :confirm-btn="t('system.departmentManagement.delete')"
            :cancel-btn="t('system.departmentManagement.cancel')" @confirm="removeDepartment(row)">
            <t-button variant="text" size="small" theme="danger">
              {{ t('system.departmentManagement.delete') }}
            </t-button>
          </t-popconfirm>
        </div>
      </template>
    </t-table>

    <t-dialog v-model:visible="formVisible" :header="formTitle" :footer="false"
      :close-on-overlay-click="!formSaving" :close-on-esc-keydown="!formSaving" width="520px">
      <div class="department-dialog">
        <p class="department-dialog__hint">{{ t('system.departmentManagement.formHint') }}</p>
        <label class="department-field">
          <span class="department-field__label">{{ t('system.departmentManagement.form.name') }}</span>
          <t-input v-model="form.name" :placeholder="t('system.departmentManagement.form.namePlaceholder')"
            :disabled="formSaving" clearable @enter="submitForm" />
        </label>
        <label class="department-field">
          <span class="department-field__label">{{ t('system.departmentManagement.form.parent') }}</span>
          <t-select v-model="form.parentId" :options="parentOptions"
            :placeholder="t('system.departmentManagement.form.parentPlaceholder')"
            :disabled="formSaving" filterable clearable />
        </label>
        <label class="department-field">
          <span class="department-field__label">{{ t('system.departmentManagement.form.space') }}</span>
          <t-select v-model="form.organizationId" :options="organizationOptions"
            :placeholder="t('system.departmentManagement.form.spacePlaceholder')"
            :disabled="formSaving" filterable clearable />
          <span class="department-field__hint">{{ t('system.departmentManagement.form.spaceHint') }}</span>
        </label>
        <div class="department-dialog__footer">
          <t-button variant="outline" :disabled="formSaving" @click="formVisible = false">
            {{ t('system.departmentManagement.cancel') }}
          </t-button>
          <t-button theme="primary" :loading="formSaving" @click="submitForm">
            {{ formSaving ? t('system.departmentManagement.saving') : t('system.departmentManagement.save') }}
          </t-button>
        </div>
      </div>
    </t-dialog>

    <t-dialog v-model:visible="importVisible" :header="t('system.departmentManagement.roster.title')" :footer="false"
      :close-on-overlay-click="!importing" :close-on-esc-keydown="!importing" width="760px">
      <div class="roster-dialog">
        <p class="roster-hint">{{ t('system.departmentManagement.roster.description') }}</p>
        <p class="roster-hint roster-hint--small">{{ t('system.departmentManagement.roster.columnsHint') }}</p>
        <div class="roster-file-row">
          <t-button variant="outline" :disabled="importing" @click="downloadRosterTemplate">
            {{ t('system.departmentManagement.roster.template') }}
          </t-button>
          <input ref="fileInputRef" type="file" accept=".csv,text/csv,text/plain" class="roster-file-input" @change="onFileChange" />
          <t-button variant="outline" :disabled="importing" @click="fileInputRef?.click()">
            {{ t('system.departmentManagement.roster.chooseFile') }}
          </t-button>
          <span v-if="importFileName" class="roster-file-name">
            {{ t('system.departmentManagement.roster.fileName', { name: importFileName }) }}
          </span>
        </div>
        <label class="department-field">
          <span class="department-field__label">{{ t('system.departmentManagement.roster.pasteLabel') }}</span>
          <t-textarea v-model="importCsv" :autosize="{ minRows: 7, maxRows: 14 }"
            :placeholder="t('system.departmentManagement.roster.pastePlaceholder')" :disabled="importing" />
        </label>
        <t-alert v-if="importError" theme="error" :message="importError" />
        <div class="roster-dialog__footer">
          <t-button variant="outline" :disabled="importing" @click="importVisible = false">
            {{ t('system.departmentManagement.roster.close') }}
          </t-button>
          <t-button theme="primary" :loading="importing" :disabled="importing" @click="submitImport">
            {{ importing ? t('system.departmentManagement.roster.importing') : t('system.departmentManagement.roster.import') }}
          </t-button>
        </div>
        <div v-if="importResult" class="roster-result">
          <h4>{{ t('system.departmentManagement.roster.resultTitle') }}</h4>
          <p class="roster-result__summary">
            {{ t('system.departmentManagement.roster.summary', {
              total: importResult.total, assigned: importResult.assigned, updated: importResult.updated,
              unchanged: importResult.unchanged, failed: importResult.failed,
            }) }}
          </p>
          <div v-if="importResult.errors.length" class="roster-result__errors">
            <span class="roster-result__errors-title">{{ t('system.departmentManagement.roster.failures') }}</span>
            <ul>
              <li v-for="item in importResult.errors" :key="`${item.row}-${item.identifier}-${item.message}`">
                {{ t('system.departmentManagement.roster.rowLabel', { row: item.row }) }}:
                <template v-if="item.identifier">{{ item.identifier }} — </template>{{ item.message }}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </t-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { MessagePlugin } from 'tdesign-vue-next'
import {
  createDepartment,
  deleteDepartment,
  importDepartmentRoster,
  listDepartments,
  listDepartmentOrganizations,
  updateDepartment,
  type Department,
  type DepartmentOrganizationOption,
  type DepartmentRosterImportResult,
} from '@/api/system/departments'

const props = defineProps<{ active: boolean }>()
const emit = defineEmits<{ announced: [string] }>()
const { t } = useI18n()

const departments = ref<Department[]>([])
const organizations = ref<DepartmentOrganizationOption[]>([])
const loading = ref(false)
const loadError = ref('')
const keyword = ref('')

const formVisible = ref(false)
const formSaving = ref(false)
const form = reactive({ id: '', name: '', parentId: '', organizationId: '' })
const formTitle = computed(() => form.id
  ? t('system.departmentManagement.form.editTitle')
  : t('system.departmentManagement.form.addTitle'))

const importVisible = ref(false)
const importCsv = ref('')
const importFileName = ref('')
const importing = ref(false)
const importError = ref('')
const importResult = ref<DepartmentRosterImportResult | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

const columns = computed(() => [
  { colKey: 'name', title: t('system.departmentManagement.columns.name'), minWidth: 280 },
  { colKey: 'members', title: t('system.departmentManagement.columns.members'), width: 100 },
  { colKey: 'space', title: t('system.departmentManagement.columns.space'), minWidth: 220 },
  { colKey: 'actions', title: t('system.departmentManagement.columns.actions'), width: 280 },
])

const orderedDepartments = computed(() => {
  const children = new Map<string, Department[]>()
  for (const department of departments.value) {
    const parent = department.parent_id || ''
    const list = children.get(parent) || []
    list.push(department)
    children.set(parent, list)
  }
  for (const list of children.values()) {
    list.sort((a, b) => (a.sort_order - b.sort_order)
      || (a.path || a.name).localeCompare(b.path || b.name, 'zh-CN'))
  }
  const result: Department[] = []
  const visited = new Set<string>()
  const walk = (parent: string) => {
    for (const department of children.get(parent) || []) {
      if (visited.has(department.id)) continue
      visited.add(department.id)
      result.push(department)
      walk(department.id)
    }
  }
  walk('')
  for (const department of departments.value) {
    if (!visited.has(department.id)) result.push(department)
  }
  return result
})

const visibleDepartments = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) return orderedDepartments.value
  return orderedDepartments.value.filter((department) =>
    department.name.toLowerCase().includes(query)
    || (department.path || '').toLowerCase().includes(query))
})

function descendantsOf(id: string): Set<string> {
  const result = new Set<string>([id])
  let changed = true
  while (changed) {
    changed = false
    for (const department of departments.value) {
      if (department.parent_id && result.has(department.parent_id) && !result.has(department.id)) {
        result.add(department.id)
        changed = true
      }
    }
  }
  return result
}

const parentOptions = computed(() => {
  const blocked = form.id ? descendantsOf(form.id) : new Set<string>()
  const options: { value: string; label: string; disabled?: boolean }[] = [
    { value: '', label: t('system.departmentManagement.form.root') },
  ]
  for (const department of orderedDepartments.value) {
    options.push({
      value: department.id,
      label: department.path || department.name,
      disabled: blocked.has(department.id),
    })
  }
  return options
})

const organizationOptions = computed(() => {
  const bound = new Map<string, string>()
  for (const department of departments.value) {
    if (department.organization_id && department.id !== form.id) {
      bound.set(department.organization_id, department.name)
    }
  }
  const options: { value: string; label: string; disabled?: boolean }[] = []
  if (!form.id) {
    options.push({ value: '', label: t('system.departmentManagement.form.createNewSpace') })
  }
  for (const organization of organizations.value) {
    options.push({
      value: organization.id,
      label: organization.name,
      disabled: bound.has(organization.id),
    })
  }
  return options
})

function organizationName(organizationId: string): string {
  if (!organizationId) return '—'
  const organization = organizations.value.find((item) => item.id === organizationId)
  return organization?.name || organizationId
}

function errorMessage(error: unknown, fallbackKey: string): string {
  const message = (error as { message?: string } | null)?.message
  return message || t(fallbackKey)
}

function announce(message: string, kind: 'success' | 'error' | 'warning' = 'success') {
  emit('announced', message)
  if (kind === 'error') MessagePlugin.error(message)
  else if (kind === 'warning') MessagePlugin.warning(message)
  else MessagePlugin.success(message)
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    departments.value = await listDepartments()
    organizations.value = await listDepartmentOrganizations()
  } catch (error) {
    loadError.value = errorMessage(error, 'system.departmentManagement.loadFailed')
  } finally {
    loading.value = false
  }
}

function openCreate(parentId: string) {
  form.id = ''
  form.name = ''
  form.parentId = parentId
  form.organizationId = ''
  formVisible.value = true
}

function openEdit(department: Department) {
  form.id = department.id
  form.name = department.name
  form.parentId = department.parent_id || ''
  form.organizationId = department.organization_id || ''
  formVisible.value = true
}

async function submitForm() {
  if (formSaving.value) return
  const name = form.name.trim()
  if (!name) {
    announce(t('system.departmentManagement.form.nameRequired'), 'warning')
    return
  }
  formSaving.value = true
  try {
    if (form.id) {
      await updateDepartment(form.id, {
        name,
        parent_id: form.parentId || '',
        ...(form.organizationId ? { organization_id: form.organizationId } : {}),
      })
      announce(t('system.departmentManagement.updateSuccess'))
    } else {
      await createDepartment({
        name,
        parent_id: form.parentId || '',
        ...(form.organizationId ? { organization_id: form.organizationId } : {}),
      })
      announce(t('system.departmentManagement.createSuccess'))
    }
    formVisible.value = false
    await load()
  } catch (error) {
    announce(errorMessage(error, 'system.departmentManagement.saveFailed'), 'error')
  } finally {
    formSaving.value = false
  }
}

async function removeDepartment(department: Department) {
  try {
    await deleteDepartment(department.id)
    announce(t('system.departmentManagement.deleteSuccess'))
    await load()
  } catch (error) {
    announce(errorMessage(error, 'system.departmentManagement.deleteFailed'), 'error')
  }
}

function openImport() {
  importCsv.value = ''
  importFileName.value = ''
  importError.value = ''
  importResult.value = null
  if (fileInputRef.value) fileInputRef.value.value = ''
  importVisible.value = true
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    importError.value = t('system.departmentManagement.roster.fileTooLarge')
    return
  }
  importFileName.value = file.name
  importError.value = ''
  importResult.value = null
  importCsv.value = await file.text()
}

function downloadRosterTemplate() {
  const csv = '邮箱,姓名,部门路径\nzhangsan@example.com,张三,研发中心 / 平台研发部 / 后端组\n'
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'weknora-department-roster.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function submitImport() {
  if (importing.value) return
  const csv = importCsv.value.trim()
  if (!csv) {
    importError.value = t('system.departmentManagement.roster.empty')
    return
  }
  importing.value = true
  importError.value = ''
  importResult.value = null
  try {
    importResult.value = await importDepartmentRoster(csv)
    const result = importResult.value
    if (result.failed > 0) {
      announce(t('system.departmentManagement.roster.partialDone', { failed: result.failed }), 'warning')
    } else {
      announce(t('system.departmentManagement.roster.importSuccess'))
    }
    await load()
  } catch (error) {
    importError.value = errorMessage(error, 'system.departmentManagement.roster.importFailed')
    announce(importError.value, 'error')
  } finally {
    importing.value = false
  }
}

onMounted(() => { void load() })
watch(() => props.active, (active) => { if (active) void load() })
</script>

<style scoped>
.department-management {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.department-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.department-toolbar__left,
.department-toolbar__right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.department-search {
  width: 300px;
  max-width: 100%;
}

.department-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 56px 20px;
  border: 1px dashed var(--td-border-level-2-color, #dcdfe6);
  border-radius: 8px;
  color: var(--td-text-color-secondary, #6b7280);
}

.department-name {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}

.department-name__dot {
  width: 6px;
  height: 6px;
  margin-top: 7px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--td-brand-color, #2f6bff);
}

.department-name__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}

.department-name__title {
  font-weight: 500;
  word-break: break-word;
}

.department-name__path {
  color: var(--td-text-color-secondary, #6b7280);
  font-size: 12px;
}

.department-space {
  word-break: break-word;
}

.department-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
}

.department-dialog,
.roster-dialog {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.department-dialog__hint,
.roster-hint {
  margin: 0;
  color: var(--td-text-color-secondary, #6b7280);
  font-size: 13px;
  line-height: 1.7;
}

.roster-hint--small {
  font-size: 12px;
}

.department-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.department-field__label {
  font-size: 13px;
  font-weight: 500;
}

.department-field__hint {
  color: var(--td-text-color-secondary, #6b7280);
  font-size: 12px;
  line-height: 1.6;
}

.department-dialog__footer,
.roster-dialog__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}

.roster-file-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.roster-file-input {
  display: none;
}

.roster-file-name {
  color: var(--td-text-color-secondary, #6b7280);
  font-size: 12px;
  word-break: break-all;
}

.roster-result {
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--td-bg-color-component, #f5f7fa);
}

.roster-result h4 {
  margin: 0 0 6px;
  font-size: 14px;
}

.roster-result__summary {
  margin: 0;
  line-height: 1.7;
}

.roster-result__errors {
  margin-top: 10px;
  color: var(--td-error-color, #d54941);
  font-size: 12px;
}

.roster-result__errors-title {
  font-weight: 600;
}

.roster-result__errors ul {
  margin: 4px 0 0;
  padding-left: 18px;
  max-height: 180px;
  overflow: auto;
}

.roster-result__errors li {
  line-height: 1.7;
  word-break: break-word;
}
</style>
