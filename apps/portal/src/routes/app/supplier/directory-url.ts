/**
 * B12: the owner's supplier directory keeps its filters and its list window in
 * the URL, so a reload, the back button or a shared link shows the same list.
 * Same "?limit=" stepping as the reports register (50 more per "Show more").
 */
export const DIRECTORY_STEP = 50;
export const DIRECTORY_MAX = 2000;

export type DirectoryStatus = 'active' | 'inactive' | 'all';

export type DirectoryFilters = {
  search: string;
  projectId: string;
  supplierId: string;
  technicianId: string;
  status: DirectoryStatus;
  limit: number;
};

const keys = {
  search: 'directoryQ',
  projectId: 'directoryProjectId',
  supplierId: 'directorySupplierId',
  technicianId: 'directoryTechnicianId',
  status: 'directoryStatus',
  limit: 'directoryLimit',
} as const;

export function directoryLimitFromParam(value: string | null): number {
  const requested = Math.trunc(Number(value));
  return Number.isFinite(requested) && requested > DIRECTORY_STEP
    ? Math.min(DIRECTORY_MAX, Math.ceil(requested / DIRECTORY_STEP) * DIRECTORY_STEP)
    : DIRECTORY_STEP;
}

export function directoryFiltersFromUrl(params: URLSearchParams): DirectoryFilters {
  const read = (key: string) => (params.get(key) ?? '').trim().slice(0, 200);
  const status = read(keys.status);
  return {
    search: read(keys.search),
    projectId: read(keys.projectId),
    supplierId: read(keys.supplierId),
    technicianId: read(keys.technicianId),
    status: status === 'inactive' || status === 'all' ? status : 'active',
    limit: directoryLimitFromParam(params.get(keys.limit)),
  };
}

/** The URL with these filters; defaults (empty, "active", first step) are left out. */
export function directoryUrl(current: URL, filters: DirectoryFilters): URL {
  const url = new URL(current);
  const set = (key: string, value: string, fallback: string) => {
    if (value && value !== fallback) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  };
  set(keys.search, filters.search.trim(), '');
  set(keys.projectId, filters.projectId, '');
  set(keys.supplierId, filters.supplierId, '');
  set(keys.technicianId, filters.technicianId, '');
  set(keys.status, filters.status, 'active');
  set(keys.limit, String(directoryLimitFromParam(String(filters.limit))), String(DIRECTORY_STEP));
  return url;
}
