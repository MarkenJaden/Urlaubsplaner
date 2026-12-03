'use client'

import { Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/components/i18n/language-provider'

export function LanguageToggle() {
  const { language, setLanguage, t } = useLanguage()
  const next = language === 'de' ? 'en' : 'de'
  const label = t('Switch to English (EN)', 'Auf Deutsch wechseln (DE)')

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => setLanguage(next)}
      title={label}
      aria-label={label}
      className="h-9 gap-1 px-2 text-xs font-semibold uppercase"
    >
      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{language}</span>
    </Button>
  )
}
