'use client'

import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/components/i18n/language-provider'
import type { AppLanguage } from '@/types'

export function LanguageFlag({ language, className = 'h-3.5 w-5' }: { language: AppLanguage; className?: string }) {
  const clipId = useId()

  if (language === 'de') {
    return (
      <svg
        viewBox="0 0 5 3"
        aria-hidden="true"
        className={`${className} shrink-0 rounded-[2px] ring-1 ring-black/10 dark:ring-white/15`}
      >
        <rect width="5" height="1" y="0" fill="#000000" />
        <rect width="5" height="1" y="1" fill="#DD0000" />
        <rect width="5" height="1" y="2" fill="#FFCE00" />
      </svg>
    )
  }

  return (
    <svg
      viewBox="0 0 60 30"
      aria-hidden="true"
      className={`${className} shrink-0 rounded-[2px] ring-1 ring-black/10 dark:ring-white/15`}
    >
      <clipPath id={clipId}>
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#FFFFFF" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" strokeWidth="2.5" />
        <path d="M30,0 v30 M0,15 h60" stroke="#FFFFFF" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  )
}

export function LanguageToggle() {
  const { language, setLanguage, t } = useLanguage()
  const next = language === 'de' ? 'en' : 'de'
  const label = t('Switch to English (EN)', 'Auf Deutsch wechseln (DE)')

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={() => setLanguage(next)}
      title={label}
      aria-label={label}
      className="h-9 w-9"
    >
      <LanguageFlag language={language} />
    </Button>
  )
}
