import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Circle, Loader2 } from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { handbookApi, type PageReceipts } from '../api';

interface PageReceiptsDialogProps {
    open: boolean;
    onClose: () => void;
    pageId: number;
    pageTitle: string;
}

/** Who has confirmed reading a page ("Jeg har læst dette"), and who hasn't yet. */
export const PageReceiptsDialog: React.FC<PageReceiptsDialogProps> = ({ open, onClose, pageId, pageTitle }) => {
    const { t, i18n } = useTranslation('handbook');
    const [data, setData] = useState<PageReceipts | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        setData(null);
        setFailed(false);
        handbookApi.getPageReceipts(pageId)
            .then((d) => { if (!cancelled) setData(d); })
            .catch(() => { if (!cancelled) setFailed(true); });
        return () => { cancelled = true; };
    }, [open, pageId]);

    const formatDate = (unix: number) =>
        new Date(unix * 1000).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'da-DK', {
            day: 'numeric', month: 'short', year: 'numeric',
        });

    return (
        <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('receipts.title', { title: pageTitle })}</DialogTitle>
                    <DialogDescription>
                        {data
                            ? t('receipts.summary', { signed: data.signed, total: data.total })
                            : t('receipts.help')}
                    </DialogDescription>
                </DialogHeader>
                {failed ? (
                    <p className="text-sm text-red-600">{t('receipts.failed')}</p>
                ) : !data ? (
                    <div className="flex items-center gap-2 text-sm text-[#7b8a85] py-4">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t('receipts.loading')}
                    </div>
                ) : data.employees.length === 0 ? (
                    <p className="text-sm text-[#7b8a85]">{t('receipts.none')}</p>
                ) : (
                    <ul className="max-h-[50vh] overflow-y-auto divide-y divide-[#e5ece9]">
                        {data.employees.map((e) => (
                            <li key={e.uid} className="flex items-center justify-between gap-3 py-2 text-sm">
                                <span className="flex items-center gap-2 min-w-0">
                                    {e.signedAt != null
                                        ? <CheckCircle2 className="h-4 w-4 text-[#10b981] flex-shrink-0" />
                                        : <Circle className="h-4 w-4 text-gray-300 flex-shrink-0" />}
                                    <span className="truncate">{e.name}</span>
                                </span>
                                <span className={`flex-shrink-0 ${e.signedAt != null ? 'text-[#1a5948]' : 'text-gray-400 italic'}`}>
                                    {e.signedAt != null ? formatDate(e.signedAt) : t('receipts.notSigned')}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    );
};
