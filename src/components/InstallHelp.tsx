import { useEffect, useMemo, useRef, useState } from 'react';
import {
  actions,
  browserNames,
  choices,
  copy,
  detectEnvironment,
  guideFor,
  osNames,
  type PwaBrowser,
  type PwaCopy,
  type PwaGuideKey,
  type PwaLocale,
  type PwaOS,
} from '../installation/pwaGuide';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  const standaloneMedia =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standaloneMedia || iosStandalone;
}

function SelectField<T extends string>({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: [T, string][];
}) {
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}

function InstallIllustration({
  guide,
  os,
  language,
  t,
  lines,
}: {
  guide: PwaGuideKey;
  os: PwaOS;
  language: PwaLocale;
  t: PwaCopy;
  lines: string[];
}) {
  const icon =
    guide.startsWith('ios') || guide === 'mac'
      ? '↑'
      : guide === 'samsung'
        ? '☰'
        : guide === 'edge'
          ? '…'
          : guide === 'firefoxWindows'
            ? '⊕'
            : '⋮';

  return (
    <div
      className="pwa-visual"
      role="img"
      aria-label={`${t.visual}: ${lines[1] ?? ''} ${lines[2] ?? ''}`}
    >
      <div
        className={
          'pwa-visual-device' +
          (os === 'android' || os === 'ios' ? ' pwa-visual-phone' : '')
        }
      >
        <div className="pwa-visual-bar">
          <span className="pwa-visual-address" />
          <div className="pwa-visual-action">{icon}</div>
        </div>
        <div className="pwa-visual-arrow">↓</div>
        <div className="pwa-visual-menu">{actions[language][guide]}</div>
      </div>
    </div>
  );
}

export function InstallHelp({
  triggerSelector = '.home-install',
}: {
  triggerSelector?: string;
}) {
  const environment = useMemo(() => detectEnvironment(), []);
  const [language, setLanguage] = useState<PwaLocale>(environment.locale);
  const [os, setOS] = useState<PwaOS>(environment.os);
  const [browser, setBrowser] = useState<PwaBrowser>(
    choices[environment.os].includes(environment.browser)
      ? environment.browser
      : choices[environment.os][0],
  );
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [installed, setInstalled] = useState(isStandaloneMode);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    document.body.classList.toggle('pwa-installed', installed);

    function onPrompt(event: Event) {
      event.preventDefault();
      if (!installed) {
        setDeferred(event as BeforeInstallPromptEvent);
      }
    }

    function onInstall() {
      setInstalled(true);
      setDeferred(null);
      dialogRef.current?.close?.();
    }

    function onTriggerClick(event: MouseEvent) {
      const target = event.target as Element | null;
      if (!target?.closest?.(triggerSelector)) return;
      event.preventDefault();
      const dlg = dialogRef.current;
      if (!installed && dlg && !dlg.open) {
        if (typeof dlg.showModal === 'function') {
          dlg.showModal();
        } else {
          dlg.setAttribute('open', '');
        }
      }
    }

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstall);
    document.addEventListener('click', onTriggerClick);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstall);
      document.removeEventListener('click', onTriggerClick);
    };
  }, [installed, triggerSelector]);

  const t = copy[language];
  const guide = guideFor(os, browser);
  const lines = t.platforms[guide];

  function closeDialog() {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (typeof dlg.close === 'function') {
      dlg.close();
    } else {
      dlg.removeAttribute('open');
    }
  }

  async function promptInstall() {
    if (!deferred || busy || installed) return;
    const event = deferred;
    setDeferred(null);
    setBusy(true);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice?.outcome === 'accepted') closeDialog();
    } catch {
      /* Keep manual instructions visible on failure. */
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="pwa-help"
      aria-labelledby="pwa-help-title"
      lang={language}
      onClick={(event) => {
        const dlg = event.currentTarget;
        if (event.target !== dlg) return;
        const rect = dlg.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          closeDialog();
        }
      }}
    >
      <div className="pwa-help-head">
        <h2 id="pwa-help-title">{t.title}</h2>
        <button
          type="button"
          className="pwa-close"
          aria-label={t.close}
          onClick={closeDialog}
        >
          ×
        </button>
      </div>
      <div className="pwa-help-body">
        <p>{t.intro}</p>
        <button
          type="button"
          className="pwa-native"
          hidden={
            installed ||
            !deferred ||
            os !== environment.os ||
            browser !== environment.browser
          }
          disabled={busy}
          onClick={promptInstall}
        >
          {t.install}
        </button>
        <div className="pwa-fields">
          <SelectField
            id="pwa-help-os"
            label={t.os}
            value={os}
            onChange={(next) => {
              setOS(next);
              if (!choices[next].includes(browser)) setBrowser(choices[next][0]);
            }}
            options={(Object.entries(osNames) as [PwaOS, string][]).map(
              ([key, name]) => [key, name || t.otherOS],
            )}
          />
          <SelectField
            id="pwa-help-browser"
            label={t.browser}
            value={browser}
            onChange={setBrowser}
            options={choices[os].map((key) => [
              key,
              key === 'embedded'
                ? language === 'lt'
                  ? 'Vidinė naršyklė'
                  : 'In-app browser'
                : browserNames[key] || t.otherBrowser,
            ])}
          />
          <SelectField
            id="pwa-help-language"
            label={t.language}
            value={language}
            onChange={setLanguage}
            options={[
              ['lt', 'Lietuvių'],
              ['en', 'English'],
            ]}
          />
        </div>
        <InstallIllustration
          guide={guide}
          os={os}
          language={language}
          t={t}
          lines={lines}
        />
        <ol>
          {lines.slice(1).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
        <p className="pwa-note">{t.fallback}</p>
      </div>
    </dialog>
  );
}
