'use client'

import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '@/components/i18n/language-provider'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { ApprovalSheetDocument } from './print-summary'
import {
  DEFAULT_APPROVAL_SHEET_CONFIG,
  type ApprovalSheetConfig,
  type VacationEntry,
} from '@/types'
import type { PlanScorecard } from '@/lib/vacation-scorecard'
import {
  FileText,
  Printer,
  PenTool,
  Trash2,
  SlidersHorizontal,
  UserCheck,
  CheckCircle2,
} from 'lucide-react'

interface ApprovalSheetDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  year: number
  regionLabel: string
  workDaysLabel: string
  scorecard: PlanScorecard
  carryoverDays: number
  entries: VacationEntry[]
  config?: ApprovalSheetConfig
  isLoggedIn: boolean
  onSaveConfig: (next: ApprovalSheetConfig) => void
  onTriggerPrint: () => void
}

export function ApprovalSheetDialog({
  open,
  onOpenChange,
  year,
  regionLabel,
  workDaysLabel,
  scorecard,
  carryoverDays,
  entries,
  config: externalConfig,
  isLoggedIn,
  onSaveConfig,
  onTriggerPrint,
}: ApprovalSheetDialogProps) {
  const { t } = useLanguage()
  const [draft, setDraft] = useState<Required<ApprovalSheetConfig>>(() => ({
    ...DEFAULT_APPROVAL_SHEET_CONFIG,
    ...externalConfig,
  }))
  const [activeTab, setActiveTab] = useState<'data' | 'layout' | 'signature'>('data')
  const [savedNotice, setSavedNotice] = useState(false)

  // Signature canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const isDrawingRef = useRef(false)
  const lastPosRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (open) {
      setDraft({
        ...DEFAULT_APPROVAL_SHEET_CONFIG,
        ...externalConfig,
      })
    }
  }, [open, externalConfig])

  const updateField = <K extends keyof ApprovalSheetConfig>(
    key: K,
    value: Required<ApprovalSheetConfig>[K],
  ) => {
    setDraft(prev => {
      const next = { ...prev, [key]: value }
      onSaveConfig(next)
      setSavedNotice(true)
      return next
    })
  }

  useEffect(() => {
    if (!savedNotice) return
    const timer = window.setTimeout(() => setSavedNotice(false), 1800)
    return () => window.clearTimeout(timer)
  }, [savedNotice])

  // Draw existing signature on canvas when switching to draw tab
  useEffect(() => {
    if (activeTab !== 'signature' || draft.signatureMode !== 'draw') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (draft.signatureDataUrl) {
      const img = new Image()
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      }
      img.src = draft.signatureDataUrl
    }
  }, [activeTab, draft.signatureMode, open]) // eslint-disable-line react-hooks/exhaustive-deps

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(e.pointerId)
    isDrawingRef.current = true
    lastPosRef.current = getCanvasPoint(e)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx || !lastPosRef.current) return
    const pt = getCanvasPoint(e)
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(lastPosRef.current.x, lastPosRef.current.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    lastPosRef.current = pt
  }

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return
    isDrawingRef.current = false
    lastPosRef.current = null
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const dataUrl = canvas.toDataURL('image/png')
      updateField('signatureDataUrl', dataUrl)
    } catch {
      // ignore
    }
  }

  const clearCanvas = () => {
    const canvas = canvasRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
    }
    updateField('signatureDataUrl', '')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <FileText className="h-5 w-5 text-primary" />
              {t(`Urlaubsantrag für Vorgesetzte & HR konfigurieren (${year})`, `Configure Leave Request for Manager & HR (${year})`)}
            </DialogTitle>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {isLoggedIn ? t('Im Profil synchronisiert', 'Synced to profile') : t('Lokal gespeichert', 'Saved locally')}
                </span>
              )}
            </div>
          </div>
          <DialogDescription className="text-xs">
            {t(
              `Passe Titel, Personaldaten, sichtbare Spalten und deine digitale Unterschrift individuell an. Alle Einstellungen werden automatisch ${isLoggedIn ? 'mit deinem Konto auf allen Geräten synchronisiert' : 'im Browser gespeichert'}.`,
              `Customize title, employee details, visible columns, and your digital signature. All settings are automatically ${isLoggedIn ? 'synced to your account across devices' : 'saved in your browser'}.`,
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 pt-1">
          {/* Left Column: Configurator */}
          <div className="lg:col-span-5 space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 font-medium">
              <button
                type="button"
                onClick={() => setActiveTab('data')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                  activeTab === 'data'
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                {t('Angaben', 'Details')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('layout')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                  activeTab === 'layout'
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {t('Inhalt & Layout', 'Content & Layout')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('signature')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                  activeTab === 'signature'
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                {t('Signatur', 'Signature')}
              </button>
            </div>

            {activeTab === 'data' && (
              <div className="space-y-3 rounded-xl border bg-card p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Dokument-Titel', 'Document title')}</span>
                    <input
                      type="text"
                      maxLength={160}
                      value={draft.title}
                      onChange={e => updateField('title', e.target.value)}
                      placeholder={t('Urlaubsantrag / Jahresurlaubsplanung', 'Leave Request / Annual Vacation Plan')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Untertitel / Firma (optional)', 'Subtitle / Company (optional)')}</span>
                    <input
                      type="text"
                      maxLength={240}
                      value={draft.subtitle}
                      onChange={e => updateField('subtitle', e.target.value)}
                      placeholder={t('z.B. Muster GmbH · Personalabteilung', 'e.g. Acme Corp · Human Resources')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Mitarbeiter/in (Vor- & Nachname)', 'Employee (Full name)')}</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={draft.employeeName}
                      onChange={e => updateField('employeeName', e.target.value)}
                      placeholder={t('z.B. Max Mustermann', 'e.g. Jane Doe')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Personalnummer (optional)', 'Employee ID (optional)')}</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={draft.employeeId}
                      onChange={e => updateField('employeeId', e.target.value)}
                      placeholder={t('z.B. 10492', 'e.g. 10492')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Abteilung / Team / Kostenstelle', 'Department / Team / Cost Center')}</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={draft.department}
                      onChange={e => updateField('department', e.target.value)}
                      placeholder={t('z.B. IT / Produktentwicklung', 'e.g. IT / Product Engineering')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Vorgesetzte/r (optional)', 'Manager (optional)')}</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={draft.supervisorName}
                      onChange={e => updateField('supervisorName', e.target.value)}
                      placeholder={t('z.B. Dr. Anna Beispiel', 'e.g. Dr. Alex Smith')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Standard-Vertretung (optional)', 'Default backup (optional)')}</span>
                    <input
                      type="text"
                      maxLength={160}
                      value={draft.substituteName}
                      onChange={e => updateField('substituteName', e.target.value)}
                      placeholder={t('z.B. Lisa Müller', 'e.g. Sam Patel')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-foreground">{t('Ort & Datum', 'Location & Date')}</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={draft.locationDate}
                      onChange={e => updateField('locationDate', e.target.value)}
                      placeholder={t('z.B. Berlin, 12.11.2026', 'e.g. Berlin, 2026-11-12')}
                      className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">{t('Freitext / Bemerkung auf dem Antrag', 'Custom note / comment on request')}</span>
                  <textarea
                    rows={2}
                    maxLength={800}
                    value={draft.customNote}
                    onChange={e => updateField('customNote', e.target.value)}
                    placeholder={t(
                      'z.B. Bitte um Genehmigung meiner Jahresurlaubsplanung. Vertretung ist im Team abgestimmt.',
                      'e.g. Please approve my annual leave request. Backup coverage has been coordinated with the team.',
                    )}
                    className="w-full rounded-md border bg-background p-2 text-xs"
                  />
                </label>
              </div>
            )}

            {activeTab === 'layout' && (
              <div className="space-y-3 rounded-xl border bg-card p-3.5">
                <div className="space-y-1.5">
                  <span className="font-semibold text-foreground block">{t('Kopfzeilen-Design', 'Header design')}</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { id: 'classic', label: t('Klassisch (HR)', 'Classic (HR)') },
                      { id: 'modern', label: t('Modern (Dunkel)', 'Modern (Dark)') },
                      { id: 'minimal', label: t('Minimal', 'Minimal') },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateField('headerLayout', opt.id)}
                        className={`rounded-lg border py-1.5 px-2 font-medium transition-colors ${
                          draft.headerLayout === opt.id
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'bg-background hover:bg-muted'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t pt-2.5">
                  <span className="font-semibold text-foreground block">{t('Sichtbare Bereiche & Spalten', 'Visible sections & columns')}</span>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Urlaubskonto-Zusammenfassung im Kopfbereich', 'Leave balance summary in header')}</span>
                    <Switch
                      checked={draft.showSummaryBox}
                      onCheckedChange={v => updateField('showSummaryBox', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Bundesland & Arbeitszeitmodell im Kopfbereich', 'Region & work schedule in header')}</span>
                    <Switch
                      checked={draft.showRegionAndWorkDays}
                      onCheckedChange={v => updateField('showRegionAndWorkDays', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Resturlaub aus Vorjahr ausweisen (falls vorhanden)', 'Show prior-year carryover (if any)')}</span>
                    <Switch
                      checked={draft.showCarryoverInSummary}
                      onCheckedChange={v => updateField('showCarryoverInSummary', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Spalte „Kalenderwoche (KW)“', 'Column "Calendar week (Wk)"')}</span>
                    <Switch
                      checked={draft.showCalendarWeek}
                      onCheckedChange={v => updateField('showCalendarWeek', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Spalte „Gleittage“', 'Column "Flex days"')}</span>
                    <Switch
                      checked={draft.showGleittage}
                      onCheckedChange={v => updateField('showGleittage', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Spalte „Vertretung / Bemerkung“', 'Column "Backup / Note"')}</span>
                    <Switch
                      checked={draft.showSubstituteColumn}
                      onCheckedChange={v => updateField('showSubstituteColumn', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Spalte „Kalendertage inkl. WE/Feiertage“', 'Column "Calendar days incl. weekends/holidays"')}</span>
                    <Switch
                      checked={draft.showCalendarDays}
                      onCheckedChange={v => updateField('showCalendarDays', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('12-Monats-Minikalender unter der Tabelle einblenden', 'Show 12-month mini calendar below table')}</span>
                    <Switch
                      checked={draft.showMiniCalendar}
                      onCheckedChange={v => updateField('showMiniCalendar', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('Unterschriftsfeld für Vorgesetzte/n', 'Manager signature line')}</span>
                    <Switch
                      checked={draft.showSupervisorSignature}
                      onCheckedChange={v => updateField('showSupervisorSignature', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5">
                    <span>{t('3. Unterschriftsfeld für Personalabteilung (HR)', '3rd signature line for HR')}</span>
                    <Switch
                      checked={draft.showHrSignature}
                      onCheckedChange={v => updateField('showHrSignature', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 py-0.5 text-muted-foreground">
                    <span>{t('Brückentage-Effizienz im Kopfbereich zeigen (für HR meist aus)', 'Show bridge-day efficiency in header (usually off for HR)')}</span>
                    <Switch
                      checked={draft.showEfficiency}
                      onCheckedChange={v => updateField('showEfficiency', v)}
                    />
                  </label>
                </div>
              </div>
            )}

            {activeTab === 'signature' && (
              <div className="space-y-3 rounded-xl border bg-card p-3.5">
                <div className="space-y-1.5">
                  <span className="font-semibold text-foreground block">
                    {t('Digitale Unterschrift auf dem Antrag', 'Digital signature on request')}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { id: 'none', label: t('Handschriftlich (leer)', 'Handwritten (blank)') },
                      { id: 'draw', label: t('Auf Pad zeichnen', 'Draw on pad') },
                      { id: 'type', label: t('Schreibschrift', 'Cursive text') },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateField('signatureMode', opt.id)}
                        className={`rounded-lg border py-1.5 px-2 font-medium transition-colors ${
                          draft.signatureMode === opt.id
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'bg-background hover:bg-muted'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {draft.signatureMode === 'draw' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t('Mit Maus, Touchpad oder Finger unterschreiben:', 'Sign with mouse, trackpad, or finger:')}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={clearCanvas}
                        className="h-7 px-2 text-xs text-destructive"
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        {t('Löschen', 'Clear')}
                      </Button>
                    </div>
                    <div className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-1">
                      <canvas
                        ref={canvasRef}
                        width={420}
                        height={130}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        className="h-28 w-full cursor-crosshair touch-none"
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {t(
                        'Deine gezeichnete Signatur wird verschlüsselt mit deinen Einstellungen synchronisiert, sodass du auf jedem Gerät sofort unterschriebene PDFs erzeugen kannst.',
                        'Your drawn signature is synced with your settings so you can generate signed PDFs on any device.',
                      )}
                    </p>
                  </div>
                )}

                {draft.signatureMode === 'type' && (
                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <span className="font-medium text-foreground">{t('Gezeichneter Name (Schreibschrift)', 'Signed name (cursive)')}</span>
                      <input
                        type="text"
                        maxLength={120}
                        value={draft.signatureTypedText}
                        onChange={e => updateField('signatureTypedText', e.target.value)}
                        placeholder={draft.employeeName || t('Max Mustermann', 'Jane Doe')}
                        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                      />
                    </label>
                    <div className="rounded-lg border bg-white p-3 text-center text-slate-900">
                      <span
                        className="text-xl italic font-serif"
                        style={{ fontFamily: 'Georgia, "Times New Roman", cursive, serif' }}
                      >
                        {draft.signatureTypedText.trim() || draft.employeeName.trim() || t('Max Mustermann', 'Jane Doe')}
                      </span>
                    </div>
                  </div>
                )}

                {draft.signatureMode === 'none' && (
                  <p className="text-muted-foreground leading-relaxed">
                    {t(
                      'Das Unterschriftsfeld bleibt frei, damit du das ausgedruckte Formular klassisch per Stift unterschreiben kannst.',
                      'The signature line stays blank so you can sign the printed form by hand.',
                    )}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraft(DEFAULT_APPROVAL_SHEET_CONFIG)
                  onSaveConfig(DEFAULT_APPROVAL_SHEET_CONFIG)
                }}
              >
                {t('Auf Standard zurücksetzen', 'Reset to defaults')}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  window.setTimeout(() => onTriggerPrint(), 120)
                }}
                className="gap-1.5"
              >
                <Printer className="h-4 w-4" />
                {t('Jetzt drucken / Als PDF speichern', 'Print / Save as PDF')}
              </Button>
            </div>
          </div>

          {/* Right Column: Live A4 Preview */}
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold uppercase tracking-wider">{t('Live-Druckvorschau (DIN A4)', 'Live Print Preview (A4)')}</span>
              <span>{t('Genau so erscheint das Dokument im Druck & PDF', 'This matches how the document prints & exports to PDF')}</span>
            </div>
            <div className="max-h-[68vh] overflow-y-auto rounded-xl bg-slate-200/70 dark:bg-slate-900/70 p-3 sm:p-5">
              <ApprovalSheetDocument
                year={year}
                regionLabel={regionLabel}
                workDaysLabel={workDaysLabel}
                scorecard={scorecard}
                carryoverDays={carryoverDays}
                entries={entries}
                config={draft}
                isPreview
              />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
