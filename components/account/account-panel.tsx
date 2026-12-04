'use client'

import { useEffect, useState } from 'react'
import { signIn, signOut } from 'next-auth/react'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, LogOut, Trash2, Eye, EyeOff, Link2, Unlink, CheckCircle2, Fingerprint, ShieldCheck, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/components/i18n/language-provider'
import type { PasskeyInfo } from '@/types'

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4)
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const buffer = new ArrayBuffer(raw.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function AccountPanel({
  username,
  email: initialEmail,
  hasLocalAccount,
  totpEnabled: initialTotpEnabled = false,
  passkeys: initialPasskeys = [],
  googleLinked = false,
  githubLinked = false,
  googleOAuthEnabled = false,
  githubOAuthEnabled = false,
}: {
  username?: string | null
  email?: string | null
  hasLocalAccount: boolean
  totpEnabled?: boolean
  passkeys?: PasskeyInfo[]
  googleLinked?: boolean
  githubLinked?: boolean
  googleOAuthEnabled?: boolean
  githubOAuthEnabled?: boolean
}) {
  const queryClient = useQueryClient()
  const { language, t } = useLanguage()
  const [login, setLogin] = useState(username ?? '')
  const [email, setEmail] = useState(initialEmail ?? '')
  const [password, setPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [recoveryKey, setRecoveryKey] = useState('')
  const [message, setMessage] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [busy, setBusy] = useState(false)

  // Passkeys & 2FA state
  const [passkeyName, setPasskeyName] = useState('')
  const [totpSetupSecret, setTotpSetupSecret] = useState('')
  const [totpOtpauthUri, setTotpOtpauthUri] = useState('')
  const [totpCodeInput, setTotpCodeInput] = useState('')
  const [totpDisableCode, setTotpDisableCode] = useState('')

  useEffect(() => {
    if (username !== undefined) setLogin(username ?? '')
  }, [username])

  useEffect(() => {
    if (initialEmail !== undefined) setEmail(initialEmail ?? '')
  }, [initialEmail])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const linked = params.get('linked')
      if (linked === 'google' || linked === 'github') {
        const provider = linked === 'google' ? 'Google' : 'GitHub'
        setSuccessMsg(t(`Dein Konto wurde erfolgreich mit ${provider} verknüpft.`, `Your account has been linked with ${provider}.`))
        void queryClient.invalidateQueries({ queryKey: ['profile'] })
      }
    }
  }, [queryClient, t])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const response = await fetch('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: login, email, password, currentPassword }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (data.recoveryKey) {
        setRecoveryKey(data.recoveryKey)
      } else {
        setSuccessMsg(t('Benutzername und E-Mail-Adresse wurden gespeichert.', 'Username and email address saved.'))
        await queryClient.invalidateQueries({ queryKey: ['profile'] })
      }
      setPassword('')
      setCurrentPassword('')
    } catch (error) {
      setMessage(error instanceof Error ? errMsg(error) : t('Verbindung fehlgeschlagen.', 'Connection failed.'))
    } finally {
      setBusy(false)
    }
  }

  function errMsg(err: Error) {
    return err.message || t('Ein Fehler ist aufgetreten.', 'An error occurred.')
  }

  async function linkProvider(provider: 'google' | 'github') {
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const res = await fetch('/api/account/oauth', { method: 'POST' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || t('Verknüpfung konnte nicht gestartet werden.', 'Could not start account linking.'))
      }
      await signIn(provider, { callbackUrl: `/settings?linked=${provider}` })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('Verknüpfung fehlgeschlagen.', 'Linking failed.'))
      setBusy(false)
    }
  }

  async function unlinkProvider(provider: 'google' | 'github') {
    const label = provider === 'google' ? 'Google' : 'GitHub'
    if (!confirm(t(`Verknüpfung mit ${label} wirklich aufheben?`, `Really unlink ${label}?`))) return
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const res = await fetch('/api/account/oauth', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Trennen fehlgeschlagen.', 'Unlinking failed.'))
      setSuccessMsg(t(`Verknüpfung mit ${label} wurde getrennt.`, `${label} unlinked.`))
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('Trennen fehlgeschlagen.', 'Unlinking failed.'))
    } finally {
      setBusy(false)
    }
  }

  async function logoutEverywhere() {
    setBusy(true)
    try {
      const response = await fetch('/api/account/sessions', { method: 'DELETE' })
      if (!response.ok) throw new Error(t('Abmeldung fehlgeschlagen.', 'Sign out failed.'))
      await signOut({ callbackUrl: '/login' })
    } catch {
      setMessage(t('Abmeldung fehlgeschlagen. Bitte erneut versuchen.', 'Sign out failed. Please try again.'))
      setBusy(false)
    }
  }

  async function deleteAccount() {
    if (!confirm(t('Konto und alle gespeicherten Planungen dauerhaft löschen? Diese Aktion kann nicht rückgängig gemacht werden.', 'Permanently delete your account and all saved plans? This action cannot be undone.'))) return
    setBusy(true)
    try {
      const response = await fetch('/api/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: currentPassword, confirmation: 'DELETE' }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      await signOut({ callbackUrl: '/' })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('Löschung fehlgeschlagen.', 'Deletion failed.'))
      setBusy(false)
    }
  }

  async function registerNewPasskey() {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) {
      setMessage(t('Dein Browser unterstützt keine Passkeys (WebAuthn).', 'Your browser does not support passkeys (WebAuthn).'))
      return
    }
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const optRes = await fetch('/api/account/passkeys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register_options' }),
      })
      const optData = await optRes.json()
      if (!optRes.ok) throw new Error(optData.error || t('Passkey-Optionen konnten nicht geladen werden.', 'Could not load passkey options.'))

      const createOptions: PublicKeyCredentialCreationOptions = {
        challenge: base64UrlToUint8Array(optData.challenge),
        rp: { id: optData.rpId, name: optData.rpName || 'Urlaubsplaner' },
        user: {
          id: base64UrlToUint8Array(optData.user.id),
          name: optData.user.name,
          displayName: optData.user.displayName,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
        timeout: 60000,
        excludeCredentials: (optData.excludeCredentials ?? []).map((c: { id: string }) => ({
          type: 'public-key' as const,
          id: base64UrlToUint8Array(c.id),
        })),
      }

      const cred = (await navigator.credentials.create({
        publicKey: createOptions,
      })) as PublicKeyCredential | null
      if (!cred) throw new Error(t('Kein Passkey erstellt.', 'No passkey created.'))

      const attResp = cred.response as AuthenticatorAttestationResponse
      const spkiBuffer = typeof attResp.getPublicKey === 'function' ? attResp.getPublicKey() : null
      if (!spkiBuffer) {
        throw new Error(t('Dein Browser unterstützt getPublicKey() für WebAuthn nicht. Bitte nutze einen aktuellen Browser.', 'Your browser does not support getPublicKey() for WebAuthn. Please use a modern browser.'))
      }
      const alg = typeof attResp.getPublicKeyAlgorithm === 'function' ? attResp.getPublicKeyAlgorithm() : -7
      const transports = typeof attResp.getTransports === 'function' ? attResp.getTransports() : []

      const verifyRes = await fetch('/api/account/passkeys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register_verify',
          token: optData.token,
          credentialId: arrayBufferToBase64Url(cred.rawId),
          publicKeySpki: arrayBufferToBase64Url(spkiBuffer),
          clientDataJSON: arrayBufferToBase64Url(attResp.clientDataJSON),
          authenticatorData: arrayBufferToBase64Url(attResp.getAuthenticatorData()),
          algorithm: alg,
          transports,
          name: passkeyName.trim() || undefined,
        }),
      })
      const verifyData = await verifyRes.json()
      if (!verifyRes.ok) throw new Error(verifyData.error || t('Passkey konnte nicht gespeichert werden.', 'Could not save passkey.'))

      setPasskeyName('')
      setSuccessMsg(t('Passkey erfolgreich hinterlegt! Du kannst dich ab sofort per FaceID / TouchID / Gerät anmelden.', 'Passkey registered! You can now sign in using FaceID / TouchID / device.'))
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setMessage(t('Passkey-Erstellung wurde abgebrochen.', 'Passkey creation was cancelled.'))
      } else {
        setMessage(error instanceof Error ? error.message : t('Passkey-Erstellung fehlgeschlagen.', 'Passkey creation failed.'))
      }
    } finally {
      setBusy(false)
    }
  }

  async function removePasskey(id: string, name: string) {
    if (!confirm(t(`Passkey „${name}“ wirklich entfernen?`, `Really remove passkey "${name}"?`))) return
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const res = await fetch('/api/account/passkeys', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Löschen fehlgeschlagen.', 'Deletion failed.'))
      setSuccessMsg(t(`Passkey „${name}“ wurde entfernt.`, `Passkey "${name}" removed.`))
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('Löschen fehlgeschlagen.', 'Deletion failed.'))
    } finally {
      setBusy(false)
    }
  }

  async function startTotpSetup() {
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const res = await fetch('/api/account/totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'setup' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('2FA-Einrichtung fehlgeschlagen.', '2FA setup failed.'))
      setTotpSetupSecret(data.secret)
      setTotpOtpauthUri(data.otpauthUri)
      setTotpCodeInput('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('2FA-Einrichtung fehlgeschlagen.', '2FA setup failed.'))
    } finally {
      setBusy(false)
    }
  }

  async function confirmTotpEnable() {
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const res = await fetch('/api/account/totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enable', code: totpCodeInput.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Code ungültig.', 'Invalid code.'))
      setTotpSetupSecret('')
      setTotpOtpauthUri('')
      setTotpCodeInput('')
      setSuccessMsg(t('Zwei-Faktor-Authentifizierung (2FA) ist jetzt aktiv.', 'Two-factor authentication (2FA) is now active.'))
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('2FA konnte nicht aktiviert werden.', 'Could not enable 2FA.'))
    } finally {
      setBusy(false)
    }
  }

  async function disableTotp() {
    setBusy(true)
    setMessage('')
    setSuccessMsg('')
    try {
      const res = await fetch('/api/account/totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'disable',
          code: totpDisableCode.trim(),
          password: currentPassword,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('2FA konnte nicht deaktiviert werden.', 'Could not disable 2FA.'))
      setTotpDisableCode('')
      setSuccessMsg(t('Zwei-Faktor-Authentifizierung (2FA) wurde deaktiviert.', 'Two-factor authentication (2FA) disabled.'))
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('Deaktivieren fehlgeschlagen.', 'Failed to disable.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      {message && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
          {message}
        </p>
      )}

      {successMsg && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {successMsg}
        </p>
      )}

      {/* Card 1: Credentials */}
      <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <KeyRound className="h-5 w-5" /> {t('Zugangsdaten', 'Credentials')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {hasLocalAccount
              ? t(
                  `Angemeldet als ${username || initialEmail || 'Nutzer'}. Du kannst dich mit Benutzername, E-Mail-Adresse oder verknüpften Anbietern anmelden.`,
                  `Signed in as ${username || initialEmail || 'user'}. You can sign in using your username, email address, or linked providers.`,
                )
              : t(
                  'Du bist über einen Social-Login angemeldet. Du kannst hier zusätzlich einen Benutzernamen und ein Passwort einrichten.',
                  'You are signed in with a social provider. You can also set a username and password here.',
                )}
          </p>
        </div>

        {recoveryKey ? (
          <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
            <p className="text-sm">
              {t(
                'Speichere deinen neuen Wiederherstellungsschlüssel im Passwortmanager. Der bisherige Schlüssel und alle bisherigen Sitzungen sind jetzt ungültig.',
                'Save your new recovery key in your password manager. Your previous key and all existing sessions are now invalid.',
              )}
            </p>
            <textarea
              aria-label={t('Neuer Wiederherstellungsschlüssel', 'New recovery key')}
              readOnly
              value={recoveryKey}
              className="w-full rounded-lg border bg-muted p-3 font-mono text-sm"
            />
            <Button onClick={() => signOut({ callbackUrl: '/login' })}>
              {t('Schlüssel gespeichert · neu anmelden', 'Key saved · sign in again')}
            </Button>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-foreground block">{t('Benutzername', 'Username')}</span>
                <span className="text-xs text-muted-foreground block mt-0.5">
                  {t('Mindestens 3 Zeichen', 'At least 3 characters')}
                </span>
                <input
                  required
                  minLength={3}
                  maxLength={32}
                  autoComplete="username"
                  value={login}
                  onChange={e => setLogin(e.target.value)}
                  className="mt-1.5 min-h-11 w-full rounded-lg border bg-background px-3 text-sm"
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-foreground block">{t('E-Mail-Adresse', 'Email address')}</span>
                <span className="text-xs text-muted-foreground block mt-0.5">
                  {t('Für Login, Reset & Google-Verknüpfung', 'For login, reset & Google linking')}
                </span>
                <input
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  placeholder={t('name@beispiel.de', 'name@example.com')}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="mt-1.5 min-h-11 w-full rounded-lg border bg-background px-3 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {hasLocalAccount && (
                <label className="block text-sm">
                  <span className="font-medium text-foreground block">{t('Aktuelles Passwort', 'Current password')}</span>
                  <span className="text-xs text-muted-foreground block mt-0.5">
                    {t('Zur Bestätigung von Änderungen erforderlich', 'Required to confirm changes')}
                  </span>
                  <div className="relative mt-1.5">
                    <input
                      required
                      type={showCurrentPassword ? 'text' : 'password'}
                      maxLength={128}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={e => setCurrentPassword(e.target.value)}
                      className="min-h-11 w-full rounded-lg border bg-background pl-3 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword(v => !v)}
                      aria-label={showCurrentPassword ? t('Aktuelles Passwort verbergen', 'Hide current password') : t('Aktuelles Passwort anzeigen', 'Show current password')}
                      title={showCurrentPassword ? t('Passwort verbergen', 'Hide password') : t('Passwort anzeigen', 'Show password')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                    >
                      {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>
              )}

              <label className={`block text-sm ${hasLocalAccount ? '' : 'sm:col-span-2'}`}>
                <span className="font-medium text-foreground block">
                  {hasLocalAccount ? t('Neues Passwort', 'New password') : t('Passwort festlegen', 'Set password')}
                </span>
                <span className="text-xs text-muted-foreground block mt-0.5">
                  {hasLocalAccount
                    ? t('Optional – leer lassen zum Behalten', 'Optional – leave blank to keep current')
                    : t('Mindestens 6 Zeichen', 'At least 6 characters')}
                </span>
                <div className="relative mt-1.5">
                  <input
                    required={!hasLocalAccount}
                    type={showNewPassword ? 'text' : 'password'}
                    minLength={6}
                    maxLength={128}
                    autoComplete="new-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="min-h-11 w-full rounded-lg border bg-background pl-3 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(v => !v)}
                    aria-label={showNewPassword ? t('Neues Passwort verbergen', 'Hide new password') : t('Neues Passwort anzeigen', 'Show new password')}
                    title={showNewPassword ? t('Passwort verbergen', 'Hide password') : t('Passwort anzeigen', 'Show password')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>
            </div>

            <div>
              <Button disabled={busy} type="submit">
                {hasLocalAccount ? t('Zugangsdaten speichern', 'Save credentials') : t('Lokales Passwort & Benutzername einrichten', 'Set local password & username')}
              </Button>
            </div>
          </form>
        )}
      </section>

      {/* Card 2: Linked Accounts */}
      <section className="space-y-3 rounded-xl border bg-card p-5 sm:p-6">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Link2 className="h-4 w-4 text-primary" />
            {t('Verknüpfte Konten', 'Linked Accounts')}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(
              'Verknüpfe dein Konto mit Google oder GitHub für den 1-Klick-Login. Bei übereinstimmender E-Mail-Adresse wird Google auch beim Login automatisch verknüpft.',
              'Link your account with Google or GitHub for 1-click sign-in. If your email matches your Google email, it links automatically on sign-in.',
            )}
          </p>
        </div>

        <div className="space-y-2.5">
          {/* Google Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z" />
              </svg>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Google</div>
                <div className={`text-xs ${googleLinked ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                  {googleLinked ? t('Verknüpft', 'Linked') : googleOAuthEnabled ? t('Nicht verknüpft', 'Not linked') : t('Vom Admin nicht aktiviert', 'Disabled by admin')}
                </div>
              </div>
            </div>
            {googleLinked ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || (!hasLocalAccount && !githubLinked)}
                onClick={() => void unlinkProvider('google')}
                className="h-9 shrink-0 text-xs text-destructive hover:text-destructive"
                title={!hasLocalAccount && !githubLinked ? t('Richte erst ein Passwort ein, bevor du Google trennst', 'Set a password before unlinking Google') : t('Google-Verknüpfung trennen', 'Unlink Google')}
              >
                <Unlink className="h-3.5 w-3.5 mr-1.5" /> {t('Trennen', 'Unlink')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !googleOAuthEnabled}
                onClick={() => void linkProvider('google')}
                className="h-9 shrink-0 text-xs"
              >
                <Link2 className="h-3.5 w-3.5 mr-1.5" /> {t('Verknüpfen', 'Link')}
              </Button>
            )}
          </div>

          {/* GitHub Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <svg className="h-5 w-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11.05 11.05 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.24 2.75.12 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              <div className="min-w-0">
                <div className="text-sm font-semibold">GitHub</div>
                <div className={`text-xs ${githubLinked ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                  {githubLinked ? t('Verknüpft', 'Linked') : githubOAuthEnabled ? t('Nicht verknüpft', 'Not linked') : t('Vom Admin nicht aktiviert', 'Disabled by admin')}
                </div>
              </div>
            </div>
            {githubLinked ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || (!hasLocalAccount && !googleLinked)}
                onClick={() => void unlinkProvider('github')}
                className="h-9 shrink-0 text-xs text-destructive hover:text-destructive"
                title={!hasLocalAccount && !googleLinked ? t('Richte erst ein Passwort ein, bevor du GitHub trennst', 'Set a password before unlinking GitHub') : t('GitHub-Verknüpfung trennen', 'Unlink GitHub')}
              >
                <Unlink className="h-3.5 w-3.5 mr-1.5" /> {t('Trennen', 'Unlink')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !githubOAuthEnabled}
                onClick={() => void linkProvider('github')}
                className="h-9 shrink-0 text-xs"
              >
                <Link2 className="h-3.5 w-3.5 mr-1.5" /> {t('Verknüpfen', 'Link')}
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Card 3: Security (Passkeys & 2FA) */}
      <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Fingerprint className="h-4 w-4 text-primary" />
            {t('Passkeys & Zwei-Faktor-Authentifizierung (2FA)', 'Passkeys & Two-Factor Authentication (2FA)')}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(
              'Melde dich per Fingerabdruck, Gesichtserkennung (FaceID / TouchID / Windows Hello) oder Sicherheitsschlüssel ohne Passwort an – oder schütze deinen Passwort-Login zusätzlich mit einer Authenticator-App.',
              'Sign in passwordlessly with fingerprint, FaceID / TouchID / Windows Hello, or security key — or protect your password login with an authenticator app.',
            )}
          </p>
        </div>

        {/* Passkeys */}
        <div className="space-y-3 rounded-lg border bg-background p-4">
          <div>
            <div className="text-sm font-semibold">{t('Passkeys (Passwortloser Login)', 'Passkeys (Passwordless sign-in)')}</div>
            <div className="text-xs text-muted-foreground">
              {initialPasskeys.length === 0
                ? t('Noch kein Passkey hinterlegt', 'No passkey registered yet')
                : t(`${initialPasskeys.length} Passkey(s) aktiv`, `${initialPasskeys.length} passkey(s) active`)}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              maxLength={60}
              value={passkeyName}
              onChange={e => setPasskeyName(e.target.value)}
              placeholder={t('Gerätename (z.B. iPhone, MacBook)', 'Device name (e.g. iPhone, MacBook)')}
              className="min-h-9 flex-1 min-w-0 rounded-lg border bg-background px-3 text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void registerNewPasskey()}
              className="h-9 shrink-0 text-xs gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('Passkey hinzufügen', 'Add passkey')}
            </Button>
          </div>

          {initialPasskeys.length > 0 && (
            <div className="divide-y border-t pt-2 text-xs">
              {initialPasskeys.map(pk => (
                <div key={pk.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium text-foreground">{pk.name}</span>
                    <span className="ml-2 text-[11px] text-muted-foreground">
                      {t('Hinzugefügt am', 'Added on')} {new Date(pk.createdAt).toLocaleDateString(language === 'en' ? 'en-US' : 'de-DE')}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void removePasskey(pk.id, pk.name)}
                    className="h-8 px-2.5 text-xs text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    {t('Entfernen', 'Remove')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* TOTP 2FA */}
        <div className="space-y-3 rounded-lg border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                {t('Authenticator-App (TOTP 2FA)', 'Authenticator App (TOTP 2FA)')}
              </div>
              <div className={`mt-0.5 text-xs ${initialTotpEnabled ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                {initialTotpEnabled
                  ? t('Aktiviert (6-stelliger Code beim Passwort-Login erforderlich)', 'Enabled (6-digit code required on password login)')
                  : t('Optional – schützt die Anmeldung mit Benutzername & Passwort', 'Optional – protects username & password sign-in')}
              </div>
            </div>
            {!initialTotpEnabled && !totpSetupSecret && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void startTotpSetup()}
                className="h-9 shrink-0 text-xs"
              >
                {t('2FA einrichten', 'Set up 2FA')}
              </Button>
            )}
          </div>

          {totpSetupSecret && !initialTotpEnabled && (
            <div className="space-y-2.5 border-t pt-3 text-xs">
              <p className="text-muted-foreground">
                {t(
                  '1. Öffne deine Authenticator-App (z.B. Google Authenticator, Apple Passwörter, Bitwarden, Ente Auth, Aegis) und füge diesen Setup-Schlüssel hinzu:',
                  '1. Open your authenticator app (e.g. Google Authenticator, Apple Passwords, Bitwarden, Ente Auth, Aegis) and add this setup key:',
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded border bg-muted px-2.5 py-1.5 font-mono text-xs select-all">
                  {totpSetupSecret}
                </code>
                {totpOtpauthUri && (
                  <a
                    href={totpOtpauthUri}
                    className="text-primary underline font-medium text-xs"
                  >
                    {t('In Authenticator-App öffnen', 'Open in authenticator app')}
                  </a>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder={t('6-stelliger Code', '6-digit code')}
                  value={totpCodeInput}
                  onChange={e => setTotpCodeInput(e.target.value)}
                  className="h-9 w-40 rounded-lg border bg-background px-3 font-mono text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || totpCodeInput.trim().length < 6}
                  onClick={() => void confirmTotpEnable()}
                  className="h-9 text-xs"
                >
                  {t('Code prüfen & 2FA aktivieren', 'Verify code & enable 2FA')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setTotpSetupSecret('')
                    setTotpOtpauthUri('')
                  }}
                  className="h-9 text-xs"
                >
                  {t('Abbrechen', 'Cancel')}
                </Button>
              </div>
            </div>
          )}

          {initialTotpEnabled && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder={t('Aktueller 6-stelliger 2FA-Code', 'Current 6-digit 2FA code')}
                value={totpDisableCode}
                onChange={e => setTotpDisableCode(e.target.value)}
                className="h-9 w-48 rounded-lg border bg-background px-3 font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || (!totpDisableCode.trim() && !currentPassword)}
                onClick={() => void disableTotp()}
                className="h-9 text-xs text-destructive hover:text-destructive"
              >
                {t('2FA deaktivieren', 'Disable 2FA')}
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Card 4: Sessions & Danger Zone */}
      <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold">{t('Aktive Sitzungen', 'Active sessions')}</div>
            <p className="text-xs text-muted-foreground">
              {t('Melde dich auf allen anderen Browsern und Geräten ab.', 'Sign out of all other browsers and devices.')}
            </p>
          </div>
          <Button disabled={busy} variant="outline" size="sm" onClick={logoutEverywhere} className="h-9 shrink-0">
            <LogOut className="h-4 w-4 mr-1.5" /> {t('Alle Geräte abmelden', 'Sign out all devices')}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-destructive">{t('Konto löschen', 'Delete account')}</div>
            <p className="text-xs text-muted-foreground">
              {hasLocalAccount
                ? t(
                    'Zum Löschen oben das aktuelle Passwort eingeben. Gespeicherte Planungen und alle Kalender-Abos werden dauerhaft gelöscht.',
                    'Enter your current password above to delete. Saved plans and all calendar feeds will be permanently deleted.',
                  )
                : t(
                    'Gespeicherte Planungen und alle Kalender-Abos werden dauerhaft gelöscht.',
                    'Saved plans and all calendar feeds will be permanently deleted.',
                  )}
            </p>
          </div>
          <Button
            disabled={busy || (hasLocalAccount && !currentPassword)}
            variant="outline"
            size="sm"
            className="h-9 shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={deleteAccount}
          >
            <Trash2 className="h-4 w-4 mr-1.5" /> {t('Konto löschen', 'Delete account')}
          </Button>
        </div>
      </section>
    </div>
  )
}
