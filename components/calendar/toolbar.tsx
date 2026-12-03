'use client'

import { useRef } from 'react'
import {
  ChevronLeft, ChevronRight, Sparkles, Download, Upload, Printer,
  Settings2, MoreHorizontal, Clipboard, FileJson, CalendarDays,
  Trash2, Undo2, Share2, Trophy, FileText, Tag,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import type { CalendarBusyStatus, CalendarSensitivity, EntryType, VacationEntry, LocalConfig } from '@/types'
import {
  exportToCSV, downloadFile,
  exportToJSON, exportToICS, parseImportFile,
  exportConfigJSON, parseConfigJSON,
} from '@/lib/export'
import { formatDays, type FlexSummary } from '@/lib/vacation-accounting'
import { useLanguage } from '@/components/i18n/language-provider'

export interface SharedPlanStatSummary {
  id: string
  label: string
  color: string
  used: number
  total: number
  remaining: number
  workDaysLabel?: string
  isDifferentWorkWeek?: boolean
  isLive?: boolean
}

interface ToolbarProps {
  year: number
  onYearChange: (year: number) => void
  selectedType: EntryType
  onTypeChange: (type: EntryType) => void
  showHeatmap: boolean
  onToggleHeatmap: (val: boolean) => void
  showPublicHolidays: boolean
  onTogglePublicHolidays: (val: boolean) => void
  showSchoolHolidays: boolean
  onToggleSchoolHolidays: (val: boolean) => void
  showBridgeDays: boolean
  onToggleBridgeDays: (val: boolean) => void
  vacationDaysUsed: number
  vacationDaysTotal: number
  workDays?: number[]
  workDaysLabel?: string
  flex: FlexSummary
  remainingWorkDays: number
  sharedPlanSummaries?: SharedPlanStatSummary[]
  canUndo: boolean
  onUndo: () => void
  entries: VacationEntry[]
  holidayDates?: Iterable<string>
  preferences: Record<string, unknown>
  localConfig?: LocalConfig | null
  activeOverlaysCount?: number
  onOpenSuggestions: () => void
  onOpenRename?: () => void
  onOpenClipboardExport?: () => void
  onOpenShare?: () => void
  onOpenSubscribe?: () => void
  onOpenScorecard?: () => void
  onPrintCalendar?: () => void
  onPrintRequestSheet?: () => void
  onImport: (data: { vacations: Array<{ date: string; type: string; title?: string }>; preferences?: Record<string, unknown> }) => void
  onImportConfig?: (config: Record<string, unknown>) => void
  onReset: () => void
}

export function Toolbar({
  year, onYearChange, selectedType, onTypeChange,
  showHeatmap, onToggleHeatmap,
  showPublicHolidays, onTogglePublicHolidays,
  showSchoolHolidays, onToggleSchoolHolidays,
  showBridgeDays, onToggleBridgeDays,
  vacationDaysUsed, vacationDaysTotal, workDays, workDaysLabel,
  flex, remainingWorkDays, sharedPlanSummaries = [],
  canUndo, onUndo,
  entries, holidayDates, preferences, localConfig,
  activeOverlaysCount = 0,
  onOpenSuggestions, onOpenRename, onOpenClipboardExport, onOpenShare, onOpenSubscribe,
  onOpenScorecard, onPrintCalendar, onPrintRequestSheet,
  onImport, onImportConfig, onReset,
}: ToolbarProps) {
  const { language, t } = useLanguage()
  const remaining = vacationDaysTotal - vacationDaysUsed
  const fileInputRef = useRef<HTMLInputElement>(null)
  const configInputRef = useRef<HTMLInputElement>(null)

  const handleExportCSV = () => {
    const activeWorkDays = workDays ?? localConfig?.workDays ?? (preferences?.workDays as number[] | undefined)
    downloadFile(exportToCSV(entries, { onlyWorkdays: true, workDays: activeWorkDays }), `urlaubsplaner-${year}.csv`)
  }

  const handleExportJSON = () => {
    downloadFile(exportToJSON(entries, preferences), `urlaubsplaner-${year}.json`, 'application/json')
  }

  const handleExportICS = () => {
    const activeWorkDays = workDays ?? localConfig?.workDays ?? (preferences?.workDays as number[] | undefined)
    const feedCategories = Array.isArray(preferences?.feedCategories)
      ? preferences.feedCategories.filter((c): c is string => typeof c === 'string')
      : undefined
    const feedBusyStatus = typeof preferences?.feedBusyStatus === 'string'
      ? (preferences.feedBusyStatus as CalendarBusyStatus)
      : undefined
    const feedSensitivity = typeof preferences?.feedSensitivity === 'string'
      ? (preferences.feedSensitivity as CalendarSensitivity)
      : undefined
    const feedIncludeVacationTitles = typeof preferences?.feedIncludeVacationTitles === 'boolean'
      ? preferences.feedIncludeVacationTitles
      : undefined
    const feedCustomSummary = typeof preferences?.feedCustomSummary === 'string'
      ? preferences.feedCustomSummary
      : undefined

    downloadFile(
      exportToICS(entries, {
        workDays: activeWorkDays,
        holidayDates,
        categories: feedCategories,
        busyStatus: feedBusyStatus,
        sensitivity: feedSensitivity,
        includeVacationTitles: feedIncludeVacationTitles,
        customSummary: feedCustomSummary,
      }),
      `urlaubsplaner-${year}.ics`,
      'text/calendar',
    )
  }

  const handleExportConfig = () => {
    const configData = localConfig ?? preferences
    downloadFile(exportConfigJSON(configData as Record<string, unknown>), 'urlaubsplaner_config.json', 'application/json')
  }

  const handlePrint = () => window.print()

  const handleReset = () => {
    if (confirm(t('Möchtest du wirklich alle Planungen aller Jahre löschen?', 'Do you really want to delete all planned entries for all years?'))) onReset()
  }

  const handleImportClick = () => fileInputRef.current?.click()
  const handleConfigImportClick = () => configInputRef.current?.click()

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const content = ev.target?.result as string
      const data = parseImportFile(content)
      if (data) onImport(data)
      else alert(t('Die Datei enthält keine gültigen Urlaubsplaner-Daten.', 'The file does not contain valid Vacation Planner data.'))
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleConfigImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const content = ev.target?.result as string
      const data = parseConfigJSON(content)
      if (data && onImportConfig) onImportConfig(data)
      else if (!data) alert(t('Die Datei enthält keine gültige Konfiguration.', 'The file does not contain a valid configuration.'))
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm print:hidden">
      <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:gap-2.5">
        {/* Year Navigation */}
        <div className="grid grid-cols-[2.25rem_1fr_2.25rem] items-center gap-1 md:flex md:w-auto">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onYearChange(year - 1)} aria-label={t('Vorheriges Jahr', 'Previous year')}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-center text-lg font-bold md:w-14">{year}</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onYearChange(year + 1)} aria-label={t('Nächstes Jahr', 'Next year')}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="hidden h-5 w-px bg-border md:block" />

        {/* Entry Type Selector with Hotkey Hints & Matching Calendar Colors */}
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-4 md:flex" role="group" aria-label={t('Eintragstyp auswählen', 'Select entry type')}>
          <Button
            size="sm"
            variant={selectedType === 'vacation' ? 'default' : 'outline'}
            onClick={() => onTypeChange('vacation')}
            aria-pressed={selectedType === 'vacation'}
            title={t('Urlaub eintragen (Tastenkürzel: U oder 1)', 'Mark vacation (shortcut: U or 1)')}
            className={`h-8 px-2.5 ${selectedType === 'vacation' ? 'bg-blue-600 hover:bg-blue-700 text-white border-transparent' : ''}`}
          >
            {t('Urlaub', 'Vacation')} <span className="hidden sm:inline text-[11px] opacity-80">(U)</span>
          </Button>
          <Button
            size="sm"
            variant={selectedType === 'gleittag' ? 'default' : 'outline'}
            onClick={() => onTypeChange('gleittag')}
            aria-pressed={selectedType === 'gleittag'}
            title={t('Gleittag eintragen (Tastenkürzel: G oder 2)', 'Mark flex day (shortcut: G or 2)')}
            className={`h-8 px-2.5 ${selectedType === 'gleittag' ? 'bg-purple-600 hover:bg-purple-700 text-white border-transparent' : ''}`}
          >
            {t('Gleittag', 'Flex day')} <span className="hidden sm:inline text-[11px] opacity-80">(G)</span>
          </Button>
          <Button
            size="sm"
            variant={selectedType === 'special' ? 'default' : 'outline'}
            onClick={() => onTypeChange('special')}
            aria-pressed={selectedType === 'special'}
            title={t('Sonderurlaub / Frei / Schichtfrei eintragen (Tastenkürzel: S oder 3)', 'Mark special leave / off-shift (shortcut: S or 3)')}
            className={`h-8 px-2.5 ${selectedType === 'special' ? 'bg-cyan-600 hover:bg-cyan-700 text-white border-transparent' : ''}`}
          >
            {t('Sonderurlaub', 'Special')} <span className="hidden sm:inline text-[11px] opacity-80">(S)</span>
          </Button>
          <Button
            size="sm"
            variant={selectedType === 'note' ? 'default' : 'outline'}
            onClick={() => onTypeChange('note')}
            aria-pressed={selectedType === 'note'}
            title={t('Notiz eintragen (Tastenkürzel: N oder 4)', 'Add note (shortcut: N or 4)')}
            className={`h-8 px-2.5 ${selectedType === 'note' ? 'bg-slate-500 hover:bg-slate-600 text-white dark:bg-slate-600 dark:hover:bg-slate-500 border-transparent' : ''}`}
          >
            {t('Notiz', 'Note')} <span className="hidden sm:inline text-[11px] opacity-80">(N)</span>
          </Button>
        </div>

        <div className="hidden h-5 w-px bg-border md:block" />

        {/* Actions */}
        <TooltipProvider delayDuration={0}>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="icon" variant="outline" className="h-8 w-8" onClick={onUndo} disabled={!canUndo} aria-label={t('Rückgängig', 'Undo')} title={t('Letzte Änderung rückgängig machen (Strg+Z)', 'Undo last change (Ctrl+Z)')}>
              <Undo2 className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="default" onClick={onOpenSuggestions} className="h-8 gap-1.5 px-2.5">
              <Sparkles className="h-3.5 w-3.5" />
              {t('Planen', 'Plan')}
            </Button>
            {onOpenRename && (
              <Button size="sm" variant="outline" onClick={onOpenRename} className="h-8 gap-1.5 px-2.5" title={t('Eingetragene Urlaube & Zeiträume benennen', 'Name planned vacations & ranges')}>
                <Tag className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t('Benennen', 'Label')}</span>
              </Button>
            )}
            {onOpenShare && (
              <Button size="sm" variant="outline" onClick={onOpenShare} className="h-8 gap-1.5 px-2.5">
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('Teilen', 'Share')}</span>
                {activeOverlaysCount > 0 && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {activeOverlaysCount}
                  </Badge>
                )}
              </Button>
            )}
            {onOpenSubscribe && (
              <Button size="sm" variant="outline" onClick={onOpenSubscribe} className="h-8 gap-1.5 px-2.5" title={t('Mit Google Kalender, Apple oder Outlook verbinden', 'Connect with Google Calendar, Apple, or Outlook')}>
                <CalendarDays className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t('Kalender-Abo', 'Calendar Feed')}</span>
              </Button>
            )}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="outline" className="h-8 w-8" aria-label={t('Weitere Aktionen', 'More actions')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                  {t('Weitergeben & Kopieren', 'Share & Copy')}
                </div>
                <DropdownMenuItem onClick={onOpenClipboardExport}>
                  <Clipboard className="h-4 w-4 text-primary" />
                  <div className="flex flex-col">
                    <span>{t('Text kopieren / Vorlagen…', 'Copy text / Templates…')}</span>
                    <span className="text-[11px] text-muted-foreground">{t('Mit Vorschau & Filter (E-Mail, Chat, Tabelle)', 'With preview & filters (email, chat, table)')}</span>
                  </div>
                </DropdownMenuItem>
                {onOpenShare && (
                  <DropdownMenuItem onClick={onOpenShare}>
                    <Share2 className="h-4 w-4 text-primary" />
                    <div className="flex flex-col">
                      <span>{t('Urlaub teilen & einblenden…', 'Share & overlay plans…')}</span>
                      <span className="text-[11px] text-muted-foreground">{t('Link für Partner, Team oder Mitbearbeitung', 'Link for partner, team, or live co-editing')}</span>
                    </div>
                  </DropdownMenuItem>
                )}
                {onOpenSubscribe && (
                  <DropdownMenuItem onClick={onOpenSubscribe}>
                    <CalendarDays className="h-4 w-4 text-primary" />
                    <div className="flex flex-col">
                      <span>{t('Kalender abonnieren…', 'Subscribe to calendar…')}</span>
                      <span className="text-[11px] text-muted-foreground">{t('Google Kalender, Apple & Outlook', 'Google Calendar, Apple & Outlook')}</span>
                    </div>
                  </DropdownMenuItem>
                )}
                {onOpenScorecard && (
                  <DropdownMenuItem onClick={onOpenScorecard}>
                    <Trophy className="h-4 w-4 text-amber-500" />
                    <div className="flex flex-col">
                      <span>{t('Urlaubs-Score teilen (Story-Bild)…', 'Share Vacation Score (image)…')}</span>
                      <span className="text-[11px] text-muted-foreground">{t('X Tage Urlaub → Y Tage frei als Grafik', 'X days leave → Y days off summary card')}</span>
                    </div>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={onPrintCalendar ?? handlePrint}>
                  <Printer className="h-4 w-4" />
                  <div className="flex flex-col">
                    <span>{t('Jahreskalender drucken / PDF (A4)', 'Print year calendar / PDF (A4)')}</span>
                    <span className="text-[11px] text-muted-foreground">{t('Alle 12 Monate + Urlaubsblöcke auf 1 Seite', 'All 12 months + leave blocks on 1 page')}</span>
                  </div>
                </DropdownMenuItem>
                {onPrintRequestSheet && (
                  <DropdownMenuItem onClick={onPrintRequestSheet}>
                    <FileText className="h-4 w-4 text-primary" />
                    <div className="flex flex-col">
                      <span>{t('Urlaubsantrag für Vorgesetzte (A4)…', 'Leave request form (A4)…')}</span>
                      <span className="text-[11px] text-muted-foreground">{t('Formblatt mit KW, Netto-Tagen & Unterschrift', 'Form with week numbers, net days & signature')}</span>
                    </div>
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator />
                <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">
                  {t(`Datei-Export (${year})`, `File export (${year})`)}
                </div>
                <DropdownMenuItem onClick={handleExportCSV}>
                  <Download className="h-4 w-4" />
                  <span>{t('CSV-Tabelle (Excel)', 'CSV spreadsheet (Excel)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportICS}>
                  <CalendarDays className="h-4 w-4" />
                  <span>{t('ICS-Kalenderdatei (.ics)', 'ICS calendar file (.ics)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportJSON}>
                  <FileJson className="h-4 w-4" />
                  <span>{t('Komplett-Backup (.json)', 'Full backup (.json)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportConfig}>
                  <Settings2 className="h-4 w-4" />
                  <span>{t('Einstellungen exportieren', 'Export settings')}</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator />
                <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">
                  {t('Datei-Import', 'File import')}
                </div>
                <DropdownMenuItem onClick={handleImportClick}>
                  <Upload className="h-4 w-4" />
                  <span>{t('Planung importieren (.json)', 'Import plan (.json)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleConfigImportClick}>
                  <Settings2 className="h-4 w-4" />
                  <span>{t('Einstellungen importieren (.json)', 'Import settings (.json)')}</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleReset} className="text-red-500 focus:text-red-600">
                  <Trash2 className="h-4 w-4" />
                  <span>{t('Planung zurücksetzen', 'Reset plan')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImportFile} />
          <input ref={configInputRef} type="file" accept=".json" className="hidden" onChange={handleConfigImportFile} />
        </TooltipProvider>

        {/* Toggles */}
        <div className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4 md:ml-auto md:flex md:flex-wrap md:items-center md:gap-2.5">
          <label className="flex min-h-9 md:min-h-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5">
            <Switch checked={showHeatmap} onCheckedChange={onToggleHeatmap} />
            <span className="min-w-0 truncate text-muted-foreground">{t('Heatmap', 'Heatmap')}</span>
          </label>
          <label className="flex min-h-9 md:min-h-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5">
            <Switch checked={showPublicHolidays} onCheckedChange={onTogglePublicHolidays} />
            <span className="min-w-0 truncate text-muted-foreground">{t('Feiertage', 'Holidays')}</span>
          </label>
          <label className="flex min-h-9 md:min-h-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5">
            <Switch checked={showSchoolHolidays} onCheckedChange={onToggleSchoolHolidays} />
            <span className="min-w-0 truncate text-muted-foreground">{t('Schulferien', 'School breaks')}</span>
          </label>
          <label className="flex min-h-9 md:min-h-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5">
            <Switch checked={showBridgeDays} onCheckedChange={onToggleBridgeDays} />
            <span className="min-w-0 truncate text-muted-foreground">{t('Brückentage', 'Bridge days')}</span>
          </label>
        </div>
      </div>

      {/* Prominent Stats & Vacation Budget Progress Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/60 pt-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{t('Urlaubsbudget:', 'Vacation budget:')}</span>
          <div className="flex items-center gap-2">
            <div
              className="h-2.5 w-24 sm:w-36 overflow-hidden rounded-full bg-muted border border-border/60"
              role="progressbar"
              aria-valuenow={Math.round(vacationDaysUsed)}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, Math.round(vacationDaysTotal))}
              aria-label={t('Verplantes Urlaubsbudget', 'Planned vacation budget')}
            >
              <div
                className={`h-full transition-all ${
                  remaining < 0
                    ? 'bg-red-500'
                    : remaining <= 3
                      ? 'bg-emerald-500'
                      : 'bg-blue-600'
                }`}
                style={{
                  width: `${
                    vacationDaysTotal > 0
                      ? Math.min(100, Math.max(0, Math.round((vacationDaysUsed / vacationDaysTotal) * 100)))
                      : 0
                  }%`,
                }}
              />
            </div>
            <Badge
              variant={remaining < 0 ? 'destructive' : 'default'}
              className="px-1.5 py-0 text-[11px] bg-blue-600 hover:bg-blue-600 text-white"
            >
              {formatDays(vacationDaysUsed, language)} / {formatDays(vacationDaysTotal, language)} {t('verplant', 'planned')}
            </Badge>
            <Badge
              variant={remaining < 0 ? 'destructive' : 'secondary'}
              className={`px-1.5 py-0 text-[11px] font-semibold ${
                remaining >= 0
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                  : ''
              }`}
            >
              {remaining >= 0 ? `${formatDays(remaining, language)} ${t('noch frei', 'left')}` : `${formatDays(Math.abs(remaining), language)} ${t('über Budget', 'over budget')}`}
            </Badge>
          </div>
          {workDaysLabel && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
              {workDaysLabel}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{flex.unit === 'hours' ? t('Gleitstunden:', 'Flex hours:') : t('Gleittage:', 'Flex days:')}</span>
          <Badge variant={flex.total !== undefined && flex.used > flex.total ? 'destructive' : 'secondary'} className="px-1.5 py-0 text-[11px]">
            {formatDays(flex.used, language)}{flex.total !== undefined && `/${formatDays(flex.total, language)}`}{flex.unit === 'hours' && ' h'}
          </Badge>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{t('Verbleibende Arbeitstage:', 'Remaining workdays:')}</span>
          <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">{remainingWorkDays}</Badge>
        </div>

        {/* Partner / Shared Plan Remaining Vacation Claim directly in the Year View stats bar */}
        {sharedPlanSummaries.map(sp => (
          <div key={sp.id} className="flex items-center gap-1.5 border-l border-border/70 pl-3">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: sp.color }}
              aria-hidden="true"
            />
            {sp.isLive && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0"
                title={t('Echtzeit-Synchronisierung aktiv', 'Live sync active')}
                aria-hidden="true"
              />
            )}
            <span className="font-medium truncate max-w-36">{sp.label}:</span>
            <Badge
              variant={sp.remaining < 0 ? 'destructive' : 'outline'}
              className="px-1.5 py-0 text-[11px]"
              style={{ borderColor: `${sp.color}66` }}
            >
              {formatDays(sp.used, language)}/{formatDays(sp.total, language)}
            </Badge>
            <span className="text-muted-foreground">({formatDays(sp.remaining, language)} {t('übrig', 'left')})</span>
            {sp.workDaysLabel && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                {sp.workDaysLabel}
              </Badge>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
