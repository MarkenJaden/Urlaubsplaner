'use client'

import { useState, useMemo, useEffect } from 'react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Clipboard, Check, Download, Mail, List, Table, MessageSquare, FileSpreadsheet, Calendar } from 'lucide-react'
import { formatCustomClipboardExport, downloadFile, type ClipboardFormat } from '@/lib/export'
import type { VacationEntry } from '@/types'

interface ClipboardExportDialogProps {
  open: boolean
  onClose: () => void
  entries: VacationEntry[]
  year: number
  vacationDaysUsed: number
  vacationDaysTotal: number
  workDays?: number[]
}

export function ClipboardExportDialog({
  open,
  onClose,
  entries,
  year,
  vacationDaysUsed,
  vacationDaysTotal,
  workDays,
}: ClipboardExportDialogProps) {
  const { t } = useLanguage()
  const [formatType, setFormatType] = useState<ClipboardFormat>('compact_periods')
  const [includeVacations, setIncludeVacations] = useState(true)
  const [includeGleittage, setIncludeGleittage] = useState(true)
  const [includeSpecial, setIncludeSpecial] = useState(true)
  const [includeNotes, setIncludeNotes] = useState(false)
  const [includeTitles, setIncludeTitles] = useState(true)
  const [includeWeekNumbers, setIncludeWeekNumbers] = useState(true)
  const [includeWeekdays, setIncludeWeekdays] = useState(true)
  const [includeSummary, setIncludeSummary] = useState(true)
  const [onlyFuture, setOnlyFuture] = useState(false)
  const [onlyWorkdays, setOnlyWorkdays] = useState(true)
  const [recipientName, setRecipientName] = useState('')
  const [senderName, setSenderName] = useState('')
  const [customPreview, setCustomPreview] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const generatedText = useMemo(
    () =>
      formatCustomClipboardExport(entries, {
        format: formatType,
        includeVacations,
        includeGleittage,
        includeSpecial,
        includeNotes,
        includeTitles,
        includeWeekNumbers,
        includeWeekdays,
        includeSummary,
        onlyFuture,
        onlyWorkdays,
        workDays,
        year,
        vacationDaysUsed,
        vacationDaysTotal,
        recipientName,
        senderName,
      }),
    [
      entries,
      formatType,
      includeVacations,
      includeGleittage,
      includeSpecial,
      includeNotes,
      includeTitles,
      includeWeekNumbers,
      includeWeekdays,
      includeSummary,
      onlyFuture,
      onlyWorkdays,
      workDays,
      year,
      vacationDaysUsed,
      vacationDaysTotal,
      recipientName,
      senderName,
    ],
  )

  useEffect(() => {
    setCustomPreview(null)
  }, [generatedText])

  const finalText = customPreview ?? generatedText

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(finalText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      void fetch('/api/analytics/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'export' }),
      }).catch(() => {})
    } catch {
      // Fallback
    }
  }

  const handleDownloadTxt = () => {
    downloadFile(finalText, `urlaubsplanung-${year}.txt`, 'text/plain;charset=utf-8')
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-xl font-bold">
          <Clipboard className="h-5 w-5 text-primary" /> {t(`Text-Export & Zwischenablage (${year})`, `Text export & clipboard (${year})`)}
        </DialogTitle>
        <p className="text-sm text-muted-foreground mb-3">
          {t(
            'Stelle genau ein, welche Einträge in welchem Format kopiert werden sollen – ideal für Vorgesetzte, HR, E-Mail oder Chat.',
            'Choose exactly which entries and format to copy – ideal for managers, HR, email, or chat.',
          )}
        </p>

        {/* Format-Auswahl */}
        <div className="mb-4 space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('1. Format & Vorlage wählen', '1. Choose format & template')}
          </span>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {([
              { id: 'compact_periods', icon: Calendar, label: t('Zeiträume (Kompakt)', 'Periods (Compact)'), desc: t('04.05. – 08.05. (5 Tage)', 'May 4 – May 8 (5 days)') },
              { id: 'email_boss', icon: Mail, label: t('E-Mail an Vorgesetzte', 'Email to manager'), desc: t('Fertiges Anschreiben', 'Ready-to-send letter') },
              { id: 'markdown_table', icon: Table, label: t('Markdown-Tabelle', 'Markdown table'), desc: t('Für Teams, Notion, GitHub', 'For Teams, Notion, GitHub') },
              { id: 'chat_short', icon: MessageSquare, label: t('Chat / WhatsApp', 'Chat / WhatsApp'), desc: t('Kurzformat mit Emojis', 'Short format with emojis') },
              { id: 'single_days', icon: List, label: t('Einzelne Tage', 'Single days'), desc: t('Jeder Tag als eigene Zeile', 'Each day on its own line') },
              { id: 'excel_tsv', icon: FileSpreadsheet, label: t('Excel (Direkt einfügen)', 'Excel (Direct paste)'), desc: t('Tab-getrennt für Strg+V', 'Tab-separated for Ctrl+V') },
            ] as const).map(item => {
              const Icon = item.icon
              const active = formatType === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFormatType(item.id)}
                  aria-pressed={active}
                  className={`flex flex-col items-start rounded-lg border p-2.5 text-left transition-colors ${
                    active ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'hover:bg-muted/60'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    <Icon className="h-3.5 w-3.5 text-primary" /> {item.label}
                  </span>
                  <span className="mt-0.5 text-[10px] text-muted-foreground">{item.desc}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* E-Mail Zusatzfelder */}
        {formatType === 'email_boss' && (
          <div className="mb-4 grid grid-cols-1 gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2 text-xs">
            <label className="space-y-1">
              <span className="text-muted-foreground block">{t('Empfänger / Anrede (optional)', 'Recipient / Salutation (optional)')}</span>
              <input
                type="text"
                placeholder={t('z.B. Frau Müller / liebes Team', 'e.g. Ms. Smith / Dear team')}
                value={recipientName}
                onChange={e => setRecipientName(e.target.value)}
                className="w-full rounded border bg-background px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground block">{t('Dein Name für Grußformel (optional)', 'Your name for sign-off (optional)')}</span>
              <input
                type="text"
                placeholder={t('z.B. Jan', 'e.g. Alex')}
                value={senderName}
                onChange={e => setSenderName(e.target.value)}
                className="w-full rounded border bg-background px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>
        )}

        {/* Inhalts-Filter */}
        <div className="mb-4 space-y-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('2. Was soll enthalten sein?', '2. What should be included?')}
          </span>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeVacations} onCheckedChange={setIncludeVacations} />
              <span>🌴 {t('Urlaub', 'Vacation')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeGleittage} onCheckedChange={setIncludeGleittage} />
              <span>⏰ {t('Gleittage', 'Flex days')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeSpecial} onCheckedChange={setIncludeSpecial} />
              <span>✨ {t('Sonderurlaub', 'Special leave')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeNotes} onCheckedChange={setIncludeNotes} />
              <span>📝 {t('Notizen', 'Notes')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeTitles} onCheckedChange={setIncludeTitles} />
              <span>{t('Titel / Hinweise', 'Titles / Notes')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeWeekNumbers} onCheckedChange={setIncludeWeekNumbers} />
              <span>{t('Kalenderwochen', 'Calendar weeks')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeWeekdays} onCheckedChange={setIncludeWeekdays} />
              <span>{t('Wochentage', 'Weekdays')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={includeSummary} onCheckedChange={setIncludeSummary} />
              <span>{t('Gesamt-Statistik', 'Total summary')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
              <Switch checked={onlyFuture} onCheckedChange={setOnlyFuture} />
              <span>{t('Nur ab heute', 'From today only')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 col-span-2 sm:col-span-4 bg-muted/20">
              <Switch checked={onlyWorkdays} onCheckedChange={setOnlyWorkdays} />
              <span className="font-medium">
                {t('Nur tatsächliche Arbeitstage (Wochenenden & freie Tage ausblenden)', 'Actual workdays only (hide weekends & non-working days)')}
              </span>
            </label>
          </div>
        </div>

        {/* Live-Vorschau */}
        <div className="mb-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="clipboard-preview-textarea" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('3. Live-Vorschau (kann bei Bedarf direkt angepasst werden)', '3. Live preview (can be edited directly if needed)')}
            </label>
            {customPreview !== null && (
              <button
                type="button"
                onClick={() => setCustomPreview(null)}
                className="text-xs text-primary hover:underline"
              >
                {t('Vorschau zurücksetzen', 'Reset preview')}
              </button>
            )}
          </div>
          <textarea
            id="clipboard-preview-textarea"
            rows={8}
            value={finalText}
            onChange={e => setCustomPreview(e.target.value)}
            className="w-full rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleDownloadTxt}>
            <Download className="h-4 w-4" /> {t('Als .txt herunterladen', 'Download as .txt')}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('Schließen', 'Close')}
            </Button>
            <Button type="button" onClick={handleCopy}>
              {copied ? <Check className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}
              {copied ? t('In Zwischenablage kopiert!', 'Copied to clipboard!') : t('In Zwischenablage kopieren', 'Copy to clipboard')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
