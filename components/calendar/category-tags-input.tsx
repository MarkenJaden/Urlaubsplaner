'use client'

import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Button } from '@/components/ui/button'

const EXAMPLE_CATEGORIES_DE = ['Urlaub', 'Holiday', 'Abwesend', 'Out of Office', 'Gleittag', 'Homeoffice']
const EXAMPLE_CATEGORIES_EN = ['Vacation', 'Holiday', 'Out of Office', 'Time Off', 'Leave', 'Remote']

interface CategoryTagsInputProps {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  disabled?: boolean
  compact?: boolean
  maxItems?: number
}

export function CategoryTagsInput({
  value,
  onChange,
  placeholder,
  disabled = false,
  compact = false,
  maxItems = 15,
}: CategoryTagsInputProps) {
  const { language, t } = useLanguage()
  const [draft, setDraft] = useState('')
  const examples = language === 'en' ? EXAMPLE_CATEGORIES_EN : EXAMPLE_CATEGORIES_DE

  function commitRaw(raw: string) {
    if (disabled) return
    const parts = raw
      .split(/[,;\n]+/)
      .map(s => s.replace(/[\u0000-\u001F\u007F]/g, '').trim())
      .filter(s => s.length > 0 && s.length <= 60)
    if (parts.length === 0) {
      setDraft('')
      return
    }
    const next = [...value]
    const seen = new Set(next)
    for (const part of parts) {
      if (next.length >= maxItems) break
      if (!seen.has(part)) {
        seen.add(part)
        next.push(part)
      }
    }
    if (next.length !== value.length) {
      onChange(next)
    }
    setDraft('')
  }

  function removeCategory(cat: string) {
    if (disabled) return
    onChange(value.filter(item => item !== cat))
  }

  function addExample(cat: string) {
    if (disabled || value.includes(cat) || value.length >= maxItems) return
    onChange([...value, cat])
  }

  const unusedExamples = examples.filter(ex => !value.includes(ex))

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-background p-2">
        {value.map(cat => (
          <span
            key={cat}
            className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-foreground"
          >
            <span>{cat}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => removeCategory(cat)}
              aria-label={t(`Kategorie ${cat} entfernen`, `Remove category ${cat}`)}
              className="rounded-full p-0.5 text-muted-foreground hover:bg-background/80 hover:text-foreground disabled:opacity-50"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}

        <div className="flex min-w-[160px] flex-1 items-center gap-1">
          <input
            type="text"
            value={draft}
            disabled={disabled || value.length >= maxItems}
            maxLength={60}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                e.preventDefault()
                commitRaw(draft)
              } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
                e.preventDefault()
                onChange(value.slice(0, -1))
              }
            }}
            onBlur={() => {
              if (draft.trim()) commitRaw(draft)
            }}
            placeholder={
              value.length >= maxItems
                ? t('Maximum erreicht (15)', 'Limit reached (15)')
                : placeholder ?? t('Kategorie eingeben + Enter (z.B. Urlaub, Holiday…)', 'Type category + Enter (e.g. Vacation, Holiday…)')
            }
            className={`w-full bg-transparent outline-none ${compact ? 'h-7 text-xs' : 'h-8 text-xs'}`}
          />
          {draft.trim() && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              onMouseDown={e => {
                // Prevent input blur before click handler commits once
                e.preventDefault()
                commitRaw(draft)
              }}
              className="h-6 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3 mr-0.5" />
              {t('Hinzufügen', 'Add')}
            </Button>
          )}
        </div>
      </div>

      {unusedExamples.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>{t('Beispiele (anklicken oder eigene tippen):', 'Examples (click or type your own):')}</span>
          {unusedExamples.map(ex => (
            <button
              key={ex}
              type="button"
              disabled={disabled || value.length >= maxItems}
              onClick={() => addExample(ex)}
              className="rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-50"
            >
              + {ex}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
