import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from '@/components/ui/dialog';
import { Search, ArrowLeft, GripVertical, AlertTriangle, Loader2, Trash2, QrCode } from 'lucide-react';
import { useHandbookLang } from '../components/language-toggle';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { HandbookPageEditor } from '../components/handbook-page-editor';
import { AddPageModal } from '../components/add-page-modal';
import { SneakPeekModal } from '../components/sneak-peek-modal';
import { PageQrDialog } from '../components/page-qr-dialog';
import { PageReceiptsDialog } from '../components/page-receipts-dialog';
import { PreviewHandbookModal } from '../components/preview-handbook-modal';
import { ExtraHandbooksBar } from '../components/extra-handbooks-bar';
import { handbookApi, type HandbookBooks, type HandbookKind } from '../api';
import { handbookRoutes, bookFromSearch } from '../routes';
import type { HandbookNode } from '@/types/models';
import { useAuth } from '@/context/auth-context';
import { isAdminRole, canViewAllPagesRole } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { openUserManual } from '@/features/user-manual/topics';

export const HandbookPagesPage: React.FC = () => {
    const navigate = useNavigate();
    const { t } = useTranslation('handbook');
    const { user } = useAuth();
    const [search, setSearch] = useState('');
    const [activeChapterId, setActiveChapterId] = useState<number | null>(null);
    const [statusFilter, setStatusFilter] = useState<string | null>(null);
    // "Show Your Pages" toggle: when on, only the company's own/custom pages are shown.
    const [showCustomOnly, setShowCustomOnly] = useState(false);
    const [expandedPageId, setExpandedPageId] = useState<number | null>(null);
    // A tick means "this page is included in the handbook" (not opted out). Ticks come from the
    // saved state; this map only holds the ticks the user just changed that are still being saved
    // (page id -> wanted "included" state), so the list shows them at once and they survive the
    // list reloading.
    const [pendingInclusion, setPendingInclusion] = useState<Map<number, boolean>>(new Map());
    // Page whose "we recommend including this page" popover is currently shown
    // (opened when a page that has CompanyFlow text is left out / unchecked).
    const [handbookTree, setHandbookTree] = useState<HandbookNode[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [provisioning, setProvisioning] = useState(false);
    const [isBulkUpdating, setIsBulkUpdating] = useState(false);
    const [isAddPageModalOpen, setIsAddPageModalOpen] = useState(false);
    const [lang] = useHandbookLang();
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const [searchParams, setSearchParams] = useSearchParams();
    const canEditHandbook = isAdminRole(user?.role);
    // Page whose "we recommend including this page" popup is showing.
    const [recommendPageId, setRecommendPageId] = useState<number | null>(null);
    const canViewAllPages = canViewAllPagesRole(user?.role);

    // The actual bid comes from the API — it differs per company and must NOT be hardcoded to 21.
    const [handbookBid, setHandbookBid] = useState<number | null>(null);
    // ?book=<bid> shows one of the company's extra handbooks; without it, the main handbook.
    const requestedBookBid = bookFromSearch(searchParams);
    const [treeKind, setTreeKind] = useState<HandbookKind>('main');
    // The extra handbook on screen (null = the main handbook): links and new themes/pages go to it.
    const extraBid = treeKind === 'extra' ? handbookBid : null;
    const [books, setBooks] = useState<HandbookBooks | null>(null);
    // ?theme=<id> opens that theme (e.g. coming back from "Rediger tema").
    const requestedThemeRef = useRef<number | null>(Number(searchParams.get('theme')) || null);

    const loadBooks = useCallback(async () => {
        try {
            setBooks(await handbookApi.listBooks(lang));
        } catch (err) {
            console.error('Failed to load the company handbooks:', err);
            setBooks(null);
        }
    }, [lang]);

    useEffect(() => {
        void loadBooks();
    }, [loadBooks]);

    // Show another handbook (null = the main handbook); the open theme belongs to the old one.
    const selectBook = useCallback((bookBid: number | null) => {
        setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (bookBid) next.set('book', String(bookBid));
            else next.delete('book');
            next.delete('theme');
            return next;
        }, { replace: true });
        setExpandedPageId(null);
    }, [setSearchParams]);

    useEffect(() => {
        const open = searchParams.get('open');
        if (open === 'add') {
            setSearchParams((prev) => {
                const next = new URLSearchParams(prev);     
                next.delete('open');
                return next;
            }, { replace: true });
            setIsAddPageModalOpen(true);
        }
    }, [searchParams, setSearchParams]);

    // Sneak Peek modal state
    const [sneakPeekOpen, setSneakPeekOpen] = useState(false);
    const [previewModalOpen, setPreviewModalOpen] = useState(false);
    const [sneakPeekPage, setSneakPeekPage] = useState<{ id: number; title: string } | null>(null);
    const [qrPage, setQrPage] = useState<{ id: number; title: string; published: boolean } | null>(null);
    const [receiptsPage, setReceiptsPage] = useState<{ id: number; title: string } | null>(null);

    // Delete confirmation modal
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<{ ids: number[]; names: string[] } | null>(null);

    // Delete theme confirmation modal
    const [deleteThemeConfirmOpen, setDeleteThemeConfirmOpen] = useState(false);
    const [pendingDeleteTheme, setPendingDeleteTheme] = useState<{ id: number; name: string } | null>(null);

    // Focused (highlighted) page for Preview Handbook
    const [focusedPageId, setFocusedPageId] = useState<number | null>(null);
    const [draggingPageId, setDraggingPageId] = useState<number | null>(null);
    const [draggingChapterId, setDraggingChapterId] = useState<number | null>(null);
    const [dragOverPageId, setDragOverPageId] = useState<number | null>(null);
    const [dragDropPosition, setDragDropPosition] = useState<'top' | 'bottom' | null>(null);
    const [dragOverChapterId, setDragOverChapterId] = useState<number | null>(null);
    const [dragChapterDropPosition, setDragChapterDropPosition] = useState<'left' | 'right' | null>(null);

    const fetchHandbookTree = useCallback(async (isPolling = false) => {
        try {
            if (!isPolling) {
                setLoading(true);
                setError(null);
            }
            const { bid, chapters: tree, kind } = await handbookApi.getHandbookTree(lang, requestedBookBid);

            // Deduplicate the entire tree by node ID to prevent duplicate key warnings
            const uniqueTree = Array.from(
                new Map(tree.map(node => [node.id, node])).values()
            );

            setHandbookTree(uniqueTree);
            setHandbookBid(bid);
            // kind 'main' also when ?book= named the main handbook (e.g. back from editing one of its themes).
            setTreeKind(kind);

            // A new extra handbook has no themes yet: that is not the main handbook being set up.
            if (kind === 'extra' && uniqueTree.length === 0) {
                setProvisioning(false);
                if (pollRef.current) {
                    clearInterval(pollRef.current);
                    pollRef.current = null;
                }
                setActiveChapterId(null);
            } else if (uniqueTree.length > 0) {
                setProvisioning(false);
                if (pollRef.current) {
                    clearInterval(pollRef.current);
                    pollRef.current = null;
                }

                // Ticks are derived from the pages' saved state (see selectedPages), so nothing to preselect.
                const chapterIds = new Set(uniqueTree.filter(n => n.type === 'chapter').map(n => n.id));
                const requested = requestedThemeRef.current;
                requestedThemeRef.current = null;
                setActiveChapterId((current) => {
                    if (requested && chapterIds.has(requested)) return requested;
                    if (current && chapterIds.has(current)) return current;
                    return uniqueTree[0].type === 'chapter' ? uniqueTree[0].id : current;
                });
            } else if (!isPolling) {
                // Empty tree — handbook still provisioning
                setProvisioning(true);
            }
        } catch (err: any) {
            console.error('Failed to fetch handbook tree:', err);
            if (!isPolling && requestedBookBid) {
                // The extra handbook is gone (deleted, or no longer allowed): show the main handbook.
                toast.error(t('books.notFound'));
                selectBook(null);
                return;
            }
            if (!isPolling) {
                // Check if this is a "not found" style error during provisioning
                const msg = err.message || '';
                if (msg.includes('not published') || msg.includes('not found') || msg.includes('not linked')) {
                    setProvisioning(true);
                    setError(null);
                } else {
                    setError(msg || t('pages.failedToLoad'));
                }
            }
        } finally {
            if (!isPolling) setLoading(false);
        }
    }, [lang, requestedBookBid, selectBook, t]);

    useEffect(() => {
        fetchHandbookTree();
        return () => {
            if (pollRef.current) {
                clearInterval(pollRef.current);
                pollRef.current = null;
            }
        };
    }, [fetchHandbookTree]);

    // Poll while provisioning
    useEffect(() => {
        if (provisioning && !pollRef.current) {
            pollRef.current = setInterval(() => fetchHandbookTree(true), 5000);
        }
        if (!provisioning && pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
        }
        return () => {
            if (pollRef.current) {
                clearInterval(pollRef.current);
                pollRef.current = null;
            }
        };
    }, [provisioning, fetchHandbookTree]);

    const chapters = useMemo(() => {
        const chapterNodes = handbookTree.filter((node) => node.type === 'chapter');
        // Deduplicate by ID in case backend returns duplicates
        const uniqueChapters = Array.from(
            new Map(chapterNodes.map(ch => [ch.id, ch])).values()
        );
        return uniqueChapters;
    }, [handbookTree]);

    const allPages = useMemo(
        () => chapters.flatMap((chapter) => chapter.pages || []),
        [chapters]
    );

    // Ticked = included in the handbook: the saved state (not "Fravalgt"), overridden by unsaved ticks.
    const selectedPages = useMemo(() => {
        const ticked = new Set<number>();
        allPages.forEach((page) => {
            const included = pendingInclusion.get(page.id) ?? page.status !== 'opted_out';
            if (included) ticked.add(page.id);
        });
        return ticked;
    }, [allPages, pendingInclusion]);

    // After every (re)load, forget unsaved ticks that are now saved, or whose page is gone.
    useEffect(() => {
        setPendingInclusion((prev) => {
            if (prev.size === 0) return prev;
            const byId = new Map(allPages.map((page) => [page.id, page]));
            const next = new Map<number, boolean>();
            prev.forEach((included, id) => {
                const page = byId.get(id);
                if (page && (page.status !== 'opted_out') !== included) next.set(id, included);
            });
            return next.size === prev.size ? prev : next;
        });
    }, [allPages]);

    const unsavedCount = pendingInclusion.size;

    // Keep the open theme's tab in view (e.g. a theme far right, opened via ?theme=).
    useEffect(() => {
        if (activeChapterId == null || loading) return;
        document
            .querySelector(`[data-chapter-tab="${activeChapterId}"]`)
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [activeChapterId, loading]);

    // Leaving the browser tab with unsaved ticks: let the browser ask first.
    useEffect(() => {
        if (unsavedCount === 0) return;
        const warn = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [unsavedCount]);

    const togglePageIncluded = (page: HandbookNode) => {
        if (!canEditHandbook) return;
        const saved = page.status !== 'opted_out';
        const included = !(pendingInclusion.get(page.id) ?? saved);
        setPendingInclusion((prev) => {
            const next = new Map(prev);
            if (included === saved) next.delete(page.id);
            else next.set(page.id, included);
            return next;
        });
        saveTick(page.id, included);
        // Warn only when a page Degoan marks as recommended is left out.
        if (!included && page.isRecommended) setRecommendPageId(page.id);
        if (included && recommendPageId === page.id) setRecommendPageId(null);
    };

    const pages = useMemo(() => {
        const activeChapter = chapters.find((ch) => ch.id === activeChapterId);
        return activeChapter?.pages || [];
    }, [chapters, activeChapterId]);

    const filteredPages = useMemo(() => {
        const currentUserId = user?.id;
        const showAll = canViewAllPages;

        return pages.filter((page: any) => {
            const status = page.status as string;

            // For non-admins/non-senior: only show non-ready pages to their owners
            if (!showAll) {
                const isReady = status === 'ready';
                const owners: unknown = page.owners;
                const ownerIds: string[] = Array.isArray(owners)
                    ? owners.map((id: unknown) => String(id))
                    : [];
                const isOwner = !!currentUserId && ownerIds.includes(String(currentUserId));

                if (!isReady && !isOwner) {
                    return false;
                }
            }

            if (showCustomOnly && page.badge !== 'custom') return false;
            if (statusFilter && status !== statusFilter) return false;
            if (search && !page.title.toLowerCase().includes(search.toLowerCase())) return false;
            return true;
        });
    }, [pages, search, statusFilter, showCustomOnly, user?.id, canViewAllPages]);

    // Preview: with unsaved ticks, show what employees will see once they are saved (ready + ticked).
    // [0] matches no page, so unticking everything previews an empty handbook rather than all of it.
    const previewPageIds = useMemo(() => {
        if (unsavedCount === 0) return null;
        const ids = Array.from(selectedPages);
        return ids.length > 0 ? ids : [0];
    }, [unsavedCount, selectedPages]);

    const progressStats = useMemo(() => {
        const selected = selectedPages.size;
        const ready = pages.filter((p) => (p.status as string) === 'ready').length;
        const notReady = pages.filter((p) => (p.status as string) === 'not_ready').length;
        const optedOut = pages.filter((p) => (p.status as string) === 'opted_out').length;
        return { selected, ready, notReady, optedOut };
    }, [pages, selectedPages]);

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'ready':
                return (
                    <Badge className="bg-[#dbeafe] text-[#1e40af] border-0 rounded-[6px] px-3 py-1 text-xs font-medium">
                        {t('status.ready')}
                    </Badge>
                );
            case 'not_ready':
                return (
                    <Badge className="bg-[#fef3d6] text-[#8b6914] border-0 rounded-[6px] px-3 py-1 text-xs font-medium">
                        {t('status.notReady')}
                    </Badge>
                );
            case 'opted_out':
                return (
                    <Badge className="bg-[#ffe5e7] text-[#a02530] border-0 rounded-[6px] px-3 py-1 text-xs font-medium">
                        {t('status.optedOut')}
                    </Badge>
                );
            default:
                return null;
        }
    };

    /**
     * A tick is saved as soon as it is clicked: an unticked page becomes "Fravalgt", a ticked
     * "Fravalgt" page is included again with its Klar flag as it was. Saves run one at a time in
     * click order; a failed save puts the tick back.
     */
    const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
    const saveTick = (pageId: number, included: boolean) => {
        saveQueue.current = saveQueue.current.then(async () => {
            try {
                await handbookApi.bulkAction({ pageIds: [pageId], action: included ? 'include' : 'opt_out' });
            } catch (err: any) {
                console.error('Failed to save tick:', err);
                toast.error(err?.message || t('pages.failedToSave'));
                setPendingInclusion((prev) => {
                    if (!prev.has(pageId)) return prev;
                    const next = new Map(prev);
                    next.delete(pageId);
                    return next;
                });
            }
            await refreshHandbookTree({ quiet: true });
        });
    };

    const handlePublishHandbook = async () => {
        const bid = handbookBid;
        if (!bid) {
            toast.error(t('pages.handbookIdNotFound'));
            return;
        }

        // Wait for ticks still being saved, so unticked pages are not published.
        await saveQueue.current;
        const tree = (await refreshHandbookTree({ quiet: true })) ?? handbookTree;

        // Any theme counts, not just the open one. Publishing publishes every ready page
        // that is not opted out, so the publish screen gets no page filter.
        const hasReadyPage = tree.some(
            (node) => node.type === 'chapter' && (node.pages || []).some((p) => p.status === 'ready')
        );
        if (!hasReadyPage) {
            toast.error(t('pages.noPagesReady'));
            return;
        }
        navigate(handbookRoutes.publish(bid));
    };

    const refreshHandbookTree = async (opts?: { quiet?: boolean }): Promise<HandbookNode[] | null> => {
        try {
            if (!opts?.quiet) setLoading(true);
            setError(null);
            const { bid, chapters: tree, kind } = await handbookApi.getHandbookTree(lang, requestedBookBid);

            const uniqueTree = Array.from(
                new Map(tree.map(node => [node.id, node])).values()
            );

            setHandbookTree(uniqueTree);
            setHandbookBid(bid);
            setTreeKind(kind);
            // Its themes and pages may have changed (count decides whether it can be deleted).
            if (kind === 'extra') void loadBooks();

            // Only set active chapter if none is selected or current one no longer exists
            const chapterIds = new Set(uniqueTree.filter(n => n.type === 'chapter').map(n => n.id));
            if (!activeChapterId || !chapterIds.has(activeChapterId)) {
                if (uniqueTree.length > 0 && uniqueTree[0].type === 'chapter') {
                    setActiveChapterId(uniqueTree[0].id);
                }
            }
            return uniqueTree;
        } catch (err: any) {
            console.error('Failed to refresh handbook tree:', err);
            setError(err.message || t('pages.failedToRefresh'));
            return null;
        } finally {
            setLoading(false);
        }
    };

    const applyPageOrder = async (chapterId: number, orderedPages: HandbookNode[]) => {
        // Optimistic local update
        setHandbookTree((prev) =>
            prev.map((node) =>
                node.type === 'chapter' && node.id === chapterId
                    ? { ...node, pages: orderedPages }
                    : node,
            ),
        );

        const updates = orderedPages.map((p, index) => ({
            nid: p.id,
            pid: chapterId,
            weight: index,
        }));

        try {
            if (!handbookBid) {
                throw new Error('Handbook id is not loaded yet.');
            }
            await handbookApi.reorderHandbook(handbookBid, updates);
        } catch (err: any) {
            console.error('Failed to reorder pages:', err);
            toast.error(err.message || t('pages.reorderPagesFailed'));
            await refreshHandbookTree();
        }
    };

    const movePageTo = (sourceId: number, targetId: number, dropPosition: 'top' | 'bottom' = 'bottom') => {
        if (activeChapterId == null) return;
        const chapter = handbookTree.find(
            (node) => node.type === 'chapter' && node.id === activeChapterId,
        );
        if (!chapter || !chapter.pages || chapter.pages.length === 0) return;

        const pages = [...chapter.pages];
        const fromIndex = pages.findIndex((p) => p.id === sourceId);
        if (fromIndex === -1) return;

        const originalToIndex = pages.findIndex((p) => p.id === targetId);
        if (originalToIndex === -1 || fromIndex === originalToIndex) return;

        const [moved] = pages.splice(fromIndex, 1);

        let toIndex = pages.findIndex((p) => p.id === targetId);

        if (dropPosition === 'bottom') {
            toIndex += 1;
        }

        pages.splice(toIndex, 0, moved);

        void applyPageOrder(chapter.id, pages);
    };

    const applyChapterOrder = async (orderedChapters: HandbookNode[]) => {
        // Optimistic local update
        setHandbookTree((prev) => {
            const nonChapters = prev.filter((p) => p.type !== 'chapter');
            return [...orderedChapters, ...nonChapters];
        });

        if (!handbookBid) {
            toast.error(t('pages.notLoaded'));
            await refreshHandbookTree();
            return;
        }

        const updates = orderedChapters.map((ch, index) => ({
            nid: ch.id,
            pid: handbookBid,
            weight: index,
        }));

        try {
            await handbookApi.reorderHandbook(handbookBid, updates);
        } catch (err: any) {
            console.error('Failed to reorder themes:', err);
            toast.error(err.message || t('pages.reorderThemesFailed'));
            await refreshHandbookTree();
        }
    };

    const moveChapterTo = (sourceId: number, targetId: number, dropPosition: 'left' | 'right' = 'right') => {
        const chapterNodes = handbookTree.filter((node) => node.type === 'chapter');
        const chapters = [...chapterNodes];
        const fromIndex = chapters.findIndex((c) => c.id === sourceId);
        if (fromIndex === -1) return;

        const originalToIndex = chapters.findIndex((c) => c.id === targetId);
        if (originalToIndex === -1 || fromIndex === originalToIndex) return;

        const [moved] = chapters.splice(fromIndex, 1);

        let toIndex = chapters.findIndex((c) => c.id === targetId);

        if (dropPosition === 'right') {
            toIndex += 1;
        }

        chapters.splice(toIndex, 0, moved);

        void applyChapterOrder(chapters);
    };

    const openSneakPeek = (pageId: number, title: string) => {
        setSneakPeekPage({ id: pageId, title });
        setSneakPeekOpen(true);
    };

    const handleBulkAction = async (action: 'mark_ready' | 'mark_not_ready' | 'opt_out' | 'include') => {
        if (!canEditHandbook) {
            toast.error(t('pages.noPermissionBulk'));
            return;
        }

        // Only apply to the ticked pages shown in the current chapter (respecting search / status filter)
        const pageIds = filteredPages.filter((p) => selectedPages.has(p.id)).map((p) => p.id);
        if (pageIds.length === 0) {
            toast.error(t('pages.selectAtLeastOne'));
            return;
        }

        try {
            setIsBulkUpdating(true);
            const response = await handbookApi.bulkAction({ pageIds, action });
            if (action === 'opt_out') {
                // Opting out overrides an unsaved tick on the same pages.
                setPendingInclusion((prev) => {
                    const next = new Map(prev);
                    pageIds.forEach((id) => next.delete(id));
                    return next;
                });
            }
            toast.success(t('pages.bulkUpdated', { count: response.updatedCount }));
            await refreshHandbookTree();
        } catch (err: any) {
            console.error('Failed to perform bulk action:', err);
            toast.error(err.message || t('pages.failedToUpdate'));
        } finally {
            setIsBulkUpdating(false);
        }
    };

    const handleAddPage = () => {
        if (!canEditHandbook) {
            toast.error(t('pages.noPermissionCreate'));
            return;
        }
        setIsAddPageModalOpen(true);
    };

    return (
        <PageShell>
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-3">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(handbookRoutes.manage)}
                        className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-3 py-2 h-auto gap-2"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        {t('common:back')}
                    </Button>
                    <h1 className="text-2xl font-bold text-[#0d0e0e]">{t('pages.title')}</h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        onClick={() => setPreviewModalOpen(true)}
                        className="rounded-[8px] px-4 py-2 h-auto text-sm"
                        style={{ backgroundColor: 'var(--cf-primary-btn, #3d997d)', color: 'var(--cf-primary-btn-text, #ffffff)' }}
                    >
                        {t('pages.previewHandbook')}
                    </Button>
                    <Button
                        variant="outline"
                        className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-4 py-2 h-auto text-sm bg-white"
                        onClick={() => {
                            if (!canEditHandbook) {
                                toast.error(t('pages.noPermissionCreateTheme'));
                                return;
                            }
                            navigate(handbookRoutes.addThemeOf(extraBid));
                        }}
                    >
                        {t('pages.addTheme')}
                    </Button>
                </div>
            </div>

            {/* The company's extra handbooks (shown once the company may have some, or has some) */}
            {books && (books.extras.length > 0 || (books.canManage && books.quota.allowed > 0)) && (
                <ExtraHandbooksBar
                    books={books}
                    selectedBid={extraBid ?? requestedBookBid}
                    onSelect={selectBook}
                    onChanged={(createdBid, deletedBid) => {
                        void loadBooks();
                        if (createdBid) selectBook(createdBid);
                        else if (deletedBid && deletedBid === requestedBookBid) selectBook(null);
                    }}
                />
            )}

            {/* Help Banner */}
            <div className="mb-6 bg-[#fffbf0] rounded-[8px] border-l-4 border-[#f59e0b] px-5 py-4">
                <div className="flex items-start justify-between gap-4">
                    <p className="text-sm text-[#0d0e0e]">
                        {t('pages.helpBanner')}
                    </p>
                    <Button
                        variant="outline"
                        size="sm"
                        className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-4 py-2 h-auto text-sm whitespace-nowrap"
                        onClick={() => openUserManual('handbook-pages')}
                    >
                        {t('pages.readFullGuide')}
                    </Button>
                </div>
            </div>

            {/* Main Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
                {/* Left Column - Main Content */}
                <div className="space-y-4 min-w-0 overflow-hidden">
                    {/* Search and Status Filters */}
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="relative w-[240px]">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                            <Input
                                placeholder={t('pages.searchPages')}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-10 h-10 rounded-[8px] border-[#e5e7eb]"
                            />
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            aria-pressed={showCustomOnly}
                            onClick={() => setShowCustomOnly((prev) => !prev)}
                            className={`rounded-[8px] px-4 h-10 ${showCustomOnly
                                ? 'bg-[#0d0e0e] text-white border-[#0d0e0e] hover:bg-[#0d0e0e]/90'
                                : 'border-[#e5e7eb] text-[#0d0e0e]'}`}
                        >
                            {t('pages.showYourPages')}
                        </Button>
                        <div className="flex items-center gap-4 ml-auto">
                            {[
                                { label: t('status.ready'), color: '#10b981', value: 'ready' },
                                { label: t('status.notReady'), color: '#f59e0b', value: 'not_ready' },
                                { label: t('status.optedOut'), color: '#ef4444', value: 'opted_out' },
                            ].map((status) => (
                                <button
                                    key={status.value}
                                    onClick={() => setStatusFilter(statusFilter === status.value ? null : status.value)}
                                    className="flex items-center gap-2 text-sm"
                                >
                                    <span
                                        className="h-2.5 w-2.5 rounded-full"
                                        style={{ backgroundColor: status.color }}
                                    />
                                    <span className={statusFilter === status.value ? 'font-semibold' : ''}>
                                        {status.label}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Chapter Tabs */}
                    {!loading && !error && !provisioning && (
                        <div className="w-full overflow-x-auto overflow-y-hidden">
                            <div className="flex items-end gap-0 w-max border-b border-gray-200">
                                {chapters.map((chapter) => (
                                    <button
                                        key={chapter.id}
                                        data-chapter-tab={chapter.id}
                                        onClick={() => setActiveChapterId(chapter.id)}
                                        className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-all duration-200 flex-shrink-0 flex items-center gap-2 relative border-t border-l border-r border-b ${activeChapterId === chapter.id
                                            ? 'text-[#0d0e0e] border-t-gray-200 border-l-gray-200 border-r-gray-200 border-b-white bg-white rounded-t-[4px] -mb-[1px]'
                                            : 'text-gray-500 hover:text-gray-700 border-transparent border-b-gray-200'
                                            } ${draggingChapterId === chapter.id ? 'opacity-40 grayscale-[0.2]' : ''} ${dragOverChapterId === chapter.id ? 'bg-[#f0faf6]' : ''}`}
                                        draggable={canEditHandbook}
                                        onDragStart={(e) => {
                                            if (!canEditHandbook) return;
                                            e.stopPropagation();
                                            if (e.dataTransfer) {
                                                e.dataTransfer.effectAllowed = 'move';
                                            }
                                            setTimeout(() => setDraggingChapterId(chapter.id), 0);
                                        }}
                                        onDragEnd={() => {
                                            setDraggingChapterId(null);
                                            setDragOverChapterId(null);
                                            setDragChapterDropPosition(null);
                                        }}
                                        onDragOver={(e) => {
                                            if (!canEditHandbook || draggingChapterId == null || draggingChapterId === chapter.id) {
                                                e.preventDefault();
                                                return;
                                            }
                                            e.preventDefault();
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            const offset = e.clientX - rect.left;
                                            const position = offset > rect.width / 2 ? 'right' : 'left';

                                            if (dragOverChapterId !== chapter.id || dragChapterDropPosition !== position) {
                                                setDragOverChapterId(chapter.id);
                                                setDragChapterDropPosition(position);
                                            }
                                        }}
                                        onDragLeave={(e) => {
                                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                                setDragOverChapterId(null);
                                                setDragChapterDropPosition(null);
                                            }
                                        }}
                                        onDrop={(e) => {
                                            if (!canEditHandbook || draggingChapterId == null) return;
                                            e.preventDefault();
                                            if (draggingChapterId !== chapter.id && dragChapterDropPosition) {
                                                moveChapterTo(draggingChapterId, chapter.id, dragChapterDropPosition);
                                            }
                                            setDraggingChapterId(null);
                                            setDragOverChapterId(null);
                                            setDragChapterDropPosition(null);
                                        }}
                                    >
                                        {/* Drop Indicators */}
                                        {dragOverChapterId === chapter.id && dragChapterDropPosition === 'left' && (
                                            <div className="absolute top-0 bottom-0 left-0 w-[4px] bg-[#3d997d] z-10" />
                                        )}
                                        {dragOverChapterId === chapter.id && dragChapterDropPosition === 'right' && (
                                            <div className="absolute top-0 bottom-0 right-0 w-[4px] bg-[#3d997d] z-10" />
                                        )}

                                        {canEditHandbook && (
                                            <GripVertical className="h-4 w-4 text-[#9ca3af] cursor-grab active:cursor-grabbing hover:text-[#3d997d]" />
                                        )}
                                        <span>{chapter.title}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Pages List */}
                    {loading && (
                        <div className="text-center py-12 text-gray-400">{t('pages.loading')}</div>
                    )}

                    {provisioning && !error && (
                        <div className="flex flex-col items-center justify-center py-16 gap-4">
                            <Loader2 className="h-8 w-8 text-[#d97706] animate-spin" />
                            <div className="text-center">
                                <p className="text-base font-semibold text-[#92400e]">{t('pages.provisioningTitle')}</p>
                                <p className="text-sm text-[#a16207] mt-1">
                                    {t('pages.provisioningDesc')}
                                </p>
                                <p className="text-sm text-[#a16207] mt-0.5">
                                    {t('pages.provisioningRefresh')}
                                </p>
                            </div>
                        </div>
                    )}

                    {error && !provisioning && (
                        <div className="text-center py-12 text-red-500">{error}</div>
                    )}

                    {/* A new extra handbook: no themes yet */}
                    {!loading && !error && !provisioning && treeKind === 'extra' && chapters.length === 0 && (
                        <div className="flex flex-col items-center gap-3 rounded-[8px] border border-dashed border-[#d4f4e6] bg-[#f6fbf9] px-6 py-12 text-center">
                            <p className="text-base font-semibold text-[#0d0e0e]">{t('books.emptyTitle')}</p>
                            <p className="max-w-md text-sm text-gray-600">{t('books.emptyDesc')}</p>
                            {canEditHandbook && (
                                <Button
                                    className="mt-1 rounded-[8px] px-6 py-2 h-auto text-sm"
                                    style={{ backgroundColor: 'var(--cf-primary-btn, #3d997d)', color: 'var(--cf-primary-btn-text, #ffffff)' }}
                                    onClick={() => navigate(handbookRoutes.addThemeOf(extraBid))}
                                >
                                    {t('pages.addTheme')}
                                </Button>
                            )}
                        </div>
                    )}

                    {!loading && !error && !provisioning && !(treeKind === 'extra' && chapters.length === 0) && (
                        <div className="space-y-3 pt-2">
                            {filteredPages.map((page) => {
                                const isExpanded = expandedPageId === page.id;
                                const status = (page.status as string) || 'not_ready';
                                const isReady = status === 'ready';
                                return (
                                    <div
                                        key={page.id}
                                        className={`page-row-container rounded-[8px] border relative transition-all duration-200 ${recommendPageId === page.id ? 'overflow-visible z-20' : 'overflow-hidden'} ${isReady ? 'bg-[#f6fbf9] border-[#d4f4e6]' : 'bg-white border-[#e5e7eb]'} ${draggingPageId === page.id ? 'opacity-40 shadow-sm bg-gray-50 scale-[0.99] grayscale-[0.2]' : ''} ${dragOverPageId === page.id ? 'bg-[#f0faf6]' : ''}`}
                                        onDragOver={(e) => {
                                            if (!canEditHandbook || !draggingPageId || search || statusFilter || draggingPageId === page.id) {
                                                e.preventDefault();
                                                return;
                                            }
                                            e.preventDefault();
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            const offset = e.clientY - rect.top;
                                            const position = offset > rect.height / 2 ? 'bottom' : 'top';

                                            if (dragOverPageId !== page.id || dragDropPosition !== position) {
                                                setDragOverPageId(page.id);
                                                setDragDropPosition(position);
                                            }
                                        }}
                                        onDragLeave={(e) => {
                                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                                setDragOverPageId(null);
                                                setDragDropPosition(null);
                                            }
                                        }}
                                        onDrop={(e) => {
                                            if (!canEditHandbook || !draggingPageId || search || statusFilter) {
                                                return;
                                            }
                                            e.preventDefault();
                                            if (draggingPageId !== page.id && dragDropPosition) {
                                                movePageTo(draggingPageId, page.id, dragDropPosition);
                                            }
                                            setDraggingPageId(null);
                                            setDragOverPageId(null);
                                            setDragDropPosition(null);
                                        }}
                                    >
                                        {/* Drop Indicators */}
                                        {dragOverPageId === page.id && dragDropPosition === 'top' && (
                                            <div className="absolute top-0 left-0 right-0 h-[3px] bg-[#3d997d] z-10 rounded-t-[8px]" />
                                        )}
                                        {dragOverPageId === page.id && dragDropPosition === 'bottom' && (
                                            <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#3d997d] z-10 rounded-b-[8px]" />
                                        )}

                                        {/* Page Row Header */}
                                        <div
                                            className={`flex items-center gap-4 p-4 cursor-pointer transition-colors ${focusedPageId === page.id ? 'bg-[#f0faf6] border-l-4 border-[#3d997d]' : 'border-l-4 border-transparent hover:bg-[#fafafa]'}`}
                                            onClick={() => setFocusedPageId(prev => prev === page.id ? null : page.id)}
                                        >
                                            {/* Checkbox — muted and non-interactive for non-deletable pages */}
                                            <div
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    togglePageIncluded(page);
                                                }}
                                                role="checkbox"
                                                aria-checked={selectedPages.has(page.id)}
                                                title={selectedPages.has(page.id) ? t('pages.tickIncluded') : t('pages.tickExcluded')}
                                                className={`flex-shrink-0 relative ${canEditHandbook ? 'cursor-pointer' : 'cursor-default'}`}
                                            >
                                                <div
                                                    className={`w-5 h-5 rounded border-2 flex items-center justify-center ${selectedPages.has(page.id)
                                                            ? 'bg-[#3d997d] border-[#3d997d]'
                                                            : 'border-[#d1d5db] bg-white'
                                                        }`}
                                                >
                                                    {selectedPages.has(page.id) && (
                                                        <svg
                                                            className="w-3 h-3 text-white"
                                                            fill="none"
                                                            strokeLinecap="round"
                                                            strokeLinejoin="round"
                                                            strokeWidth="2"
                                                            viewBox="0 0 24 24"
                                                            stroke="currentColor"
                                                        >
                                                            <path d="M5 13l4 4L19 7"></path>
                                                        </svg>
                                                    )}
                                                </div>

                                                {recommendPageId === page.id && (
                                                    <div
                                                        className="absolute z-30 left-0 top-full mt-2 w-72 rounded-lg border-2 border-[#ef4444] bg-white shadow-lg p-4 cursor-default"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <p className="text-sm text-[#0d0e0e] leading-relaxed">
                                                            {t('pages.recommend.body', 'We recommend that you include this page in your handbook. It contains important information. You can add it by ticking the box.')}
                                                            {' '}
                                                            <button
                                                                type="button"
                                                                className="underline text-[#1a5948] hover:text-[#0d0e0e]"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setRecommendPageId(null);
                                                                    setExpandedPageId(page.id);
                                                                }}
                                                            >
                                                                {t('pages.recommend.why', 'Edit the page to see why.')}
                                                            </button>
                                                        </p>
                                                        <button
                                                            type="button"
                                                            className="mt-3 bg-[#3d997d] hover:bg-[#2f7d66] text-white text-sm font-medium rounded-md px-3 py-1.5"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setRecommendPageId(null);
                                                            }}
                                                        >
                                                            {t('pages.recommend.ack', 'OK, understood')}
                                                        </button>
                                                    </div>
                                                )}

                                            </div>

                                            {/* Drag handle */}
                                            {canEditHandbook && !search && !statusFilter && (
                                                <div
                                                    className="flex-shrink-0 cursor-grab active:cursor-grabbing text-[#9ca3af] hover:text-[#3d997d] hover:bg-[#ebf5f1] p-1.5 -ml-1.5 rounded-md transition-all"
                                                    draggable
                                                    onClick={(e) => e.stopPropagation()}
                                                    onDragStart={(e) => {
                                                        e.stopPropagation();
                                                        const rowElement = (e.currentTarget as HTMLElement).closest('.page-row-container');
                                                        if (rowElement && e.dataTransfer) {
                                                            e.dataTransfer.setDragImage(rowElement, 50, 20);
                                                            e.dataTransfer.effectAllowed = 'move';
                                                        }
                                                        setTimeout(() => setDraggingPageId(page.id), 0);
                                                    }}
                                                    onDragEnd={() => {
                                                        setDraggingPageId(null);
                                                        setDragOverPageId(null);
                                                        setDragDropPosition(null);
                                                    }}
                                                >
                                                    <GripVertical className="h-4 w-4" />
                                                </div>
                                            )}

                                            {/* Title and Badges */}
                                            <div className="flex-1 flex items-center gap-3 min-w-0">
                                                <button
                                                    type="button"
                                                    className={`font-medium truncate text-left transition-colors ${canEditHandbook ? 'hover:text-[#1a5948] hover:underline cursor-pointer' : 'cursor-default'} text-[#0d0e0e]`}
                                                    onClick={(e) => {
                                                        if (!canEditHandbook) return;
                                                        e.stopPropagation();
                                                        setExpandedPageId(isExpanded ? null : page.id);
                                                    }}
                                                >
                                                    {page.title}
                                                </button>
                                                {/* Several pages can share a title when each is for its own employment type
                                                    (Degoan kept one text per type inside one page) — name the types so they can be told apart. */}
                                                {page.employmentTypeNames && page.employmentTypeNames.length > 0 && (
                                                    <Badge
                                                        className="bg-[#e0ecff] text-[#1e3a8a] border-0 rounded-[6px] px-2.5 py-0.5 text-xs min-w-0 max-w-[320px]"
                                                        title={`${t('tag.employmentType')}: ${page.employmentTypeNames.join(', ')}`}
                                                    >
                                                        <span className="truncate">{page.employmentTypeNames.join(', ')}</span>
                                                    </Badge>
                                                )}
                                                {/* Badge: "CompanyFlow text" only when premade page uses template text (not when user added their own) */}
                                                {page.badge === 'premade' && page.hasSelectableTexts && !page.hasCustomBody && (
                                                    <Badge className="bg-[#d4f4e6] text-[#1a5948] border-0 rounded-[6px] px-2.5 py-0.5 text-xs flex-shrink-0">
                                                        {t('badge.premade')}
                                                    </Badge>
                                                )}
                                                {page.badge === 'custom' && (
                                                    <Badge className="bg-[#d4f4e6] text-[#1a5948] border-0 rounded-[6px] px-2.5 py-0.5 text-xs flex-shrink-0">
                                                        {t('badge.custom')}
                                                    </Badge>
                                                )}
                                                {/* Recommended pages were only advertised in a popover that appeared
                                                    *after* you unticked one — so the advice arrived once the decision
                                                    was already made, and was invisible otherwise. Flag them up front. */}
                                                {/* Degoan's own per-page flag, not "has CompanyFlow text" (which is almost every page). */}
                                                {page.isRecommended && (
                                                    <Badge
                                                        className="bg-[#fef3c7] text-[#92400e] border-0 rounded-[6px] px-2.5 py-0.5 text-xs flex-shrink-0"
                                                        title={t('badge.recommendedHint', 'CompanyFlow recommends including this page — it contains important information.')}
                                                    >
                                                        {t('badge.recommended', 'Recommended')}
                                                    </Badge>
                                                )}
                                                {/* Activity tags */}
                                                {(() => {
                                                    const activities: string[] = [];
                                                    if (page.badge === 'custom') activities.push(t('tag.customPage'));
                                                    if (page.hasCustomBody) activities.push(t('tag.addedText'));
                                                    if (!page.hasCustomBody && !page.hasSelectableTexts) activities.push(t('tag.noText'));
                                                    if (page.hasReceipt && page.receiptTotal == null) activities.push(t('tag.receipt'));
                                                    if (page.hasNote) activities.push(t('tag.notes'));
                                                    if (page.hasDocuments) activities.push(t('tag.documents'));
                                                    if (page.hasLinks) activities.push(t('tag.links'));
                                                    if (page.hasImage) activities.push(t('tag.image'));
                                                    if (page.hasEmploymentTypeRestriction && !page.employmentTypeNames?.length) activities.push(t('tag.employmentType'));
                                                    if (page.hasDepartmentRestriction) activities.push(t('tag.department'));
                                                    return activities.length > 0 ? (
                                                        <span className="text-xs italic text-gray-400 flex-shrink-0 whitespace-nowrap">
                                                            ({activities.join(', ')})
                                                        </span>
                                                    ) : null;
                                                })()}
                                                {/* How many of the page's employees have confirmed reading it; opens the list. */}
                                                {page.hasReceipt && page.receiptTotal != null && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); setReceiptsPage({ id: page.id, title: page.title }); }}
                                                        className="text-xs flex-shrink-0 whitespace-nowrap rounded-[6px] border border-[#c8d8d3] bg-white px-2 py-0.5 text-[#1a5948] hover:bg-[#f0f7f4]"
                                                        title={t('receipts.open')}
                                                    >
                                                        {t('receipts.tag', { signed: page.receiptSigned ?? 0, total: page.receiptTotal })}
                                                    </button>
                                                )}
                                                {isExpanded && (
                                                    <span className="text-xs text-gray-400 italic flex-shrink-0">{t('pages.noTextDraft')}</span>
                                                )}
                                            </div>

                                            {/* Status Badge */}
                                            <div className="flex-shrink-0 flex items-center gap-2">
                                                <span className={`h-2.5 w-2.5 rounded-full flex-shrink-0 ${
                                                    status === 'ready' ? 'bg-[#10b981]' :
                                                    status === 'not_ready' ? 'bg-[#f59e0b]' :
                                                    status === 'opted_out' ? 'bg-[#ef4444]' : 'bg-gray-300'
                                                }`} />
                                                {page.isPublished
                                                    ? <Badge className="bg-[#d4f4e6] text-[#1a5948] border-0 rounded-[6px] px-3 py-1 text-xs font-medium">{t('publish.published')}</Badge>
                                                    : getStatusBadge(status)
                                                }
                                            </div>

                                            {/* Action Buttons */}
                                            <div className="flex items-center gap-2 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <div
                                                    title={!canEditHandbook ? t('pages.adminOnlyEdit') : undefined}
                                                    className={!canEditHandbook ? 'cursor-not-allowed' : undefined}
                                                >
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => canEditHandbook && setExpandedPageId(isExpanded ? null : page.id)}
                                                        disabled={!canEditHandbook}
                                                        className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-4 py-1.5 h-auto text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                                                    >
                                                        {t('pages.edit')}
                                                    </Button>
                                                </div>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => openSneakPeek(page.id, page.title)}
                                                    className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-4 py-1.5 h-auto text-sm"
                                                >
                                                    {t('pages.sneakPeek')}
                                                </Button>
                                                {/* Not on phones: the row has no room left there; the editor has the same button. */}
                                                {canEditHandbook && (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        title={t('qr.button')}
                                                        aria-label={t('qr.iconLabel', { title: page.title })}
                                                        onClick={() => setQrPage({ id: page.id, title: page.title, published: !!page.isPublished })}
                                                        className="hidden sm:inline-flex border-[#e5e7eb] text-[#1a5948] hover:bg-[#f0faf6] rounded-[8px] px-2.5 py-1.5 h-auto"
                                                    >
                                                        <QrCode className="h-4 w-4" />
                                                    </Button>
                                                )}
                                                {/* Only the company's own pages can be deleted; CompanyFlow pages are opted out instead. */}
                                                {canEditHandbook && page.isDeletable !== false && (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        title={t('pages.deletePage')}
                                                        aria-label={`${t('pages.deletePage')}: ${page.title}`}
                                                        onClick={() => {
                                                            setPendingDelete({ ids: [page.id], names: [page.title] });
                                                            setDeleteConfirmOpen(true);
                                                        }}
                                                        className="border-[#fca5a5] text-[#b91c1c] bg-[#fef2f2] hover:bg-[#fee2e2] rounded-[8px] px-2.5 py-1.5 h-auto"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Expanded Editor Section */}
                                        {isExpanded && canEditHandbook && (
                                            <div className="border-t border-[#e5e7eb] p-6 bg-[#f9fafb]">
                                                <HandbookPageEditor
                                                    pageId={page.id}
                                                    lang={lang}
                                                    onSave={async () => {
                                                        // The editor saves "Inkluder i håndbog" itself, which replaces an unsaved tick.
                                                        setPendingInclusion((prev) => {
                                                            if (!prev.has(page.id)) return prev;
                                                            const next = new Map(prev);
                                                            next.delete(page.id);
                                                            return next;
                                                        });
                                                        await refreshHandbookTree();
                                                        setExpandedPageId(null);
                                                    }}
                                                    onCancel={() => setExpandedPageId(null)}
                                                />
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {/* Empty State */}
                            {filteredPages.length === 0 && (
                                <div className="text-center py-12 text-gray-400">
                                    {t('pages.noPagesInChapter')}
                                </div>
                            )}

                            {/* Add / Delete Page Actions */}
                            <div className="flex justify-end pt-2 gap-2">
                                {(() => {
                                    const activeChapter = chapters.find((ch) => ch.id === activeChapterId);
                                    // Own themes and CompanyFlow themes alike; the edit page explains if a theme can't be renamed.
                                    return activeChapter && canEditHandbook ? (
                                        <Button
                                            variant="outline"
                                            onClick={() => navigate(handbookRoutes.editThemeOf(activeChapter.id, extraBid))}
                                            className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-4 py-2 h-auto text-sm bg-white"
                                        >
                                            {t('pages.editTheme')}
                                        </Button>
                                    ) : null;
                                })()}
                                {(() => {
                                    const activeChapter = chapters.find((ch) => ch.id === activeChapterId);
                                    return activeChapter?.isDeletable && canEditHandbook ? (
                                        <Button
                                            variant="outline"
                                            onClick={() => {
                                                setPendingDeleteTheme({ id: activeChapter.id, name: activeChapter.title });
                                                setDeleteThemeConfirmOpen(true);
                                            }}
                                            className="border-[#fca5a5] text-[#b91c1c] rounded-[8px] px-4 py-2 h-auto text-sm bg-[#fef2f2] hover:bg-[#fee2e2]"
                                        >
                                            {t('pages.deleteTheme')}
                                        </Button>
                                    ) : null;
                                })()}
                                <Button
                                    className="rounded-[8px] px-6 py-2 h-auto text-sm"
                                    style={{ backgroundColor: 'var(--cf-primary-btn, #3d997d)', color: 'var(--cf-primary-btn-text, #ffffff)' }}
                                    onClick={handleAddPage}
                                    disabled={!canEditHandbook}
                                >
                                    {t('pages.addPage')}
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right Sidebar */}
                <div className="space-y-4">
                    {/* Your Progress */}
                    <Card className="bg-white border border-[#e5e7eb] rounded-[8px]">
                        <CardContent className="pt-6">
                            <h3 className="text-base font-bold text-[#0d0e0e] mb-4">{t('pages.yourProgress')}</h3>
                            <div className="space-y-3">
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-gray-600">{t('pages.pagesSelected')}</span>
                                    <span className="font-bold text-[#0d0e0e]">{progressStats.selected}</span>
                                </div>
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-gray-600">{t('status.ready')}</span>
                                    <span className="font-bold text-[#0d0e0e]">{progressStats.ready}</span>
                                </div>
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-gray-600">{t('status.notReady')}</span>
                                    <span className="font-bold text-[#0d0e0e]">{progressStats.notReady}</span>
                                </div>
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-gray-600">{t('status.optedOut')}</span>
                                    <span className="font-bold text-[#0d0e0e]">{progressStats.optedOut}</span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Bulk Actions */}
                    <Card className="bg-white border border-[#e5e7eb] rounded-[8px]">
                        <CardContent className="pt-6">
                            <h3 className="text-base font-bold text-[#0d0e0e] mb-4">{t('pages.bulkActions')}</h3>
                            <div className="space-y-2">
                                <Button
                                    variant="outline"
                                    className="w-full border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] text-sm justify-start h-9"
                                    onClick={() => handleBulkAction('mark_ready')}
                                    disabled={!canEditHandbook || isBulkUpdating}
                                >
                                    {t('pages.markReady')}
                                </Button>
                                <Button
                                    variant="outline"
                                    className="w-full border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] text-sm justify-start h-9"
                                    onClick={() => handleBulkAction('mark_not_ready')}
                                    disabled={!canEditHandbook || isBulkUpdating}
                                >
                                    {t('pages.markNotReady')}
                                </Button>
                                <Button
                                    variant="outline"
                                    className="w-full border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] text-sm justify-start h-9"
                                    onClick={() => handleBulkAction('opt_out')}
                                    disabled={!canEditHandbook || isBulkUpdating}
                                >
                                    {t('pages.optOut')}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Remember */}
                    <Card className="bg-white border border-[#e5e7eb] rounded-[8px]">
                        <CardContent className="pt-6 space-y-4">
                            <div>
                                <p className="text-sm font-bold text-[#0d0e0e] mb-2">{t('pages.remember')}</p>
                                <p className="text-sm text-gray-600">
                                    {t('pages.rememberDesc')}
                                </p>
                            </div>
                            <div className="border-t border-gray-200 pt-4">
                                <p className="text-sm font-medium text-[#0d0e0e] mb-3">{t('pages.readyToShare')}</p>
                                <div className="flex flex-col gap-2">
                                    <Button
                                        size="sm"
                                        onClick={handlePublishHandbook}
                                        disabled={!canEditHandbook || isBulkUpdating}
                                        className="w-full rounded-[8px] h-9"
                                        style={{ backgroundColor: 'var(--cf-primary-btn, #3d997d)', color: 'var(--cf-primary-btn-text, #ffffff)' }}
                                    >
                                        {t('pages.publishHandbook')}
                                    </Button>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Tip Banner */}
            <div className="mt-6 bg-[#fffbf0] border-l-4 border-[#f59e0b] rounded-[8px] p-4">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <p className="font-bold text-sm mb-1">{t('pages.tip')}</p>
                        <p className="text-sm text-[#0d0e0e]">
                            {t('pages.tipDesc')}
                        </p>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-4 py-2 h-auto text-sm whitespace-nowrap"
                    >
                        {t('pages.openSettings')}
                    </Button>
                </div>
            </div>

            {/* Sneak Peek Modal for single pages (from list) */}
            {sneakPeekPage && (
                <SneakPeekModal
                    isOpen={sneakPeekOpen}
                    onClose={() => setSneakPeekOpen(false)}
                    onEditPage={() => {
                        setSneakPeekOpen(false);
                        navigate(handbookRoutes.editPageOf(sneakPeekPage.id, extraBid));
                    }}
                    pageId={sneakPeekPage.id}
                    pageTitle={sneakPeekPage.title}
                    lang={lang}
                    canEdit={canEditHandbook}
                    canViewNotes={canViewAllPages}
                    handbookBid={handbookBid}
                />
            )}

            {receiptsPage && (
                <PageReceiptsDialog
                    open
                    onClose={() => setReceiptsPage(null)}
                    pageId={receiptsPage.id}
                    pageTitle={receiptsPage.title}
                />
            )}
            {qrPage && (
                <PageQrDialog
                    open
                    onClose={() => setQrPage(null)}
                    pageId={qrPage.id}
                    pageTitle={qrPage.title}
                    handbookBid={handbookBid}
                    // An extra handbook's pages are only seen once that handbook is published too.
                    visibleToEmployees={qrPage.published
                        && (extraBid == null || !!books?.extras.find((b) => b.bid === extraBid)?.isPublished)}
                />
            )}

            {/* Preview Handbook Modal – shows all ready pages across chapters */}
            <PreviewHandbookModal
                isOpen={previewModalOpen}
                onClose={() => setPreviewModalOpen(false)}
                tree={handbookTree}
                selectedPageIds={previewPageIds}
                bookBid={extraBid}
            />

            {/* Add Page Modal */}
            <AddPageModal
                isOpen={isAddPageModalOpen}
                onClose={() => setIsAddPageModalOpen(false)}
                chapters={chapters}
                defaultChapterId={activeChapterId || undefined}
                bookBid={extraBid}
                onSuccess={(newPageId: number) => {
                    // Navigate to the edit page for the newly created page
                    navigate(handbookRoutes.editPageOf(newPageId, extraBid));
                }}
            />

            {/* Delete confirmation modal */}
            <Dialog
                open={deleteConfirmOpen}
                onOpenChange={(open) => {
                    if (!open) setPendingDelete(null);
                    setDeleteConfirmOpen(open);
                }}
            >
                <DialogContent className="max-w-md border-[#e5efea] rounded-[16px]">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-[#0d0e0e]">
                            <AlertTriangle className="h-5 w-5 text-[#b91c1c]" />
                            {t('pages.deleteTitle')}
                        </DialogTitle>
                    </DialogHeader>
                    <div className="py-4">
                        {pendingDelete && (
                            <>
                                <p className="text-sm text-[#374151] mb-3">
                                    {t('pages.deleteConfirm', { count: pendingDelete.ids.length })}
                                </p>
                                <ul className="list-disc list-inside text-sm text-[#374151] space-y-1">
                                    {pendingDelete.names.map((name) => (
                                        <li key={name}>{name}</li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button
                            variant="outline"
                            onClick={() => setDeleteConfirmOpen(false)}
                            className="rounded-[8px]"
                        >
                            {t('common:cancel')}
                        </Button>
                        <Button
                            className="rounded-[8px] bg-[#b91c1c] hover:bg-[#991b1b] text-white"
                            disabled={!pendingDelete}
                            onClick={async () => {
                                if (!pendingDelete) return;
                                setDeleteConfirmOpen(false);
                                try {
                                    for (const id of pendingDelete.ids) {
                                        await handbookApi.deletePage(id);
                                    }
                                    toast.success(
                                        pendingDelete.ids.length === 1
                                            ? t('pages.pageDeleted')
                                            : t('pages.pagesDeleted', { count: pendingDelete.ids.length })
                                    );
                                    setFocusedPageId((current) =>
                                        current && pendingDelete.ids.includes(current)
                                            ? null
                                            : current
                                    );
                                    await refreshHandbookTree();
                                } catch (err: any) {
                                    const apiError = err?.response?.data?.error;
                                    const message =
                                        typeof apiError?.message === 'string' &&
                                            apiError.message.trim()
                                            ? apiError.message.trim()
                                            : err?.message ||
                                            t('pages.failedToDelete');
                                    toast.error(message);
                                }
                                setPendingDelete(null);
                            }}
                        >
                            {t('common:delete')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete theme confirmation modal */}
            <Dialog
                open={deleteThemeConfirmOpen}
                onOpenChange={(open) => {
                    if (!open) setPendingDeleteTheme(null);
                    setDeleteThemeConfirmOpen(open);
                }}
            >
                <DialogContent className="max-w-md border-[#e5efea] rounded-[16px]">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-[#0d0e0e]">
                            <AlertTriangle className="h-5 w-5 text-[#b91c1c]" />
                            {t('pages.deleteThemeTitle')}
                        </DialogTitle>
                    </DialogHeader>
                    <div className="py-4">
                        {pendingDeleteTheme && (
                            <p className="text-sm text-[#374151]">
                                {t('pages.deleteThemeConfirm', { name: pendingDeleteTheme.name })}
                            </p>
                        )}
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button
                            variant="outline"
                            onClick={() => setDeleteThemeConfirmOpen(false)}
                            className="rounded-[8px]"
                        >
                            {t('common:cancel')}
                        </Button>
                        <Button
                            className="rounded-[8px] bg-[#b91c1c] hover:bg-[#991b1b] text-white"
                            disabled={!pendingDeleteTheme}
                            onClick={async () => {
                                if (!pendingDeleteTheme) return;
                                setDeleteThemeConfirmOpen(false);
                                try {
                                    await handbookApi.deleteChapter(pendingDeleteTheme.id);
                                    toast.success(t('pages.themeDeleted'));
                                    setActiveChapterId(null);
                                    setFocusedPageId(null);
                                    await refreshHandbookTree();
                                } catch (err: any) {
                                    const apiError = err?.response?.data?.error;
                                    const message =
                                        typeof apiError?.message === 'string' &&
                                            apiError.message.trim()
                                            ? apiError.message.trim()
                                            : err?.message ||
                                            t('pages.failedToDeleteTheme');
                                    toast.error(message);
                                }
                                setPendingDeleteTheme(null);
                            }}
                        >
                            {t('common:delete')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </PageShell>
    );
};
