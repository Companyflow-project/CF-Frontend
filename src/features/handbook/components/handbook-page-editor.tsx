import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import {
    ChevronDown,
    Upload,
    Plus,
    Trash2,
    Loader2,
    Eye,
    EyeOff,
    QrCode,
} from 'lucide-react';
import { toast } from 'sonner';
import { handbookApi } from '../api';
import { PageQrDialog } from './page-qr-dialog';
import { useEmployees } from '@/features/employees/hooks';
import { useAuth } from '@/context/auth-context';
import type { HandbookPageDetail, UpdatePagePayload } from '@/types/models';
import { resolveBackendUrl } from '@/lib/utils';
import { employmentTypesApi, type EmploymentType } from '@/features/employment-types/api';
import { departmentsApi, type Department } from '@/features/departments/api';

interface HandbookPageEditorProps {
    pageId?: number;
    lang?: string;
    onSave?: () => void;
    onCancel?: () => void;
}

interface LinkItem {
    uri: string;
    title: string;
}

interface DocumentItem {
    id: number;
    url?: string | null;
    name: string;
    description: string | null;
}

export const HandbookPageEditor: React.FC<HandbookPageEditorProps> = ({
    pageId,
    lang = 'da',
    onSave,
    onCancel,
}) => {
    const { t } = useTranslation('handbook');
    // Auth and employees
    const { user } = useAuth();
    const { data: employees, loading: employeesLoading } = useEmployees();

    // Loading state
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Page data from API
    const [pageDetail, setPageDetail] = useState<HandbookPageDetail | null>(null);

    // Form fields
    const [heading, setHeading] = useState('');
    const [customText, setCustomText] = useState('');
    const [mode, setMode] = useState<'company' | 'edit-premade' | 'custom'>('company');
    const [showReference, setShowReference] = useState(false);
    const [notes, setNotes] = useState('');
    const [imageId, setImageId] = useState<number | null>(null);
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [imageName, setImageName] = useState<string | null>(null);
    const [imagePlacement, setImagePlacement] = useState<string | null>(null);
    const [documents, setDocuments] = useState<DocumentItem[]>([]);
    const [links, setLinks] = useState<LinkItem[]>([]);
    const [owners, setOwners] = useState<number[]>([]);
    // Only the company's administrators can be responsible for a page. Someone already chosen
    // stays listed, so they can be unticked.
    const ownerCandidates = (employees ?? []).filter(
        (e) => e.isBusinessAdmin || owners.includes(parseInt(e.id, 10)),
    );
    const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());

    // Other settings
    const [askForReceipt, setAskForReceipt] = useState(false);
    const [isReady, setIsReady] = useState(false);
    const [includeInHandbook, setIncludeInHandbook] = useState(false);
    const [notifyEmployees, setNotifyEmployees] = useState(false);
    const [qrOpen, setQrOpen] = useState(false);

    // Visibility filtering
    const [employmentTypeIds, setEmploymentTypeIds] = useState<number[]>([]);
    const [departmentIds, setDepartmentIds] = useState<number[]>([]);
    const [availableEmploymentTypes, setAvailableEmploymentTypes] = useState<EmploymentType[]>([]);
    const [availableDepartments, setAvailableDepartments] = useState<Department[]>([]);

    // Local upload state
    const [uploadingImage, setUploadingImage] = useState(false);
    const [uploadingDocuments, setUploadingDocuments] = useState(false);

    // CompanyFlow's picture for this text, shown to readers when the page has no own picture.
    const standardPictureUrl = pageDetail?.standardPicture?.url
        ? resolveBackendUrl(pageDetail.standardPicture.url) || null
        : null;

    // Load page data on mount
    useEffect(() => {
        if (!pageId) return;

        const loadPage = async () => {
            try {
                setLoading(true);
                setError(null);
                const data = await handbookApi.getPageDetail(pageId, lang);
                if (data) {
                    setPageDetail(data);
                    setHeading(data.title || '');
                    if (data.sourceMode === 'own') {
                        setMode(data.versions?.premade ? 'edit-premade' : 'custom');
                    } else {
                        setMode('company');
                    }
                    const contentHtml = await handbookApi.getHandbookContent(pageId, lang);
                    setCustomText(contentHtml || data.versions?.custom || data.content || '');
                    setNotes(data.internalNote || '');

                    const firstPicture = data.pictures && data.pictures.length > 0 ? data.pictures[0] : undefined;
                    if (firstPicture) {
                        setImageId(firstPicture.id ?? data.imageId ?? null);
                        setImageUrl(resolveBackendUrl(firstPicture.url) || null);
                        setImageName(firstPicture.name || null);
                    } else {
                        setImageId(data.imageId ?? null);
                        setImageUrl(null);
                        setImageName(null);
                    }
                    setImagePlacement(data.imagePlacement === 'none' ? null : data.imagePlacement);
                    setOwners(data.owners || []);
                    setDocuments(
                        (data.documents || []).map((d) => {
                            const docId = (d as { id?: number; fid?: number }).id ?? (d as { fid?: number }).fid;
                            return {
                                id: typeof docId === 'number' ? docId : 0,
                                url: (d as any).url ?? null,
                                name: d.name,
                                description: d.description ?? null,
                            };
                        })
                    );
                    setLinks(
                        (data.links || []).map((l) => ({
                            uri: l.uri || l.url || '',
                            title: l.title || '',
                        }))
                    );

                    if (data.settings) {
                        setAskForReceipt(!!data.settings.askForReceipt);
                        setIsReady(!!data.settings.isReady);
                        setIncludeInHandbook(!!data.settings.includeInHandbook);
                        setNotifyEmployees(!!data.settings.notifyEmployees);
                    } else {
                        setAskForReceipt(false);
                        setIsReady(false);
                        setIncludeInHandbook(false);
                        setNotifyEmployees(false);
                    }

                    setEmploymentTypeIds(data.employmentTypeIds || []);
                    setDepartmentIds(data.departmentIds || []);
                }
            } catch (err: any) {
                console.error('Failed to load page:', err);
                setError(err.message || 'Failed to load page data');
            } finally {
                setLoading(false);
            }
        };

        loadPage();
    }, [pageId, lang]);

    // Fetch available employment types and departments for the company
    useEffect(() => {
        if (!user?.companyId) return;
        const companyId = user.companyId;
        employmentTypesApi.getEmploymentTypes(companyId)
            .then(setAvailableEmploymentTypes)
            .catch(() => { /* ignore — section simply won't show options */ });
        departmentsApi.getDepartments(companyId)
            .then(setAvailableDepartments)
            .catch(() => { /* ignore */ });
    }, [user?.companyId]);

    const toggleSection = (section: string) => {
        const newExpanded = new Set(expandedSections);
        if (newExpanded.has(section)) {
            newExpanded.delete(section);
        } else {
            newExpanded.add(section);
        }
        setExpandedSections(newExpanded);
    };

    const isSectionExpanded = (section: string) => expandedSections.has(section);

    // Links helpers
    const addLink = () => setLinks([...links, { uri: '', title: '' }]);
    const removeLink = (index: number) => setLinks(links.filter((_, i) => i !== index));
    const updateLink = (index: number, field: keyof LinkItem, value: string) => {
        const updated = [...links];
        updated[index] = { ...updated[index], [field]: value };
        setLinks(updated);
    };

    // Documents helpers
    const removeDocument = (index: number) => setDocuments(documents.filter((_, i) => i !== index));
    const updateDocumentDescription = (index: number, description: string) => {
        const updated = [...documents];
        updated[index] = { ...updated[index], description };
        setDocuments(updated);
    };

    const uploadImageFile = async (file: File) => {
        try {
            setUploadingImage(true);
            const uploaded = await handbookApi.uploadFile(file);
            setImageId(uploaded.id);
            setImageUrl(resolveBackendUrl(uploaded.url) || null);
            setImageName(uploaded.name ?? file.name);
        } catch (err: any) {
            console.error('Failed to upload image:', err);
            toast.error(err.message || 'Failed to upload image. Please try again.');
        } finally {
            setUploadingImage(false);
        }
    };

    const handleImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        void uploadImageFile(file);
    };

    const uploadDocumentFiles = async (files: File[]) => {
        if (!files.length) return;
        try {
            setUploadingDocuments(true);
            const uploadedItems = await Promise.all(
                files.map(async (file) => {
                    const uploaded = await handbookApi.uploadFile(file);
                    return {
                        id: uploaded.id,
                        name: uploaded.name || file.name,
                        description: null as string | null,
                    };
                })
            );
            setDocuments((prev) => [...prev, ...uploadedItems]);
        } catch (err: any) {
            console.error('Failed to upload documents:', err);
            toast.error(err.message || 'Failed to upload one or more documents. Please try again.');
        } finally {
            setUploadingDocuments(false);
        }
    };

    const handleDocumentFilesChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = event.target.files ? Array.from(event.target.files) : [];
        if (!files.length) return;
        void uploadDocumentFiles(files);
        // allow selecting the same file again
        event.target.value = '';
    };

    // Save handler
    const handleSave = useCallback(async () => {
        if (!pageId) return;

        try {
            setSaving(true);
            setError(null);

            const textMode: '0' | '1' | '2' = mode === 'company' ? '0' : mode === 'edit-premade' ? '1' : '2';
            const effectiveCustomText = textMode !== '0' ? customText : '';

            const payload: UpdatePagePayload = {
                title: heading,
                textMode,
                customText: effectiveCustomText,
                notes,
                imageId,
                // "None" must be saved when a standard picture exists — no placement means its default.
                imagePlacement: imagePlacement ?? (standardPictureUrl ? 'none' : null),
                documents: documents
                    .filter((d) => typeof d.id === 'number' && d.id > 0)
                    .map((d) => ({
                        id: d.id,
                        description: d.description ?? null,
                    })),
                links: links.map((l) => ({
                    uri: l.uri,
                    title: l.title,
                })),
                owners,
                settings: {
                    askForReceipt,
                    isReady,
                    includeInHandbook,
                    notifyEmployees,
                },
                employmentTypeIds,
                departmentIds,
            };

            const saved = (await handbookApi.updatePage(pageId, payload, lang)) as {
                notification?: { emailsSent: number; pagePublished: boolean; failed?: boolean } | null;
            };

            if (mode !== 'company') {
                await handbookApi.saveHandbookContent(pageId, customText, lang);
            }

            toast.success(t('editor.pageSaved'));
            // "Notify employees" is a one-off action: report what happened and untick it
            // so the next save does not email everyone again.
            const notification = saved?.notification;
            if (notifyEmployees && notification) {
                if (notification.failed) toast.error(t('editor.notifyFailed'));
                else if (!notification.pagePublished) toast.info(t('editor.notifyNotPublished'));
                else toast.success(t('editor.notifySent', { count: notification.emailsSent }));
                setNotifyEmployees(false);
            }
            onSave?.();
        } catch (err: any) {
            console.error('Failed to save page:', err);
            toast.error(err.message || t('editor.saveFailed'));
        } finally {
            setSaving(false);
        }
    }, [
        pageId,
        mode,
        customText,
        notes,
        imageId,
        imagePlacement,
        standardPictureUrl,
        documents,
        links,
        owners,
        askForReceipt,
        isReady,
        includeInHandbook,
        notifyEmployees,
        employmentTypeIds,
        departmentIds,
        onSave,
    ]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-12 text-gray-400">
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
                Loading page...
            </div>
        );
    }

    if (error && !pageDetail) {
        return (
            <div className="text-center py-12 text-red-500">{error}</div>
        );
    }

    // The CompanyFlow template text. A company's own page has none — its content is its own text.
    const premadeContent = pageDetail?.versions?.premade
        || (pageDetail?.sourceMode === 'own' ? '' : pageDetail?.content)
        || '';

    return (
        <div className="space-y-6">
            {/* Heading */}
            <div className="space-y-2">
                <Label className="text-sm font-medium text-[#0d0e0e]">{t('editor.heading')}</Label>
                <Input
                    value={heading}
                    onChange={(e) => setHeading(e.target.value)}
                    className="h-10 rounded-[10px] border border-[#c8d8d3] bg-white"
                />
            </div>

            {/* Text Mode Radio Group */}
            <div className="space-y-3">
                <Label className="text-sm font-medium text-[#0d0e0e]">{t('editor.textMode')}</Label>
                <RadioGroup
                    variant="card"
                    value={mode}
                    onValueChange={(value: string) => {
                        const newMode = value as 'company' | 'edit-premade' | 'custom';
                        if (newMode === mode) return;
                        if (newMode === 'company') {
                            setShowReference(false);
                            setMode('company');
                        } else if (newMode === 'edit-premade') {
                            setShowReference(false);
                            setCustomText(premadeContent);
                            setMode('edit-premade');
                        } else {
                            setCustomText('');
                            setMode('custom');
                        }
                    }}
                    className="flex flex-col gap-2"
                >
                    {premadeContent && (
                        <>
                            <RadioGroupItem value="company" id="mode-company" description={t('editor.modeCompanyFlowDesc')}>
                                {t('editor.modeCompanyFlow')}
                            </RadioGroupItem>
                            <RadioGroupItem value="edit-premade" id="mode-edit-premade" description={t('editor.modeEditPremadeDesc')}>
                                {t('editor.modeEditPremade')}
                            </RadioGroupItem>
                        </>
                    )}
                    <RadioGroupItem value="custom" id="mode-custom" description={t('editor.modeWriteOwnDesc')}>
                        {t('editor.modeWriteOwn')}
                    </RadioGroupItem>
                </RadioGroup>
            </div>

            {/* Template Reference (only in "Write your own" mode) */}
            {mode === 'custom' && premadeContent && (
                <div className="space-y-3">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowReference(!showReference)}
                        className="border-[#c8d8d3] text-[#1a5948] rounded-[8px] px-3 h-8 text-xs gap-2"
                    >
                        {showReference ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {showReference ? t('editor.hideTemplate') : t('editor.showTemplate')}
                    </Button>
                    {showReference && (
                        <div className="border-l-4 border-[#3d997d] bg-[#f0f9f6] p-4 rounded-r-[10px]">
                            <Label className="text-sm font-semibold text-[#1a5948] mb-3 block">
                                {t('editor.templateReadOnly')}
                            </Label>
                            <RichTextEditor
                                content={premadeContent}
                                onChange={() => {}}
                                isEditable={false}
                            />
                        </div>
                    )}
                </div>
            )}

            {/* Main Text Editor */}
            <div className="space-y-2">
                <Label className="text-sm font-medium text-[#0d0e0e]">
                    {mode === 'company' ? t('editor.textPreview') : t('editor.customText')}
                </Label>
                <RichTextEditor
                    content={mode === 'company' ? premadeContent : customText}
                    onChange={(html) => {
                        if (mode !== 'company') {
                            setCustomText(html);
                        }
                    }}
                    isEditable={mode !== 'company'}
                />
            </div>

            {/* Pictures Section */}
            <div className="border border-[#e5efea] rounded-[12px]">
                <button
                    type="button"
                    onClick={() => toggleSection('pictures')}
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                >
                    <span className="font-semibold text-[#0d0e0e]">{t('editor.pictures')}</span>
                    <ChevronDown
                        className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('pictures') ? 'rotate-180' : ''
                            }`}
                    />
                </button>
                {isSectionExpanded('pictures') && (
                    <div className="px-4 pb-4 space-y-3">
                        {!imageUrl && standardPictureUrl && (
                            <div className="flex items-start gap-3 rounded-[10px] border border-[#e5efea] p-3">
                                <img
                                    src={standardPictureUrl}
                                    alt={pageDetail?.standardPicture?.name || t('editor.standardPicture')}
                                    className="h-20 w-28 shrink-0 rounded-md object-cover"
                                />
                                <div>
                                    <p className="text-sm font-medium text-[#0d0e0e]">{t('editor.standardPicture')}</p>
                                    <p className="text-xs text-[#7b8a85]">{t('editor.standardPictureHint')}</p>
                                </div>
                            </div>
                        )}
                        <div className="border-2 border-dashed border-[#c8d8d3] rounded-[10px] p-6 text-center">
                            <label
                                htmlFor="handbook-page-image-upload"
                                className="flex flex-col items-center justify-center cursor-pointer"
                            >
                                <Upload className="h-8 w-8 text-[#7b8a85] mx-auto mb-2" />
                                <p className="text-sm text-[#7b8a85] mb-1">{t('editor.clickUploadImage')}</p>
                                <p className="text-xs text-[#7b8a85]">{t('editor.allowedImageTypes')}</p>
                                {uploadingImage && (
                                    <p className="text-xs text-[#4b5563] mt-2">{t('editor.uploadingImage')}</p>
                                )}
                                {!uploadingImage && imageUrl && (
                                    <div className="mt-3 flex flex-col items-center gap-2">
                                        <img
                                            src={imageUrl}
                                            alt={imageName || 'Uploaded image'}
                                            className="max-h-40 rounded-md object-contain"
                                        />
                                        {imageName && (
                                            <p className="text-xs text-[#4b5563]">
                                                {imageName}
                                            </p>
                                        )}
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setImageId(null);
                                                setImageUrl(null);
                                                setImageName(null);
                                                // Without an own picture the standard picture shows again.
                                                setImagePlacement(standardPictureUrl ? (imagePlacement ?? 'right') : null);
                                            }}
                                            className="text-red-500 hover:text-red-700 hover:bg-red-50 h-7 px-2 text-xs gap-1"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            {t('editor.removeImage')}
                                        </Button>
                                    </div>
                                )}
                            </label>
                            <input
                                id="handbook-page-image-upload"
                                type="file"
                                accept=".jpg,.jpeg,.png"
                                className="hidden"
                                onChange={handleImageFileChange}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label className="text-sm font-medium text-[#0d0e0e]">
                                {t('editor.imagePlacement')}
                            </Label>
                            <div className="flex items-center gap-3">
                                {(['before', 'left', 'right', 'after'] as const).map((placement) => (
                                    <label key={placement} className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="placement"
                                            value={placement}
                                            checked={imagePlacement === placement}
                                            onChange={() => setImagePlacement(placement)}
                                            className="text-[#3d997d]"
                                        />
                                        <span className="text-sm text-[#0d0e0e]">{t(`editor.placement${placement.charAt(0).toUpperCase() + placement.slice(1)}`)}</span>
                                    </label>
                                ))}
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="placement"
                                        value=""
                                        checked={imagePlacement === null}
                                        onChange={() => setImagePlacement(null)}
                                        className="text-[#3d997d]"
                                    />
                                    <span className="text-sm text-[#0d0e0e]">{t('editor.placementNone')}</span>
                                </label>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Documents Section */}
            <div className="border border-[#e5efea] rounded-[12px]">
                <button
                    type="button"
                    onClick={() => toggleSection('documents')}
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                >
                    <span className="font-semibold text-[#0d0e0e]">{t('editor.documents')}</span>
                    <ChevronDown
                        className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('documents') ? 'rotate-180' : ''
                            }`}
                    />
                </button>
                {isSectionExpanded('documents') && (
                    <div className="px-4 pb-4 space-y-3">
                        {documents.length > 0 && (
                            <div className="space-y-2">
                                {documents.map((doc, index) => (
                                    <div key={doc.id} className="flex items-center gap-3 p-3 bg-white border border-[#e5efea] rounded-[8px]">
                                        <span className="text-sm text-[#0d0e0e] flex-shrink-0 font-medium">{doc.name}</span>
                                        <Input
                                            value={doc.description || ''}
                                            onChange={(e) => updateDocumentDescription(index, e.target.value)}
                                            placeholder="Description (optional)"
                                            className="h-8 text-sm rounded-[6px] border-[#c8d8d3]"
                                        />
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => removeDocument(index)}
                                            className="text-red-500 hover:text-red-700 hover:bg-red-50 h-8 w-8 p-0 flex-shrink-0"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        )}
                        <div className="border-2 border-dashed border-[#c8d8d3] rounded-[10px] p-6 text-center">
                            <label
                                htmlFor="handbook-page-documents-upload"
                                className="flex flex-col items-center justify-center cursor-pointer"
                            >
                                <Upload className="h-8 w-8 text-[#7b8a85] mx-auto mb-2" />
                                <p className="text-sm text-[#7b8a85] mb-1">{t('editor.clickUploadFiles')}</p>
                                <p className="text-xs text-[#7b8a85]">
                                    {t('editor.allowedDocTypes')}
                                </p>
                                {uploadingDocuments && (
                                    <p className="text-xs text-[#4b5563] mt-2">{t('editor.uploadingDocuments')}</p>
                                )}
                            </label>
                            <input
                                id="handbook-page-documents-upload"
                                type="file"
                                multiple
                                className="hidden"
                                onChange={handleDocumentFilesChange}
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* Links Section */}
            <div className="border border-[#e5efea] rounded-[12px]">
                <button
                    type="button"
                    onClick={() => toggleSection('links')}
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                >
                    <span className="font-semibold text-[#0d0e0e]">{t('editor.links')}</span>
                    <ChevronDown
                        className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('links') ? 'rotate-180' : ''
                            }`}
                    />
                </button>
                {isSectionExpanded('links') && (
                    <div className="px-4 pb-4 space-y-3">
                        {links.map((link, index) => (
                            <div key={index} className="flex items-end gap-3">
                                <div className="flex-1 space-y-1">
                                    <Label className="text-xs font-medium text-[#7b8a85]">{t('editor.linkTitle')}</Label>
                                    <Input
                                        value={link.title}
                                        onChange={(e) => updateLink(index, 'title', e.target.value)}
                                        placeholder="Link title"
                                        className="h-9 rounded-[8px] border-[#c8d8d3] bg-white text-sm"
                                    />
                                </div>
                                <div className="flex-1 space-y-1">
                                    <Label className="text-xs font-medium text-[#7b8a85]">{t('editor.url')}</Label>
                                    <Input
                                        value={link.uri}
                                        onChange={(e) => updateLink(index, 'uri', e.target.value)}
                                        placeholder="https://..."
                                        className="h-9 rounded-[8px] border-[#c8d8d3] bg-white text-sm"
                                    />
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => removeLink(index)}
                                    className="text-red-500 hover:text-red-700 hover:bg-red-50 h-9 w-9 p-0 flex-shrink-0"
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                        ))}
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={addLink}
                            className="border-[#c8d8d3] text-[#1a5948] rounded-[8px] px-3 h-8 text-xs gap-1"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {t('editor.addLink')}
                        </Button>
                        <p className="text-sm text-[#7b8a85]">
                            <span className="font-semibold">Note:</span> Add https:// in front of your website link.
                        </p>
                    </div>
                )}
            </div>

            {/* Others Section */}
            <div className="border border-[#e5efea] rounded-[12px]">
                <button
                    type="button"
                    onClick={() => toggleSection('others')}
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                >
                    <span className="font-semibold text-[#0d0e0e]">{t('editor.others')}</span>
                    <ChevronDown
                        className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('others') ? 'rotate-180' : ''
                            }`}
                    />
                </button>
                {isSectionExpanded('others') && (
                    <div className="px-4 pb-4 space-y-3">
                        <label className="flex items-start gap-2 cursor-pointer">
                            <Checkbox
                                checked={askForReceipt}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    setAskForReceipt(e.target.checked)
                                }
                                className="rounded-[4px] border-[#3d997d] h-4 w-4 mt-0.5"
                            />
                            <span className="text-sm text-[#0d0e0e]">
                                {t('editor.askForReceipt')}{' '}
                                <span className="text-[#7b8a85]">
                                    ({t('editor.askForReceiptDesc')})
                                </span>
                            </span>
                        </label>

                        <label className="flex items-start gap-2 cursor-pointer">
                            <Checkbox
                                checked={isReady}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                    const next = e.target.checked;
                                    setIsReady(next);
                                    if (!next) {
                                        setIncludeInHandbook(false);
                                    }
                                }}
                                className="rounded-[4px] border-[#3d997d] h-4 w-4 mt-0.5"
                            />
                            <span className="text-sm text-[#0d0e0e]">
                                {t('editor.isReady')}{' '}
                                <span className="text-[#7b8a85]">
                                    ({t('editor.isReadyDesc')})
                                </span>
                            </span>
                        </label>

                        <label className="flex items-start gap-2 cursor-pointer">
                            <Checkbox
                                checked={includeInHandbook}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    setIncludeInHandbook(e.target.checked)
                                }
                                disabled={!isReady}
                                className="rounded-[4px] border-[#3d997d] h-4 w-4 mt-0.5 disabled:opacity-50"
                            />
                            <span className="text-sm text-[#0d0e0e]">
                                {t('editor.includeInHandbook')}{' '}
                                <span className="text-[#7b8a85]">
                                    ({t('editor.includeInHandbookDesc')})
                                </span>
                            </span>
                        </label>

                        <label className="flex items-start gap-2 cursor-pointer">
                            <Checkbox
                                checked={notifyEmployees}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    setNotifyEmployees(e.target.checked)
                                }
                                className="rounded-[4px] border-[#3d997d] h-4 w-4 mt-0.5"
                            />
                            <span className="text-sm text-[#0d0e0e]">
                                {t('editor.notifyEmployees')}{' '}
                                <span className="text-[#7b8a85]">
                                    ({t('editor.notifyEmployeesDesc')})
                                </span>
                            </span>
                        </label>

                        {pageId ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setQrOpen(true)}
                                    className="border-[#cde9dc] text-[#1a5948] hover:bg-[#f0faf6]"
                                >
                                    <QrCode className="h-4 w-4 mr-1.5" />
                                    {t('qr.button')}
                                </Button>
                                <span className="text-sm text-[#7b8a85]">({t('qr.buttonDesc')})</span>
                            </div>
                        ) : null}
                    </div>
                )}
            </div>
            {pageId ? (
                <PageQrDialog
                    open={qrOpen}
                    onClose={() => setQrOpen(false)}
                    pageId={pageId}
                    pageTitle={heading || pageDetail?.title || ''}
                    visibleToEmployees={pageDetail?.settings?.isReady ?? true}
                />
            ) : null}

            {/* Responsible Section */}
            <div className="border border-[#e5efea] rounded-[12px]">
                <button
                    type="button"
                    onClick={() => toggleSection('responsible')}
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                >
                    <span className="font-semibold text-[#0d0e0e]">{t('editor.responsible')}</span>
                    <ChevronDown
                        className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('responsible') ? 'rotate-180' : ''
                            }`}
                    />
                </button>
                {isSectionExpanded('responsible') && (
                    <div className="px-4 pb-4 space-y-3">
                        <div className="space-y-2">
                            <Label className="text-sm font-medium text-[#0d0e0e]">{t('editor.owner')}</Label>
                            {employeesLoading ? (
                                <div className="flex items-center gap-2 text-sm text-[#7b8a85] py-2">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    {t('editor.loadingEmployees')}
                                </div>
                            ) : ownerCandidates.length > 0 ? (
                                <div className="space-y-2">
                                    {ownerCandidates.map((employee) => {
                                        const employeeId = parseInt(employee.id, 10);
                                        const isCurrentUser = user?.id === employee.accountId;
                                        const isSelected = owners.includes(employeeId);

                                        return (
                                            <label
                                                key={employee.id}
                                                className="flex items-center gap-2 cursor-pointer"
                                            >
                                                <Checkbox
                                                    checked={isSelected}
                                                    onChange={() => {
                                                        if (isSelected) {
                                                            setOwners(owners.filter((id) => id !== employeeId));
                                                        } else {
                                                            setOwners([...owners, employeeId]);
                                                        }
                                                    }}
                                                    className="rounded-[4px] border-[#3d997d] h-4 w-4"
                                                />
                                                <span className="text-sm text-[#0d0e0e]">
                                                    {employee.name}
                                                    {isCurrentUser && (
                                                        <span className="text-[#7b8a85]"> (You)</span>
                                                    )}
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="text-sm text-[#7b8a85] py-2">
                                    No employees found in your company.
                                </p>
                            )}
                        </div>
                        <p className="text-sm text-[#7b8a85]">
                            <span className="font-semibold">Note:</span> {t('editor.responsibleNote')}
                        </p>
                    </div>
                )}
            </div>

            {/* Notes Section */}
            <div className="border border-[#e5efea] rounded-[12px]">
                <button
                    type="button"
                    onClick={() => toggleSection('notes')}
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                >
                    <span className="font-semibold text-[#0d0e0e]">{t('editor.notes')}</span>
                    <ChevronDown
                        className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('notes') ? 'rotate-180' : ''
                            }`}
                    />
                </button>
                {isSectionExpanded('notes') && (
                    <div className="px-4 pb-4 space-y-3">
                        <Textarea
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Add your internal notes here"
                            rows={4}
                            className="rounded-[10px] border border-[#c8d8d3] bg-white resize-none"
                        />
                        <p className="text-sm text-[#7b8a85]">
                            <span className="font-semibold">Note:</span> {t('editor.notesHelper')}
                        </p>
                    </div>
                )}
            </div>

            {/* Visibility (Employment Types & Departments) */}
            {(availableEmploymentTypes.length > 0 || availableDepartments.length > 0) && (
                <div className="border border-[#e5efea] rounded-[12px]">
                    <button
                        type="button"
                        onClick={() => toggleSection('visibility')}
                        className="w-full flex items-center justify-between p-4 text-left hover:bg-[#f6fbf9] transition-colors"
                    >
                        <span className="font-semibold text-[#0d0e0e]">
                            {t('editor.visibility')}
                            {(employmentTypeIds.length > 0 || departmentIds.length > 0) && (
                                <span className="ml-2 text-xs font-normal text-[#7b8a85]">
                                    ({t('editor.visibilitySelected', { count: employmentTypeIds.length + departmentIds.length })})
                                </span>
                            )}
                        </span>
                        <ChevronDown
                            className={`h-4 w-4 text-[#7b8a85] transition-transform ${isSectionExpanded('visibility') ? 'rotate-180' : ''}`}
                        />
                    </button>
                    {isSectionExpanded('visibility') && (
                        <div className="px-4 pb-4 space-y-4">
                            <p className="text-sm text-[#7b8a85]">
                                {t('editor.visibilityDesc')}
                            </p>

                            {availableEmploymentTypes.length > 0 && (
                                <div className="space-y-2">
                                    <Label className="text-sm font-medium text-[#0d0e0e]">{t('editor.employmentTypes')}</Label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {availableEmploymentTypes.map((et) => (
                                            <label key={et.id} className="flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-[#f6fbf9]">
                                                <Checkbox
                                                    checked={employmentTypeIds.includes(et.id)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setEmploymentTypeIds((prev) => [...prev, et.id]);
                                                        } else {
                                                            setEmploymentTypeIds((prev) => prev.filter((id) => id !== et.id));
                                                        }
                                                    }}
                                                />
                                                <span className="text-sm text-[#0d0e0e]">{et.name}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {availableDepartments.length > 0 && (
                                <div className="space-y-2">
                                    <Label className="text-sm font-medium text-[#0d0e0e]">{t('editor.departments')}</Label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {availableDepartments.map((dept) => (
                                            <label key={dept.id} className="flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-[#f6fbf9]">
                                                <Checkbox
                                                    checked={departmentIds.includes(dept.id)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setDepartmentIds((prev) => [...prev, dept.id]);
                                                        } else {
                                                            setDepartmentIds((prev) => prev.filter((id) => id !== dept.id));
                                                        }
                                                    }}
                                                />
                                                <span className="text-sm text-[#0d0e0e]">{dept.name}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-2">
                {onCancel && (
                    <Button
                        type="button"
                        variant="outline"
                        onClick={onCancel}
                        disabled={saving}
                        className="border-[#e5e7eb] text-[#0d0e0e] rounded-[8px] px-6 py-2 h-auto text-sm"
                    >
                        {t('editor.cancel')}
                    </Button>
                )}
                <Button
                    type="button"
                    onClick={handleSave}
                    disabled={saving || !pageId}
                    className="rounded-[8px] px-6 py-2 h-auto text-sm"
                    style={{ backgroundColor: 'var(--cf-primary-btn, #3d997d)', color: 'var(--cf-primary-btn-text, #ffffff)' }}
                >
                    {saving ? (
                        <>
                            <Loader2 className="h-4 w-4 animate-spin mr-2" />
                            {t('editor.saving')}
                        </>
                    ) : (
                        t('editor.savePage')
                    )}
                </Button>
            </div>
        </div>
    );
};
