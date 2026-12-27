import { apiRequest } from "@/lib/api-client";

export type SectionConfig = Record<string, unknown>;

export type HomepageSection = {
  id: string;
  name: string;
  title: string | null;
  subtitle: string | null;
  type: string;
  config: SectionConfig;
  sortOrder: number;
  isActive: boolean;
  showOnDesktop: boolean;
  showOnMobile: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export type SectionInput = Partial<Omit<HomepageSection, "id" | "sortOrder">>;

export type HomepageSeo = {
  title: string;
  description: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
};

export type HomepageSettings = {
  announcement: {
    isActive: boolean;
    items: { text: string; url: string; icon: string }[];
  };
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  footerText: string;
  instagram: string;
  facebook: string;
  youtube: string;
  x: string;
};

export type HomepageState = {
  id: string;
  seo: HomepageSeo;
  settings: HomepageSettings;
  activeRevision: { id: string; version: number; publishedAt: string } | null;
  hasUnpublishedChanges: boolean;
};

export type HomepageRevision = {
  id: string;
  version: number;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  publishedAt: string | null;
  publishedByName: string | null;
  createdAt: string;
  sectionCount: number;
};

const BASE = "/admin/homepage";

export const homepageService = {
  get: () => apiRequest<HomepageState>(BASE),
  update: (body: { seo?: HomepageSeo; settings?: HomepageSettings }) =>
    apiRequest<HomepageState>(BASE, { method: "PATCH", body }),
  sections: () => apiRequest<HomepageSection[]>(`${BASE}/sections`),
  createSection: (body: SectionInput & { type: string }) =>
    apiRequest<HomepageSection>(`${BASE}/sections`, { method: "POST", body }),
  updateSection: (id: string, body: SectionInput) =>
    apiRequest<HomepageSection>(`${BASE}/sections/${id}`, {
      method: "PATCH",
      body,
    }),
  duplicateSection: (id: string) =>
    apiRequest<HomepageSection>(`${BASE}/sections/${id}/duplicate`, {
      method: "POST",
    }),
  deleteSection: (id: string) =>
    apiRequest(`${BASE}/sections/${id}`, { method: "DELETE" }),
  reorder: (ids: string[]) =>
    apiRequest<HomepageSection[]>(`${BASE}/sections/reorder`, {
      method: "PATCH",
      body: { ids },
    }),
  saveDraft: () =>
    apiRequest<HomepageRevision>(`${BASE}/draft`, { method: "POST" }),
  publish: () =>
    apiRequest<HomepageRevision>(`${BASE}/publish`, { method: "POST" }),
  previewToken: () =>
    apiRequest<{ token: string }>(`${BASE}/preview-token`, { method: "POST" }),
  revisions: () => apiRequest<HomepageRevision[]>(`${BASE}/revisions`),
  restore: (id: string, publish: boolean) =>
    apiRequest<HomepageState>(`${BASE}/revisions/${id}/restore`, {
      method: "POST",
      body: { publish },
    }),
};
