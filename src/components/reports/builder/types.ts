export type Field = {
  code: string;
  label: string;
  dataType: string;
  valueSource: string;
  options?: Array<{ code: string; label: string }>;
};

export type Relation = {
  code: string;
  label: string;
  targetObjectCode?: string;
  targetLabel: string;
  fields: Field[];
};

export type ReportObject = {
  code: string;
  label: string;
  pluralLabel: string;
  fields: Field[];
  relations: Relation[];
};

export type Catalog = {
  version: number;
  objects: ReportObject[];
  branches?: Array<{ id: number; name: string }>;
  doctors?: Array<{ id: number; name: string }>;
  limits: {
    synchronousSourceRows: number;
    resultRows: number;
    listSourceRows: number;
    listResultRows: number;
  };
  timeZone: string;
};

export type Ref = {
  field: string;
  relation?: string | null;
  alias?: string;
};

export type Measure = Ref & {
  aggregate: "count" | "count_distinct" | "sum" | "avg" | "min" | "max" | string;
  alias: string;
};

export type FilterCondition = Ref & {
  operator: "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte" | "in" | "is_empty" | "is_not_empty" | string;
  value?: unknown;
};

export type FilterGroup = {
  op: "and" | "or";
  children: Array<FilterCondition | FilterGroup>;
};

export type Dsl = {
  version: 1;
  mode?: "aggregate" | "list";
  rootObject: string;
  dimensions: Ref[];
  measures: Measure[];
  filter?: unknown;
  sorts: Array<{ key: string; direction: "asc" | "desc" }>;
  comparison?: unknown;
};

export type SavedReport = {
  id: string;
  name: string;
  description: string;
  visibility: "personal" | "shared";
  isOwner: boolean;
  dsl: Dsl;
  updatedAt: string;
};

export type ResultColumn = {
  key: string;
  label: string;
  dataType: string | null;
};

export type ReportResult = {
  rows: Array<Record<string, unknown>>;
  sourceRows: number;
  truncated: boolean;
  schemaVersion: number;
  generatedAt: string;
  columns?: ResultColumn[];
  comparison?: {
    rows: Array<Record<string, unknown>>;
    sourceRows: number;
  };
};

export type DrillDownRequest = {
  title: string;
  cellDimensions: Record<string, unknown>;
  filters: FilterCondition[];
  metricLabel: string;
  metricValue: unknown;
};

export type ReportJob = {
  id: string;
  kind: "query" | "export";
  format?: "csv" | "xlsx" | "pdf";
  status: string;
  progress: number;
  result?: ReportResult;
  errorCode?: string;
  fileName?: string;
  fileSize?: number;
  downloadReady?: boolean;
  expiresAt?: string | null;
  expired?: boolean;
  purgedAt?: string | null;
  linksRevokedAt?: string | null;
  createdAt?: string;
};
