import { axiosClient } from '@/lib/axios-client';
import type { HandbookNode, HandbookPageDetail, UpdatePagePayload } from '@/types/models';

interface SaveProgressPayload {
  pages: Array<{
    id: number;
    ready: boolean;
    selected: boolean;
  }>;
}

interface SaveProgressResponse {
  success: boolean;
  message?: string;
}

type MessageType = 'standard' | 'custom' | 'none';

interface PublishHandbookPayload {
  handbookId: number;
  messageType: MessageType;
  channels?: Array<'email' | 'sms'>;
  customSubject?: string;
  customMessage?: string;
}

interface PublishHandbookResponse {
  success: boolean;
  count: number;
  version?: number;
  /** Messages actually sent (emails / SMS), and SMS skipped because the company had no credits left. */
  emailsSent?: number;
  smsSent?: number;
  smsNoCredits?: number;
  smsErrors?: string[];
}

interface CreatePagePayload {
  title?: string;
  parentId?: number;
  newChapterName?: string;
  /** With newChapterName: create only the theme, without a first page (the response id is the theme). */
  themeOnly?: boolean;
  /** Book to create the theme/page in (an extra handbook). Omitted = the company's main handbook. */
  bid?: number;
}

/** The company's main handbook or one of its extra (self-written) handbooks. */
export type HandbookKind = 'main' | 'extra';

export interface HandbookTreeResult {
  bid: number | null;
  isPublished: boolean;
  chapters: HandbookNode[];
  kind: HandbookKind;
  /** The handbook's own title ('' when the backend has none: show the default handbook name). */
  title: string;
}

/** An extra handbook the company writes itself, limited to employment types / departments (none = everyone). */
export interface ExtraHandbook {
  bid: number;
  title: string;
  isPublished: boolean;
  employmentTypeIds: number[];
  departmentIds: number[];
  /** Themes and pages in the handbook; it can only be deleted when 0. */
  entryCount: number;
}

export interface HandbookBooks {
  main: { bid: number | null; title: string; isPublished: boolean };
  extras: ExtraHandbook[];
  /** allowed = the company's extra-handbook limit (0 = no extra handbooks), used = extras that exist. */
  quota: { allowed: number; used: number };
  canManage: boolean;
}

export interface ExtraHandbookInput {
  title?: string;
  employmentTypeIds?: number[];
  departmentIds?: number[];
  isPublished?: boolean;
}

/** The message of an API error (backend shapes: { message }, { error: string }, { error: { message } }). */
function apiErrorMessage(error: any, fallback: string): string {
  const data = error?.response?.data;
  const raw = data?.error;
  const message = data?.message || (typeof raw === 'string' ? raw : raw?.message);
  return typeof message === 'string' && message ? message : fallback;
}

interface CreatePageResponse {
  id: number;
}

type BulkActionType = 'mark_ready' | 'mark_not_ready' | 'opt_out' | 'include';

interface BulkActionPayload {
  pageIds: number[];
  action: BulkActionType;
}

interface BulkActionResponse {
  success: boolean;
  updatedCount: number;
}

type ReorderUpdate = {
  nid: number;
  pid: number;
  weight: number;
};

interface ReorderHandbookResponse {
  success: boolean;
  updatedCount: number;
}

/** Viewer page meta: receipt requirement and tracking status (from page details response). */
/** Who a page is meant for and when they signed it (GET /handbook/pages/:id/receipts, admins). */
export interface PageReceipts {
  signed: number;
  total: number;
  employees: Array<{ uid: number; name: string; signedAt: number | null }>;
}

export interface HandbookViewerPageMeta {
  field_receipt_value: number;
  trackingStatus: {
    viewedAt: string | number | null;
    signedAt: string | number | null;
  };
  /** Optional top-level mirrors of trackingStatus (backend may return either shape). */
  viewedAt?: string | number | null;
  signedAt?: string | number | null;
}

/** A theme (chapter) of the company's own handbook, as returned by GET/PATCH /handbook/chapters/:id. */
export interface HandbookChapterInfo {
  id: number;
  bid: number;
  /** null when the chapter has no row in that language (the handbook then shows the Danish title). */
  titles: { da: string | null; en: string | null };
  /** False for CompanyFlow's premade themes — only the company's own themes can be renamed. */
  renamable: boolean;
}

/** Fixed NID for CompanyFlow template content when in CompanyFlow mode */
export const COMPANY_FLOW_CONTENT_NID = 20134;

/** Single page in handbook print response (book order). */
export interface PageRevisionSummary {
  vid: number;
  title: string;
  /** Unix timestamp (seconds). */
  changed: number;
  authorName: string;
  logMessage: string;
  isCurrent: boolean;
  /** False for revisions made before text was kept per version. */
  hasBody: boolean;
}

export interface PageRevisionContent extends PageRevisionSummary {
  body: string;
}

export interface HandbookVersionInfo {
  version: number;
  publishedAt: string | null;
  publishedBy: string | null;
  title: string;
}

export interface HandbookPrintPageItem {
  title: string;
  body: string;
  /** If present, only pages with status 'ready' | 'READY' are shown in print view. */
  status?: string;
}

function requireValidNid(nid: number): void {
  if (
    typeof nid !== 'number' ||
    !Number.isFinite(nid) ||
    nid < 0 ||
    Math.floor(nid) !== nid
  ) {
    throw new Error('Invalid handbook page id');
  }
}

export const handbookApi = {
  /**
   * Get handbook page body content (HTML).
   * GET /api/handbook/content/:nid
   * Response is plain text/HTML, not JSON. Returns empty string when no content.
   * CompanyFlow: use COMPANY_FLOW_CONTENT_NID (20134). Custom: use current page's nid.
   */
  async getHandbookContent(nid: number, lang?: string): Promise<string> {
    requireValidNid(nid);
    try {
      const response = await axiosClient.get<string>(`/handbook/content/${nid}`, {
        params: lang ? { lang } : undefined,
        responseType: 'text',
        transformResponse: [(data) => data],
      });
      return typeof response.data === 'string' ? response.data : '';
    } catch (error: any) {
      if (error.response?.status === 404) return '';
      console.error('Error fetching handbook content:', error);
      throw error;
    }
  },

  /**
   * Save handbook page body content (Custom mode only).
   * POST or PATCH /api/handbook/content/:nid
   * Body: { body_value: "<html string>" }
   */
  async saveHandbookContent(nid: number, bodyValue: string, lang?: string): Promise<{ success: boolean }> {
    requireValidNid(nid);
    try {
      const response = await axiosClient.patch<{ success: boolean }>(
        `/handbook/content/${nid}`,
        { body_value: bodyValue },
        lang ? { params: { lang } } : undefined
      );
      return response.data;
    } catch (error: any) {
      console.error('Error saving handbook content:', error);
      throw error;
    }
  },

  /**
   * Get handbook pages for print/PDF (book order).
   * GET /api/handbook/print/:bid?lang=en&readyOnly=1
   * When readyOnly is true, backend should return only pages with status "ready".
   * Frontend also filters to only show items with status 'ready' when status is present.
   */
  async getHandbookPrint(
    bid: number,
    lang: string = 'da',
    readyOnly: boolean = true
  ): Promise<HandbookPrintPageItem[]> {
    const response = await axiosClient.get<HandbookPrintPageItem[]>(
      `/handbook/print/${bid}`,
      { params: { lang, ...(readyOnly && { readyOnly: 1 }) } }
    );
    const list = Array.isArray(response.data) ? response.data : [];
    return list.filter((item) => {
      if (typeof item.body !== 'string' || item.body.trim() === '') return false;
      if (item.status == null || item.status === '') return true;
      return String(item.status).toLowerCase() === 'ready';
    });
  },

  /**
   * Get viewer page details (receipt requirement + tracking status).
   * GET /api/handbook/viewer-page/:nid (or equivalent)
   * Used to show "Mark as Read" and last viewed/signed dates.
   */
  /** Admins: everyone the page is meant for, and when they signed it. */
  async getPageReceipts(nid: number): Promise<PageReceipts> {
    requireValidNid(nid);
    const response = await axiosClient.get<PageReceipts>(`/handbook/pages/${nid}/receipts`);
    return response.data;
  },

  async getHandbookViewerPageMeta(nid: number): Promise<HandbookViewerPageMeta | null> {
    requireValidNid(nid);
    try {
      const response = await axiosClient.get<HandbookViewerPageMeta>(
        `/handbook/viewer-page/${nid}`
      );
      return response.data ?? null;
    } catch (error: any) {
      if (error.response?.status === 404) return null;
      console.error('Error fetching handbook viewer page meta:', error);
      throw error;
    }
  },

  /**
   * Track that the user viewed a handbook page.
   * POST /api/handbook/track-view/:nid
   * Call once per page open (debounced / session) to avoid excessive writes.
   */
  async trackHandbookView(nid: number): Promise<{ success: boolean }> {
    requireValidNid(nid);
    const response = await axiosClient.post<{ success: boolean }>(
      `/handbook/track-view/${nid}`
    );
    return response.data;
  },

  /**
   * Sign receipt for a handbook page (mark as read).
   * POST /api/handbook/sign-receipt/:nid
   */
  async signHandbookReceipt(nid: number): Promise<{ success: boolean }> {
    requireValidNid(nid);
    const response = await axiosClient.post<{ success: boolean }>(
      `/handbook/sign-receipt/${nid}`
    );
    return response.data;
  },

  /** CF-19: SOP for a page + whether the current user must (re)sign it. */
  async getSopStatus(nid: number): Promise<{ hasSop: boolean; sop: string; needsSignature: boolean; signedAt: string | null }> {
    requireValidNid(nid);
    const response = await axiosClient.get<{ data: { hasSop: boolean; sop: string; needsSignature: boolean; signedAt: string | null } }>(
      `/handbook/pages/${nid}/sop-status`
    );
    return response.data.data;
  },

  /** CF-19: sign the current SOP revision on a page with a drawn signature. */
  async signSop(nid: number, signatureImage: string): Promise<void> {
    requireValidNid(nid);
    await axiosClient.post(`/handbook/pages/${nid}/sign-sop`, { signatureImage });
  },

  /**
   * Get handbook tree/overview
   * GET /api/handbook?lang=en
   *
   * Backend response (new shape):
   * {
   *   bid: number;
   *   chapters: HandbookNode[];
   * }
   *
   * This helper unwraps the response and returns only the chapters array so
   * existing callers continue to work without changes.
   *
   * Errors:
   * - 403: "Handbook not yet published" (for employees)
   * - 403: "User not assigned to a company"
   */
  async getHandbookTree(lang: string = 'da', bookBid?: number | null): Promise<HandbookTreeResult> {
    try {
      const response = await axiosClient.get<{
        bid?: number; isPublished?: boolean; chapters?: HandbookNode[]; kind?: HandbookKind; title?: string;
      }>('/handbook', {
        // bid selects an extra handbook; the backend answers with the main handbook for any other id.
        params: bookBid != null && bookBid > 0 ? { lang, bid: bookBid } : { lang },
      });
      const chapters = response.data?.chapters;
      const bid = response.data?.bid ?? null;
      const isPublished = response.data?.isPublished ?? false;
      return {
        bid: bid ?? null,
        isPublished,
        chapters: Array.isArray(chapters) ? chapters : [],
        kind: response.data?.kind === 'extra' ? 'extra' : 'main',
        title: response.data?.title ?? '',
      };
    } catch (error: any) {
      if (error.response?.status === 403) {
        const rawError = error.response?.data?.error;
        const message = error.response?.data?.message
          || (typeof rawError === 'string' ? rawError : rawError?.message);
        if (message === 'Handbook not yet published') {
          throw new Error('HANDBOOK_NOT_PUBLISHED');
        }
        if (message === 'User not assigned to a company') {
          throw new Error('Your user is not linked to a company. Please contact support.');
        }
        throw new Error(typeof message === 'string' ? message : 'Access denied');
      }
      console.error('Error fetching handbook tree:', error);
      throw error;
    }
  },

  /**
   * GET /handbook/books — the company's main handbook, the extra handbooks the user may see
   * (admins: all of them) and the company's extra-handbook limit.
   */
  async listBooks(lang: string = 'da'): Promise<HandbookBooks> {
    const response = await axiosClient.get<Partial<HandbookBooks>>('/handbook/books', { params: { lang } });
    const data = response.data ?? {};
    return {
      main: {
        bid: data.main?.bid ?? null,
        title: data.main?.title ?? '',
        isPublished: !!data.main?.isPublished,
      },
      extras: Array.isArray(data.extras)
        ? data.extras.map((x) => ({
          bid: Number(x.bid),
          title: x.title ?? '',
          isPublished: !!x.isPublished,
          employmentTypeIds: Array.isArray(x.employmentTypeIds) ? x.employmentTypeIds.map(Number) : [],
          departmentIds: Array.isArray(x.departmentIds) ? x.departmentIds.map(Number) : [],
          entryCount: Number(x.entryCount ?? 0),
        }))
        : [],
      quota: { allowed: Number(data.quota?.allowed ?? 0), used: Number(data.quota?.used ?? 0) },
      canManage: !!data.canManage,
    };
  },

  /** POST /handbook/books — create an extra handbook (admins, within the company's limit). */
  async createBook(input: { title: string; employmentTypeIds?: number[]; departmentIds?: number[] }): Promise<{ bid: number }> {
    try {
      const response = await axiosClient.post<{ bid: number }>('/handbook/books', input);
      return { bid: Number(response.data.bid) };
    } catch (error: any) {
      throw new Error(apiErrorMessage(error, 'Failed to create handbook'));
    }
  },

  /** PATCH /handbook/books/:bid — rename, change who sees it, or (un)publish an extra handbook. */
  async updateBook(bid: number, input: ExtraHandbookInput): Promise<void> {
    try {
      await axiosClient.patch(`/handbook/books/${bid}`, input);
    } catch (error: any) {
      throw new Error(apiErrorMessage(error, 'Failed to update handbook'));
    }
  },

  /** DELETE /handbook/books/:bid — only an extra handbook without themes or pages. */
  async deleteBook(bid: number): Promise<void> {
    try {
      await axiosClient.delete(`/handbook/books/${bid}`);
    } catch (error: any) {
      throw new Error(apiErrorMessage(error, 'Failed to delete handbook'));
    }
  },

  /**
   * Get page details for editing
   * GET /api/handbook/pages/:id?lang=en
   */
  /** GET /handbook/pages/:nid/history — every saved version of a page, newest first. */
  async getPageHistory(nid: number, lang: string = 'da'): Promise<PageRevisionSummary[]> {
    const response = await axiosClient.get<PageRevisionSummary[]>(`/handbook/pages/${nid}/history`, { params: { lang } });
    return Array.isArray(response.data) ? response.data : [];
  },

  /** GET /handbook/pages/:nid/history/:vid — the text of one version. */
  async getPageRevision(nid: number, vid: number, lang: string = 'da'): Promise<PageRevisionContent> {
    const response = await axiosClient.get<PageRevisionContent>(`/handbook/pages/${nid}/history/${vid}`, { params: { lang } });
    return response.data;
  },

  /** POST /handbook/pages/:nid/history/:vid/restore — the current text stays in history. */
  async restorePageRevision(nid: number, vid: number, lang: string = 'da'): Promise<{ success: boolean; vid: number }> {
    const response = await axiosClient.post<{ success: boolean; vid: number }>(
      `/handbook/pages/${nid}/history/${vid}/restore`, undefined, { params: { lang } },
    );
    return response.data;
  },

  /** GET /handbook/version/:bid — version number bumped on every Publish; shown on the printed handbook. */
  async getHandbookVersion(bid: number): Promise<HandbookVersionInfo> {
    const response = await axiosClient.get<HandbookVersionInfo>(`/handbook/version/${bid}`);
    return response.data;
  },

  async getPageDetail(pageId: number, lang: string = 'da'): Promise<HandbookPageDetail | null> {
    try {
      const response = await axiosClient.get<HandbookPageDetail>(
        `/handbook/pages/${pageId}`,
        {
          params: { lang },
        }
      );
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 404) {
        throw new Error('This handbook page could not be found or was removed.');
      }
      if (error.response?.status === 400) {
        throw new Error('Invalid page ID');
      }
      console.error('Error fetching page detail:', error);
      throw error;
    }
  },

  /**
   * Update page
   * PUT /api/handbook/pages/:id
   * 
   * Only admin or company_admin can call this.
   * 
   * Errors:
   * - 403: "You don't have permission to edit this page"
   */
  async updatePage(
    pageId: number,
    payload: UpdatePagePayload,
    lang?: string
  ): Promise<{ success: boolean }> {
    try {
      const response = await axiosClient.put<{ success: boolean }>(
        `/handbook/pages/${pageId}`,
        payload,
        lang ? { params: { lang } } : undefined
      );
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 403) {
        throw new Error("You don't have permission to update this page.");
      }
      // Surface backend error messages instead of an opaque HTTP status so the toast is actionable.
      const apiMessage = error?.response?.data?.error?.message
        ?? error?.response?.data?.message;
      if (typeof apiMessage === 'string' && apiMessage.trim()) {
        console.error('Error updating page:', error);
        throw new Error(apiMessage.trim());
      }
      console.error('Error updating page:', error);
      throw error;
    }
  },

  /**
   * Save handbook progress
   * POST /api/handbook/save-progress
   * 
   * Only admin or company_admin can call this.
   * 
   * Errors:
   * - 403: "Only admins can save handbook progress"
   */
  async saveProgress(payload: SaveProgressPayload): Promise<SaveProgressResponse> {
    try {
      const response = await axiosClient.post<SaveProgressResponse>(
        '/handbook/save-progress',
        payload
      );
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 403) {
        const message = error.response?.data?.message || error.response?.data?.error;
        if (message === 'Only admins can save handbook progress') {
          throw new Error("You don't have permission to edit the handbook.");
        }
        throw new Error(message || 'Access denied');
      }
      throw error;
    }
  },

  /**
   * Publish handbook
   * POST /api/handbook/publish
   *
   * Only admin or company_admin can call this.
   * User must be linked to a company.
   */
  async publishHandbook(payload: PublishHandbookPayload): Promise<PublishHandbookResponse> {
    try {
      const response = await axiosClient.post<PublishHandbookResponse>('/handbook/publish', payload);
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 403) {
        const message = error.response?.data?.message || error.response?.data?.error;
        if (message === 'Only admins can publish the handbook') {
          throw new Error("You don't have permission to publish the handbook.");
        }
        if (message === 'User not assigned to a company') {
          throw new Error('Your user is not linked to a company; contact support.');
        }
        throw new Error(message || 'Access denied');
      }
      throw error;
    }
  },

  /**
   * Create a new handbook page
   * POST /api/handbook/pages
   *
   * Only admin or company_admin can call this.
   */
  async createPage(payload: CreatePagePayload): Promise<CreatePageResponse> {
    try {
      const response = await axiosClient.post<CreatePageResponse>('/handbook/pages', payload);
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 403) {
        const message = error.response?.data?.message || error.response?.data?.error;
        throw new Error(message || "You don't have permission to create handbook pages.");
      }
      throw error;
    }
  },

  /**
   * Reorder chapters/pages within a handbook.
   * PATCH /api/handbook/reorder
   */
  async reorderHandbook(
    bid: number,
    updates: ReorderUpdate[],
  ): Promise<ReorderHandbookResponse> {
    const response = await axiosClient.patch<ReorderHandbookResponse>('/handbook/reorder', {
      bid,
      updates,
    });
    return response.data;
  },

  /**
   * Perform a bulk action on multiple handbook pages.
   * POST /api/handbook/bulk-action
   */
  async bulkAction(payload: BulkActionPayload): Promise<BulkActionResponse> {
    try {
      const response = await axiosClient.post<BulkActionResponse>('/handbook/bulk-action', payload);
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 403) {
        const message = error.response?.data?.message || error.response?.data?.error;
        throw new Error(message || "You don't have permission to update these pages.");
      }
      throw error;
    }
  },

  /**
   * Delete a single handbook page.
   * DELETE /api/handbook/pages/:id
   *
   * Only admin or company_admin can call this.
   */
  async deletePage(id: number): Promise<{ success: boolean }> {
    requireValidNid(id);
    try {
      const response = await axiosClient.delete<{ success: boolean; error?: { message?: string } }>(
        `/handbook/pages/${id}`,
      );
      return response.data ?? { success: true };
    } catch (error: any) {
      const status = error?.response?.status;
      const apiError = error?.response?.data?.error;
      const apiMessage =
        (apiError && typeof apiError.message === 'string' && apiError.message.trim()) ||
        (typeof error?.response?.data?.message === 'string' && error.response.data.message.trim()) ||
        (typeof error?.response?.data?.error === 'string' && error.response.data.error.trim());

      if (status === 403) {
        throw new Error(apiMessage || "Only admins can delete handbook pages.");
      }
      if (status === 404) {
        throw new Error(apiMessage || 'Handbook page not found.');
      }

      throw new Error(apiMessage || 'Failed to delete handbook page.');
    }
  },

  /**
   * Delete a custom handbook chapter (theme) and all its child pages.
   * DELETE /api/handbook/chapters/:id
   *
   * Only admin or company_admin can call this.
   */
  async deleteChapter(id: number): Promise<{ success: boolean }> {
    requireValidNid(id);
    try {
      const response = await axiosClient.delete<{ success: boolean; error?: { message?: string } }>(
        `/handbook/chapters/${id}`,
      );
      return response.data ?? { success: true };
    } catch (error: any) {
      const status = error?.response?.status;
      const apiError = error?.response?.data?.error;
      const apiMessage =
        (apiError && typeof apiError.message === 'string' && apiError.message.trim()) ||
        (typeof error?.response?.data?.message === 'string' && error.response.data.message.trim()) ||
        (typeof error?.response?.data?.error === 'string' && error.response.data.error.trim());

      if (status === 403) {
        throw new Error(apiMessage || "Only custom themes can be deleted.");
      }
      if (status === 404) {
        throw new Error(apiMessage || 'Handbook chapter not found.');
      }

      throw new Error(apiMessage || 'Failed to delete handbook chapter.');
    }
  },

  /**
   * A theme (chapter) of the company's own handbook with its Danish and English titles.
   * GET /api/handbook/chapters/:id — `renamable` is false for CompanyFlow's premade themes.
   */
  async getChapter(id: number): Promise<HandbookChapterInfo> {
    requireValidNid(id);
    const response = await axiosClient.get<HandbookChapterInfo>(`/handbook/chapters/${id}`);
    return response.data;
  },

  /**
   * Rename a theme (chapter) of the company's own handbook.
   * PATCH /api/handbook/chapters/:id — body { titles: { da?, en? } }
   */
  async renameChapter(id: number, titles: Partial<Record<'da' | 'en', string>>): Promise<HandbookChapterInfo> {
    requireValidNid(id);
    // Errors are rethrown as-is (403 = premade theme, 404 = not in this company's handbook).
    const response = await axiosClient.patch<HandbookChapterInfo>(`/handbook/chapters/${id}`, { titles });
    return response.data;
  },

  /**
   * Get all links across handbook pages
   * GET /api/handbook/resources/links
   */
  async getResourceLinks(lang: string = 'da'): Promise<import('@/types/models').HandbookResourceLink[]> {
    try {
      const response = await axiosClient.get<{ data: import('@/types/models').HandbookResourceLink[] }>('/handbook/resources/links', {
        params: { lang },
      });
      return response.data.data;
    } catch (error: any) {
      console.error('Error fetching handbook links:', error);
      throw error;
    }
  },

  /**
   * Get all notes across handbook pages
   * GET /api/handbook/resources/notes
   */
  async getResourceNotes(lang: string = 'da'): Promise<import('@/types/models').HandbookResourceNote[]> {
    try {
      const response = await axiosClient.get<{ data: import('@/types/models').HandbookResourceNote[] }>('/handbook/resources/notes', {
        params: { lang },
      });
      return response.data.data;
    } catch (error: any) {
      console.error('Error fetching handbook notes:', error);
      throw error;
    }
  },

  /**
   * Get all documents across handbook pages
   * GET /api/handbook/resources/documents
   */
  async getResourceDocuments(lang: string = 'da'): Promise<import('@/types/models').HandbookResourceDocument[]> {
    try {
      const response = await axiosClient.get<{ data: import('@/types/models').HandbookResourceDocument[] }>('/handbook/resources/documents', {
        params: { lang },
      });
      return response.data.data;
    } catch (error: any) {
      console.error('Error fetching handbook documents:', error);
      throw error;
    }
  },

  /**
   * Upload a file (image or document) for use in handbook pages.
   * Final URL should be POST /api/files, so with our baseURL
   * we call the relative path "/files" here.
   *
   * Expects a JSON response like: { fid: number, uri: string }.
   */
  async uploadFile(file: File): Promise<{ id: number; name: string; url?: string }> {
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await axiosClient.post<{ fid: number; uri?: string }>(
        '/files',
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        },
      );

      const fid = response.data?.fid;
      if (!fid) {
        throw new Error('Upload succeeded but no fid was returned.');
      }

      return {
        id: fid,
        name: file.name,
        url: response.data.uri,
      };
    } catch (error: any) {
      console.error('Error uploading handbook file:', error);
      throw new Error(error?.message || 'Failed to upload file.');
    }
  },
};

