export interface Provenance {
  source: 'officially_documented' | 'derived_from_relationships' | 'curated_classification' | 'not_documented' | 'not_applicable';
  docUrl: string | null; lastVerified: string | null; apiVersion: string | null;
  availability: string; verification: string;
}
export interface Cloud { id: string; name: string; color: string; description: string | null }
export interface ApiVersion { version: string; label: string; status: string; notes: string | null }
export interface CatalogInfo {
  meta: { name: string; scopeStatement: string; seedRevision: string; builtAt: string };
  clouds: Cloud[]; apiVersions: ApiVersion[];
  counts: { objects: number; fields: number; relationships: number };
  documentationReferences: { title: string; url: string; kind: string | null }[];
}
export interface GraphNode { id: string; label: string; cloudId: string | null; fieldCount: number }
export interface GraphEdge { source: string; target: string; count: number; fields: string[] }
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }
export interface Field {
  apiName: string; label: string | null; dataType: string | null; description: string | null;
  properties: string[] | null; referenceTo: string[] | null; relationshipName: string | null;
  childRelationshipName: string | null; polymorphic: boolean; provenance: Provenance;
  introducedIn: string | null; possibleValues: string[] | null; versionStatus: 'available' | 'not_yet_introduced' | 'not_documented' | null;
}
export interface Rel {
  fromObject: string; fromField: string; toObject: string; toInCatalog: boolean;
  relationshipName: string | null; childRelationshipName: string | null; polymorphic: boolean; provenance: Provenance;
}
export interface ObjectDetail {
  apiName: string; label: string | null; pluralLabel: string | null; description: string | null;
  cloudId: string | null; cloudSource: string | null; cloudNote: string | null; notes: string | null; provenance: Provenance;
  fields: Field[]; parents: Rel[]; children: Rel[];
  apiProperties: { name: string; value: unknown; provenance: Provenance }[];
  documentationReferences: { title: string; url: string; kind: string | null }[];
}
export interface SearchResult {
  objects: { apiName: string; label: string; cloudId: string | null }[];
  fields: { object: string; apiName: string; label: string | null; dataType: string | null }[];
}
