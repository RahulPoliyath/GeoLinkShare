'use client';

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Copy,
  Check,
  ExternalLink,
  QrCode,
  Trash2,
  Lock,
  Pause,
  Play,
  Search,
  BarChart2,
  AlertCircle,
  Crosshair,
} from 'lucide-react';
import { copyTextToClipboard, formatDate, formatNumber } from '@/lib/utils';
import { GeneratedLink } from './LinkCreator';
import { authFetch, safeReadApiResponse } from '@/lib/client-auth';
import { AnimatedNumber } from './MotionPrimitives';

interface LinksTableProps {
  links: GeneratedLink[];
  onOpenQr: (url: string, title: string) => void;
  onLinkDeleted: (id: string) => void;
  onLinkUpdated: (link: GeneratedLink) => void;
  onSelectLinkForAnalytics: (linkId: string) => void;
}

export function LinksTable({
  links,
  onOpenQr,
  onLinkDeleted,
  onLinkUpdated,
  onSelectLinkForAnalytics,
}: LinksTableProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopy = async (id: string, shortCode: string) => {
    const url = `${origin}/r/${shortCode}`;
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleToggleActive = async (link: GeneratedLink) => {
    if (busyIds[link.id]) return;
    setBusyIds((prev) => ({ ...prev, [link.id]: true }));
    setActionError(null);
    try {
      const res = await authFetch(`/api/links/${link.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !link.isActive }),
      });
      const { data, parseErrorMessage } = await safeReadApiResponse<{
        success?: boolean;
        error?: string;
        link?: GeneratedLink;
      }>(res);
      if (res.ok && data?.success && data.link) {
        onLinkUpdated(data.link);
      } else {
        setActionError(data?.error || parseErrorMessage || 'Failed to update link status');
      }
    } catch {
      setActionError('Network error while updating link status');
    } finally {
      setBusyIds((prev) => ({ ...prev, [link.id]: false }));
    }
  };

  const handleDelete = async (id: string) => {
    if (busyIds[id]) return;
    setBusyIds((prev) => ({ ...prev, [id]: true }));
    setConfirmDeleteId(null);
    setActionError(null);
    try {
      const res = await authFetch(`/api/links/${id}`, {
        method: 'DELETE',
      });
      const { data, parseErrorMessage } = await safeReadApiResponse<{
        success?: boolean;
        error?: string;
      }>(res);
      if (res.ok && data?.success) {
        onLinkDeleted(id);
      } else {
        setActionError(data?.error || parseErrorMessage || 'Failed to delete link');
      }
    } catch {
      setActionError('Network error while deleting link');
    } finally {
      setBusyIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  const filteredLinks = links.filter((lnk) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      lnk.shortCode.toLowerCase().includes(q) ||
      lnk.title.toLowerCase().includes(q) ||
      lnk.originalUrl.toLowerCase().includes(q) ||
      lnk.tags.some((t) => t.toLowerCase().includes(q));

    if (!matchesSearch) return false;

    if (statusFilter === 'active' && !lnk.isActive) return false;
    if (statusFilter === 'paused' && lnk.isActive) return false;

    return true;
  });

  const filterTabs = [
    { id: 'all', label: `All (${links.length})` },
    { id: 'active', label: `Active (${links.filter((l) => l.isActive).length})` },
    { id: 'paused', label: `Paused (${links.filter((l) => !l.isActive).length})` },
  ] as const;

  return (
    <div className="w-full max-w-7xl mx-auto space-y-4">
      {actionError && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50/90 dark:bg-red-950/50 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Search and Filters Glass Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 glass-surface border border-slate-200/80 dark:border-white/15 rounded-2xl p-3 sm:p-4">
        <div className="relative flex-1 max-w-md min-w-0">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by title, short code, destination URL, or tag..."
            className="w-full pl-9 pr-3 py-2 bg-white/75 dark:bg-slate-950/60 border border-slate-300/80 dark:border-white/15 rounded-xl text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all"
          />
        </div>

        {/* Status Segmented Buttons with spring pill */}
        <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 bg-slate-200/60 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 rounded-xl">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`relative z-10 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium rounded-lg transition-colors whitespace-nowrap text-center ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="links-status-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-lg bg-white dark:bg-slate-800/90 shadow-xs border border-slate-200/60 dark:border-white/10"
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Glass Table Container */}
      <div className="glass-surface border border-slate-200/80 dark:border-white/15 rounded-2xl overflow-hidden">
        {filteredLinks.length === 0 ? (
          <div className="p-12 text-center">
            <AlertCircle className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
              No shortened links found
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {searchTerm
                ? 'Try adjusting your search criteria.'
                : 'Create your first shortened link to get started!'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card View (320px-767px: zero horizontal scrolling) */}
            <div className="md:hidden divide-y divide-slate-200/60 dark:divide-white/10">
              {filteredLinks.map((link) => {
                const shortUrl = `${origin}/r/${link.shortCode}`;
                const isBusy = Boolean(busyIds[link.id]);
                return (
                  <div key={link.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                            /r/{link.shortCode}
                          </span>
                          {link.hasPassword && (
                            <span title="Passcode Protected" className="text-amber-500 shrink-0">
                              <Lock className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {link.requireGps && (
                            <span
                              title={`Precision GPS <= ${link.gpsMaxAccuracyMeters ?? 1}m`}
                              className="text-indigo-500 dark:text-indigo-400 shrink-0"
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-medium text-slate-800 dark:text-slate-100 mt-0.5 truncate">
                          {link.title}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleActive(link)}
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[0.6875rem] font-medium transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap ${
                          link.isActive
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                            : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-slate-400 border border-slate-300/70 dark:border-white/10'
                        }`}
                      >
                        {link.isActive ? (
                          <>
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>Active</span>
                          </>
                        ) : (
                          <>
                            <Pause className="w-2.5 h-2.5 fill-current" />
                            <span>Paused</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="text-[0.6875rem] font-mono text-slate-600 dark:text-slate-300 truncate bg-slate-100/70 dark:bg-white/[0.03] px-2.5 py-1.5 rounded-lg border border-slate-200/60 dark:border-white/10">
                      {link.originalUrl}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">{formatDate(link.createdAt)}</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        <AnimatedNumber value={link.clicksCount} formatter={formatNumber} /> clicks
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(link.id, link.shortCode)}
                          className="min-h-[2.375rem] min-w-[2.375rem] inline-flex items-center justify-center p-2 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white/75 dark:bg-white/5 text-slate-600 dark:text-slate-300"
                          title="Copy Short URL"
                          aria-label="Copy Short URL"
                        >
                          {copiedId === link.id ? (
                            <Check className="w-4 h-4 text-emerald-500" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>

                        <a
                          href={shortUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[2.375rem] min-w-[2.375rem] inline-flex items-center justify-center p-2 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white/75 dark:bg-white/5 text-slate-600 dark:text-slate-300"
                          title="Test Redirection"
                          aria-label="Test Redirection"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>

                        <button
                          type="button"
                          onClick={() => onOpenQr(shortUrl, link.title)}
                          className="min-h-[2.375rem] min-w-[2.375rem] inline-flex items-center justify-center p-2 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white/75 dark:bg-white/5 text-slate-600 dark:text-slate-300"
                          title="Generate QR Code"
                          aria-label="Generate QR Code"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectLinkForAnalytics(link.id)}
                          className="min-h-[2.375rem] min-w-[2.375rem] inline-flex items-center justify-center p-2 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white/75 dark:bg-white/5 text-indigo-600 dark:text-indigo-400"
                          title="View Link Analytics"
                          aria-label="View Link Analytics"
                        >
                          <BarChart2 className="w-4 h-4" />
                        </button>
                      </div>

                      {confirmDeleteId === link.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(link.id)}
                            className="min-h-[2.375rem] px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-xl transition-colors"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[2.375rem] px-3 py-1.5 text-xs font-medium bg-white/80 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200 rounded-xl"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(link.id)}
                          className="min-h-[2.375rem] min-w-[2.375rem] inline-flex items-center justify-center p-2 text-slate-400 hover:text-red-500 hover:bg-red-500/10 rounded-xl transition-colors"
                          title="Delete Shortened Link"
                          aria-label="Delete Shortened Link"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop & Tablet Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-white/10 bg-slate-100/50 dark:bg-white/[0.03] text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Shortened URL</th>
                  <th className="py-3 px-4">Original Destination</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4 text-right">Total Clicks</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                <AnimatePresence initial={false}>
                  {filteredLinks.map((link, idx) => {
                    const shortUrl = `${origin}/r/${link.shortCode}`;
                    return (
                      <motion.tr
                        key={link.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{
                          duration: 0.22,
                          delay: Math.min(idx * 0.03, 0.24),
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className="group hover:bg-indigo-500/[0.04] dark:hover:bg-white/[0.04] transition-colors"
                      >
                      {/* Short Link & Title */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                            /r/{link.shortCode}
                          </span>
                          {link.hasPassword && (
                            <span title="Passcode Protected" className="text-amber-500">
                              <Lock className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {link.requireGps && (
                            <span
                              title={`Precision GPS <= ${link.gpsMaxAccuracyMeters ?? 1}m${
                                link.gpsStrictMode ? ' (Strict)' : ''
                              }`}
                              className="text-indigo-500 dark:text-indigo-400"
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 mt-0.5 truncate max-w-[200px]">
                          {link.title}
                        </div>
                        {link.tags && link.tags.length > 0 && (
                          <div className="flex items-center gap-1.5 mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                            {link.tags.map((tag, i) => (
                              <React.Fragment key={tag}>
                                {i > 0 && <span aria-hidden="true">·</span>}
                                <span>#{tag}</span>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Original URL */}
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="truncate text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                          {link.originalUrl}
                        </div>
                      </td>

                      {/* Created */}
                      <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono tabular-nums text-[11px]">
                        {formatDate(link.createdAt)}
                      </td>

                      {/* Total Clicks */}
                      <td className="py-3.5 px-4 text-right">
                        <span className="font-mono font-bold text-slate-900 dark:text-white text-sm tabular-nums">
                          <AnimatedNumber value={link.clicksCount} formatter={formatNumber} />
                        </span>
                      </td>

                      {/* Status Toggle */}
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() => handleToggleActive(link)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all active:scale-95 whitespace-nowrap ${
                            link.isActive
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                              : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-slate-400 border border-slate-300/70 dark:border-white/10'
                          }`}
                          title={link.isActive ? 'Click to Pause' : 'Click to Activate'}
                        >
                          {link.isActive ? (
                            <>
                              <Play className="w-2.5 h-2.5 fill-current" />
                              <span>Active</span>
                            </>
                          ) : (
                            <>
                              <Pause className="w-2.5 h-2.5 fill-current" />
                              <span>Paused</span>
                            </>
                          )}
                        </button>
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleCopy(link.id, link.shortCode)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-lg transition-colors"
                            title="Copy Short URL"
                          >
                            {copiedId === link.id ? (
                              <Check className="w-4 h-4 text-emerald-500" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>

                          <a
                            href={shortUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-lg transition-colors"
                            title="Test Redirection"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>

                          <button
                            onClick={() => onOpenQr(shortUrl, link.title)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-lg transition-colors"
                            title="Generate QR Code"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => onSelectLinkForAnalytics(link.id)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-lg transition-colors"
                            title="View Link Analytics"
                          >
                            <BarChart2 className="w-4 h-4" />
                          </button>

                          <AnimatePresence mode="wait" initial={false}>
                            {confirmDeleteId === link.id ? (
                              <motion.div
                                key="confirm-delete"
                                initial={{ opacity: 0, scale: 0.92 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.92 }}
                                transition={{ duration: 0.14 }}
                                className="flex items-center gap-1 ml-1"
                              >
                                <button
                                  onClick={() => handleDelete(link.id)}
                                  className="px-2 py-1 text-[11px] font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors whitespace-nowrap"
                                >
                                  Confirm
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] font-medium bg-white/80 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200 rounded-lg transition-colors whitespace-nowrap"
                                >
                                  Cancel
                                </button>
                              </motion.div>
                            ) : (
                              <motion.button
                                key="delete-btn"
                                initial={{ opacity: 0, scale: 0.92 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.92 }}
                                transition={{ duration: 0.14 }}
                                onClick={() => setConfirmDeleteId(link.id)}
                                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
                                title="Delete Shortened Link"
                              >
                                <Trash2 className="w-4 h-4" />
                              </motion.button>
                            )}
                          </AnimatePresence>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
    </div>
  );
}
