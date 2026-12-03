'use client'

import { useState, useEffect, useCallback } from 'react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Share2, Copy, Check, Trash2, Users, Eye, Edit3, Plus, RefreshCw } from 'lucide-react'
import { encodeSharePayload } from '@/lib/export'
import { formatDays, formatWorkDaysLabel, isStandardFiveDayWeek } from '@/lib/vacation-accounting'
import type { VacationEntry, SharedPlanOverlay } from '@/types'
import type { SharedPlanStatSummary } from '@/components/calendar/toolbar'

const COLOR_SWATCHES = [
  { hex: '#10b981', deName: 'Smaragd', enName: 'Emerald' },
  { hex: '#06b6d4', deName: 'Cyan', enName: 'Cyan' },
  { hex: '#f59e0b', deName: 'Amber', enName: 'Amber' },
  { hex: '#ec4899', deName: 'Pink', enName: 'Pink' },
  { hex: '#8b5cf6', deName: 'Violett', enName: 'Violet' },
  { hex: '#ef4444', deName: 'Koralle', enName: 'Coral' },
]

export const GUEST_OWNED_SHARES_STORAGE_KEY = 'urlaubsplaner_guest_owned_shares_v1'

export interface StoredShareLink {
  id: string
  token: string
  ownerSecret?: string
  label: string
  permission: 'view' | 'edit'
  includeNotes: boolean
  color: string
  createdAt: string
}

interface ShareDialogProps {
  open: boolean
  onClose: () => void
  initialTab?: 'share' | 'overlays'
  isLoggedIn: boolean
  entries: VacationEntry[]
  country?: string
  subdivision?: string
  workDays?: number[]
  vacationDaysTotal?: number
  preferences?: Record<string, unknown>
  overlays: SharedPlanOverlay[]
  sharedPlanSummaries?: SharedPlanStatSummary[]
  onToggleOverlay: (id: string, enabled: boolean) => void
  onChangeOverlayColor: (id: string, color: string) => void
  onRemoveOverlay: (id: string) => void
  onAddOverlayByLink: (linkOrToken: string) => Promise<boolean | { ok: boolean; error?: string }>
  onRefreshOverlays?: () => Promise<void>
  onGuestShareCreated?: (share: StoredShareLink) => void
  activeCollabToken: string | null
  onSelectCollabToken: (token: string | null) => void
}

export function ShareDialog({
  open,
  onClose,
  initialTab = 'share',
  isLoggedIn,
  entries,
  country,
  subdivision,
  workDays,
  vacationDaysTotal = 30,
  preferences,
  overlays,
  sharedPlanSummaries = [],
  onToggleOverlay,
  onChangeOverlayColor,
  onRemoveOverlay,
  onAddOverlayByLink,
  onRefreshOverlays,
  onGuestShareCreated,
  activeCollabToken,
  onSelectCollabToken,
}: ShareDialogProps) {
  const { language, isEn, t } = useLanguage()
  const [origin, setOrigin] = useState('')
  const [activeTab, setActiveTab] = useState<'share' | 'overlays'>(initialTab)
  const [label, setLabel] = useState(() => t('Mein Urlaubsplan', 'My vacation plan'))
  const [permission, setPermission] = useState<'view' | 'edit'>('view')
  const [includeNotes, setIncludeNotes] = useState(false)
  const [editingColorId, setEditingColorId] = useState<string | null>(null)
  const [shares, setShares] = useState<StoredShareLink[]>([])
  const [loadingShares, setLoadingShares] = useState(false)
  const [creating, setCreating] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [externalInput, setExternalInput] = useState('')
  const [addingExternal, setAddingExternal] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  useEffect(() => {
    if (open) setActiveTab(initialTab)
  }, [open, initialTab])

  const fetchShares = useCallback(async () => {
    if (!isLoggedIn) {
      try {
        const raw = localStorage.getItem(GUEST_OWNED_SHARES_STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) setShares(parsed)
        }
      } catch {
        // Ignore
      }
      return
    }
    setLoadingShares(true)
    try {
      const res = await fetch('/api/shares')
      if (res.ok) setShares(await res.json())
    } catch {
      // Ignore
    } finally {
      setLoadingShares(false)
    }
  }, [isLoggedIn])

  useEffect(() => {
    if (open) void fetchShares()
  }, [open, fetchShares])

  const handleCopySnapshotUrl = async () => {
    const filtered = entries
      .filter(e => includeNotes || e.type !== 'note')
      .map(e => ({ date: e.date.slice(0, 10), type: e.type, ...(e.title ? { title: e.title } : {}) }))
    const encoded = encodeSharePayload({
      label: label.trim() || t('Geteilter Plan', 'Shared plan'),
      country,
      subdivision,
      workDays,
      vacationDays: vacationDaysTotal,
      entries: filtered,
    })
    const url = `${origin}/?share=${encoded}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId('snapshot')
      setTimeout(() => setCopiedId(null), 2000)
      void fetch('/api/analytics/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'share' }),
      }).catch(() => {})
    } catch {
      setError(t('Link konnte nicht in die Zwischenablage kopiert werden.', 'Could not copy link to clipboard.'))
    }
  }

  const handleCreateLiveShare = async () => {
    setCreating(true)
    setError('')
    try {
      const payload: Record<string, unknown> = { label, permission, includeNotes }
      if (!isLoggedIn) {
        payload.entries = entries.map(e => ({
          date: e.date.slice(0, 10),
          type: e.type,
          ...(e.title ? { title: e.title } : {}),
        }))
        payload.preferences = {
          ...(preferences ?? {}),
          country,
          subdivision,
          workDays,
          vacationDays: vacationDaysTotal,
        }
      }

      const res = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Freigabe-Link konnte nicht erstellt werden.', 'Could not create share link.'))

      setShares(prev => {
        const next = [data as StoredShareLink, ...prev]
        if (!isLoggedIn) {
          try {
            localStorage.setItem(GUEST_OWNED_SHARES_STORAGE_KEY, JSON.stringify(next))
          } catch {
            // Ignore
          }
        }
        return next
      })
      if (!isLoggedIn && data.ownerSecret) {
        onGuestShareCreated?.(data as StoredShareLink)
      }

      const liveUrl = `${origin}/?shareToken=${data.token}`
      await navigator.clipboard.writeText(liveUrl).catch(() => {})
      setCopiedId(data.id)
      setTimeout(() => setCopiedId(null), 2500)
      void fetch('/api/analytics/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'share' }),
      }).catch(() => {})
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Fehler beim Erstellen.', 'Error while creating.'))
    } finally {
      setCreating(false)
    }
  }

  const handleDeleteShare = async (share: StoredShareLink) => {
    try {
      const query = share.ownerSecret
        ? `id=${encodeURIComponent(share.id)}&ownerSecret=${encodeURIComponent(share.ownerSecret)}`
        : `id=${encodeURIComponent(share.id)}`
      const res = await fetch(`/api/shares?${query}`, { method: 'DELETE' })
      if (res.ok || !isLoggedIn) {
        setShares(prev => {
          const next = prev.filter(s => s.id !== share.id)
          if (!isLoggedIn) {
            try {
              localStorage.setItem(GUEST_OWNED_SHARES_STORAGE_KEY, JSON.stringify(next))
            } catch {
              // Ignore
            }
          }
          return next
        })
      }
    } catch {
      setError(t('Freigabe konnte nicht gelöscht werden.', 'Share link could not be deleted.'))
    }
  }

  const handleCopyLiveLink = async (share: StoredShareLink) => {
    const url = `${origin}/?shareToken=${share.token}`
    await navigator.clipboard.writeText(url).catch(() => {})
    setCopiedId(share.id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleAddExternal = async () => {
    if (!externalInput.trim()) return
    setAddingExternal(true)
    setError('')
    try {
      const result = await onAddOverlayByLink(externalInput.trim())
      const ok = typeof result === 'boolean' ? result : result.ok
      if (ok) {
        setExternalInput('')
      } else {
        setError((typeof result === 'object' && result.error) || t('Ungültiger oder abgelaufener Freigabe-Link.', 'Invalid or expired share link.'))
      }
    } finally {
      setAddingExternal(false)
    }
  }

  const handleManualRefresh = async () => {
    if (!onRefreshOverlays) return
    setRefreshing(true)
    try {
      await onRefreshOverlays()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-xl font-bold">
          <Share2 className="h-5 w-5 text-primary" /> {t('Urlaubsplanung teilen & fremde Pläne verwalten', 'Share vacation plan & manage shared plans')}
        </DialogTitle>
        <p className="text-sm text-muted-foreground mb-3">
          {t(
            'Teile deinen eigenen Kalender als Echtzeit-Link oder verwalte fremde Pläne zum Vergleichen und gemeinsamen Bearbeiten.',
            'Share your own calendar as a live link or manage shared plans for side-by-side comparison and collaboration.',
          )}
        </p>

        <div
          role="tablist"
          aria-label={t('Teilen-Bereiche', 'Share sections')}
          className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border bg-muted/40 p-1 text-xs"
        >
          <button
            type="button"
            role="tab"
            id="share-tab-own"
            aria-selected={activeTab === 'share'}
            aria-controls="share-panel-own"
            onClick={() => setActiveTab('share')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-medium transition-colors ${
              activeTab === 'share'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Share2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>{t('Meinen Plan teilen', 'Share my plan')}</span>
            {shares.length > 0 && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                {shares.length}
              </Badge>
            )}
          </button>
          <button
            type="button"
            role="tab"
            id="share-tab-overlays"
            aria-selected={activeTab === 'overlays'}
            aria-controls="share-panel-overlays"
            onClick={() => setActiveTab('overlays')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-medium transition-colors ${
              activeTab === 'overlays'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>{t(`Fremde Pläne (${overlays.length})`, `Shared plans (${overlays.length})`)}</span>
          </button>
        </div>

        {error && (
          <p role="alert" className="mb-3 rounded-lg border border-destructive/30 p-2.5 text-xs text-destructive">
            {error}
          </p>
        )}

        {activeTab === 'share' && (
          <div id="share-panel-own" role="tabpanel" aria-labelledby="share-tab-own" className="space-y-4">
            {/* Konfiguration für neuen Link */}
            <div className="rounded-xl border bg-muted/20 p-3.5 space-y-3 text-sm">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                {t('Neuen Freigabe-Link für deinen Plan erstellen', 'Create new share link for your plan')}
              </span>
              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground block">{t('Anzeigename des Plans', 'Plan display name')}</span>
                <input
                  type="text"
                  maxLength={60}
                  value={label}
                  onChange={e => setLabel(e.target.value)}
                  placeholder={t('z.B. Jans Urlaub', 'e.g. Alex’s vacation')}
                  className="min-h-10 w-full rounded-md border bg-background px-3 py-1.5 text-sm"
                />
              </label>

              <div className="space-y-2 text-xs">
                <span className="text-muted-foreground block font-medium">{t('Berechtigung für Empfänger:', 'Recipient permission:')}</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setPermission('view')}
                    aria-pressed={permission === 'view'}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      permission === 'view' ? 'border-primary bg-primary/10 font-medium ring-1 ring-primary' : 'bg-background hover:bg-muted'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5 text-primary shrink-0" />
                    <div>
                      <div>{t('Nur ansehen (Live-Vergleich)', 'View only (live comparison)')}</div>
                      <div className="text-[10px] text-muted-foreground">{t('Andere sehen Änderungen live', 'Others see changes live')}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPermission('edit')}
                    aria-pressed={permission === 'edit'}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      permission === 'edit' ? 'border-primary bg-primary/10 font-medium ring-1 ring-primary' : 'bg-background hover:bg-muted'
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5 text-primary shrink-0" />
                    <div>
                      <div>{t('Darf meinen Plan mitbearbeiten', 'Can co-edit my plan')}</div>
                      <div className="text-[10px] text-muted-foreground">{t('Empfänger kann direkt ändern', 'Recipient can edit directly')}</div>
                    </div>
                  </button>
                </div>

                <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
                  <span>📝 {t('Notizen ebenfalls teilen', 'Also share notes')}</span>
                  <Switch checked={includeNotes} onCheckedChange={setIncludeNotes} />
                </label>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="button" onClick={handleCreateLiveShare} disabled={creating}>
                  <Plus className="h-4 w-4" />
                  {creating
                    ? t('Erstelle Live-Link…', 'Creating live link…')
                    : t(
                        `Live-Freigabe-Link erstellen & kopieren (${permission === 'edit' ? 'Bearbeitbar' : 'Nur Ansicht'})`,
                        `Create & copy live share link (${permission === 'edit' ? 'Editable' : 'View only'})`,
                      )}
                </Button>
                <Button type="button" variant="outline" onClick={handleCopySnapshotUrl} title={t('Statische Kopie ohne Live-Synchronisierung', 'Static copy without live sync')}>
                  {copiedId === 'snapshot' ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                  {copiedId === 'snapshot' ? t('Statischer Link kopiert!', 'Static link copied!') : t('Statische Momentaufnahme kopieren', 'Copy static snapshot')}
                </Button>
              </div>
            </div>

            {/* Aktive Live-Freigabe-Links */}
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                {t('Deine aktiven Live-Freigabe-Links', 'Your active live share links')}
              </span>
              {loadingShares ? (
                <p className="text-xs text-muted-foreground">{t('Lade Freigaben…', 'Loading shares…')}</p>
              ) : shares.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('Noch keine aktiven Live-Freigabe-Links erstellt.', 'No active live share links created yet.')}</p>
              ) : (
                <div className="space-y-2">
                  {shares.map(s => (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium truncate">{s.label}</span>
                        <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                          ● {t('Echtzeit', 'Live')}
                        </Badge>
                        <Badge variant={s.permission === 'edit' ? 'default' : 'secondary'} className="text-[10px]">
                          {s.permission === 'edit' ? t('✏️ Bearbeitbar', '✏️ Editable') : t('👁️ Nur Ansicht', '👁️ View only')}
                        </Badge>
                        {s.includeNotes && <Badge variant="outline" className="text-[10px]">{t('inkl. Notizen', 'incl. notes')}</Badge>}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="sm" variant="outline" onClick={() => handleCopyLiveLink(s)}>
                          {copiedId === s.id ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedId === s.id ? t('Kopiert!', 'Copied!') : t('Link kopieren', 'Copy link')}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDeleteShare(s)}
                          aria-label={t('Freigabe widerrufen', 'Revoke share link')}
                          title={t('Freigabe widerrufen', 'Revoke share link')}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'overlays' && (
          <div id="share-panel-overlays" role="tabpanel" aria-labelledby="share-tab-overlays" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" /> {t('Eingeblendete Pläne anderer Personen', 'Shared plans from other people')}
              </span>
              {overlays.some(o => Boolean(o.token)) && onRefreshOverlays && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs gap-1"
                  disabled={refreshing}
                  onClick={() => void handleManualRefresh()}
                >
                  <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                  {t('Jetzt synchronisieren', 'Sync now')}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={externalInput}
                onChange={e => setExternalInput(e.target.value)}
                placeholder={t('Geteilten Link hier einfügen…', 'Paste shared link here…')}
                className="min-h-10 flex-1 rounded-md border bg-background px-3 py-1.5 text-xs"
              />
              <Button type="button" size="sm" variant="secondary" disabled={addingExternal} onClick={handleAddExternal}>
                <Plus className="h-4 w-4" /> {t('Einblenden', 'Add')}
              </Button>
            </div>

            {overlays.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t(
                  'Aktuell sind keine fremden Pläne eingeblendet. Öffne einen geteilten Link oder füge ihn oben ein, um den Urlaub von Partnern, Freunden oder Kollegen in Echtzeit in deinem Kalender zu sehen.',
                  'No shared plans are currently shown. Open a share link or paste it above to see a partner’s, friend’s, or colleague’s vacation live in your calendar.',
                )}
              </p>
            ) : (
              <div className="space-y-2">
                {overlays.map(ov => {
                  const isEditingThis = activeCollabToken !== null && ov.token === activeCollabToken
                  const isPickingColor = editingColorId === ov.id
                  const stat = sharedPlanSummaries.find(s => s.id === ov.id)
                  const wdLabel = formatWorkDaysLabel(ov.workDays, language)
                  const isCustomWd = !isStandardFiveDayWeek(ov.workDays)
                  return (
                    <div key={ov.id} className="flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <Switch
                            checked={ov.enabled}
                            onCheckedChange={v => onToggleOverlay(ov.id, v)}
                            aria-label={t(`${ov.label} einblenden`, `Show ${ov.label}`)}
                          />
                          <button
                            type="button"
                            onClick={() => setEditingColorId(isPickingColor ? null : ov.id)}
                            aria-label={t(`Farbe für ${ov.label} ändern`, `Change color for ${ov.label}`)}
                            aria-expanded={isPickingColor}
                            title={t('Farbe ändern', 'Change color')}
                            className={`h-5 w-5 rounded-full border-2 shrink-0 transition-transform hover:scale-110 ${
                              isPickingColor ? 'scale-110 border-foreground ring-2 ring-primary/40' : 'border-background ring-1 ring-border'
                            }`}
                            style={{ backgroundColor: ov.color }}
                          />
                          <span className="font-medium truncate">{ov.label}</span>
                          {ov.token ? (
                            <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                              ● Live
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[10px]">
                              {t('Momentaufnahme', 'Snapshot')}
                            </Badge>
                          )}
                          {stat && (
                            <Badge variant="outline" className="text-[10px]">
                              {t('Urlaub', 'Vacation')}: {formatDays(stat.used, language)}/{formatDays(stat.total, language)} ({formatDays(stat.remaining, language)} {t('übrig', 'left')})
                            </Badge>
                          )}
                          {isCustomWd && (
                            <Badge variant="secondary" className="text-[10px]">
                              {wdLabel}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {ov.permission === 'edit' && ov.token && (
                            <Button
                              size="sm"
                              variant={isEditingThis ? 'default' : 'outline'}
                              onClick={() => {
                                if (isEditingThis) {
                                  onSelectCollabToken(null)
                                } else {
                                  onSelectCollabToken(ov.token!)
                                  onClose()
                                }
                              }}
                            >
                              {isEditingThis ? <Eye className="h-3.5 w-3.5" /> : <Edit3 className="h-3.5 w-3.5" />}
                              {isEditingThis ? t('Zurück zum Vergleich', 'Back to comparison') : t('Direkt bearbeiten', 'Edit directly')}
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => onRemoveOverlay(ov.id)}
                            aria-label={t('Eingeblendeten Plan entfernen', 'Remove shared plan')}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      {isPickingColor && (
                        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                          <span className="text-[11px] text-muted-foreground">{t('Farbe wählen:', 'Choose color:')}</span>
                          {COLOR_SWATCHES.map(s => {
                            const swatchName = isEn ? s.enName : s.deName
                            return (
                              <button
                                key={s.hex}
                                type="button"
                                onClick={() => {
                                  onChangeOverlayColor(ov.id, s.hex)
                                  setEditingColorId(null)
                                }}
                                title={swatchName}
                                aria-label={t(`Farbe ${swatchName} für ${ov.label}`, `Color ${swatchName} for ${ov.label}`)}
                                className={`h-6 w-6 rounded-full border-2 transition-transform ${
                                  ov.color.toLowerCase() === s.hex ? 'scale-110 border-foreground ring-2 ring-primary/40' : 'border-transparent opacity-85 hover:opacity-100 hover:scale-105'
                                }`}
                                style={{ backgroundColor: s.hex }}
                              />
                            )
                          })}
                          <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer ml-1">
                            <span>{t('Eigene:', 'Custom:')}</span>
                            <input
                              type="color"
                              value={ov.color}
                              onChange={e => onChangeOverlayColor(ov.id, e.target.value)}
                              aria-label={t(`Eigene Farbe für ${ov.label}`, `Custom color for ${ov.label}`)}
                              className="h-6 w-7 cursor-pointer rounded border bg-transparent p-0"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
