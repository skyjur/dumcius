export type PwaLocale = 'lt' | 'en';
export type PwaOS =
  | 'ios'
  | 'android'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'chromeos'
  | 'unknown';
export type PwaBrowser =
  | 'chrome'
  | 'edge'
  | 'safari'
  | 'firefox'
  | 'samsung'
  | 'opera'
  | 'chromium'
  | 'embedded'
  | 'unknown';
export type PwaGuideKey =
  | 'android'
  | 'firefoxAndroid'
  | 'samsung'
  | 'androidOther'
  | 'iosChrome'
  | 'iosOther'
  | 'firefoxWindows'
  | 'embedded'
  | 'ios'
  | 'chrome'
  | 'edge'
  | 'mac'
  | 'other';

export interface PwaCopy {
  title: string;
  close: string;
  install: string;
  os: string;
  browser: string;
  language: string;
  otherOS: string;
  otherBrowser: string;
  intro: string;
  fallback: string;
  visual: string;
  platforms: Record<PwaGuideKey, string[]>;
}

export const copy: Record<PwaLocale, PwaCopy> = {
  en: {
    title: 'Install app',
    close: 'Close',
    install: 'Install now in this browser',
    os: 'Operating system',
    browser: 'Browser',
    language: 'Language',
    otherOS: 'Other / unknown',
    otherBrowser: 'Other / unknown',
    intro:
      'Install this website for easy access from your home screen or app launcher.',
    fallback:
      'If the installation option is missing, open this page in a supported browser. Menu names may vary by version and language.',
    visual: 'Illustrated guide',
    platforms: {
      android: [
        'Android · Chrome',
        'Open the browser menu (⋮).',
        'Choose Add to home screen, then Install if offered.',
        'Confirm installation.',
      ],
      firefoxAndroid: [
        'Android · Firefox',
        'Open the Firefox menu (⋮).',
        'Choose Install or Add to Home Screen, if offered.',
        'Confirm the home screen addition.',
      ],
      samsung: [
        'Android · Samsung Internet',
        'Open the browser menu (☰).',
        'Choose Add page to → Home screen, or Install if offered.',
        'Confirm the addition.',
      ],
      androidOther: [
        'Android · Other browsers',
        'Open the browser menu and look for Install app or Add to Home screen.',
        'If neither is available, open this page in Chrome.',
      ],
      iosChrome: [
        'iPhone / iPad · Chrome',
        'Tap Share next to the address bar.',
        'Choose Add to Home Screen, if offered.',
        'Confirm with Add. If unavailable, open this page in Safari.',
      ],
      iosOther: [
        'iPhone / iPad · Other browsers',
        'Open Share or your browser menu.',
        'Look for Add to Home Screen.',
        'If unavailable, open this page in Safari and use Share → Add to Home Screen.',
      ],
      firefoxWindows: [
        'Windows · Firefox',
        'Look for the web app icon in the address bar.',
        'Select the option to add the site as an app, if available.',
        'If unavailable, use Chrome or Edge.',
      ],
      embedded: [
        'In-app browser',
        'Open the browser menu and choose Open in browser, if available.',
        'Use Safari on iPhone/iPad or Chrome on Android, then follow that browser’s installation instructions.',
      ],
      ios: [
        'iPhone / iPad · Safari',
        'Open this page in Safari and tap Share.',
        'Choose Add to Home Screen.',
        'If offered, enable Open as Web App, then tap Add.',
      ],
      chrome: [
        'Computer · Chrome',
        'Open the browser menu (⋮).',
        'Choose Cast, save, and share → Install page as app (or the install icon in the address bar).',
        'Confirm installation.',
      ],
      edge: [
        'Computer · Edge',
        'Open the browser menu (…).',
        'Choose Apps → Install this site as an app, or use the install icon in the address bar.',
        'Confirm installation.',
      ],
      mac: [
        'Mac · Safari',
        'Open the website in Safari.',
        'Choose Share → Add to Dock (if available).',
        'Confirm with Add.',
      ],
      other: [
        'Other browsers',
        'Look for Install app or Add to Home screen in the browser menu.',
        'If not available, try Chrome, Edge or Safari on a supported device.',
      ],
    },
  },
  lt: {
    title: 'Įdiegti programėlę',
    close: 'Uždaryti',
    install: 'Įdiegti šioje naršyklėje',
    os: 'Operacinė sistema',
    browser: 'Naršyklė',
    language: 'Kalba',
    otherOS: 'Kita / nežinoma',
    otherBrowser: 'Kita / nežinoma',
    intro:
      'Įdiekite svetainę kaip programėlę, kad galėtumėte ją lengvai atverti iš pradžios ekrano ir naudoti be interneto.',
    fallback:
      'Jei diegimo parinkties nėra, atverkite šį puslapį palaikomoje naršyklėje. Meniu pavadinimai gali skirtis pagal versiją ir kalbą.',
    visual: 'Vaizdinė instrukcija',
    platforms: {
      android: [
        'Android · Chrome',
        'Atverkite naršyklės meniu (⋮).',
        'Pasirinkite „Pridėti prie pagrindinio ekrano“, tada „Įdiegti“, jei siūloma.',
        'Patvirtinkite diegimą.',
      ],
      firefoxAndroid: [
        'Android · Firefox',
        'Atverkite „Firefox“ meniu (⋮).',
        'Pasirinkite „Įdiegti“ arba „Pridėti prie pradžios ekrano“, jei siūloma.',
        'Patvirtinkite pridėjimą.',
      ],
      samsung: [
        'Android · Samsung Internet',
        'Atverkite naršyklės meniu (☰).',
        'Pasirinkite „Add page to“ → „Home screen“ arba „Įdiegti“, jei siūloma.',
        'Patvirtinkite pridėjimą.',
      ],
      androidOther: [
        'Android · Kitos naršyklės',
        'Naršyklės meniu ieškokite „Įdiegti programą“ arba „Pridėti prie pradžios ekrano“.',
        'Jei parinkčių nėra, atverkite puslapį „Chrome“.',
      ],
      iosChrome: [
        'iPhone / iPad · Chrome',
        'Bakstelėkite „Bendrinti“ prie adreso juostos.',
        'Pasirinkite „Pridėti prie pradžios ekrano“, jei siūloma.',
        'Patvirtinkite pasirinkę „Pridėti“. Jei parinkties nėra, atverkite puslapį „Safari“.',
      ],
      iosOther: [
        'iPhone / iPad · Kitos naršyklės',
        'Atverkite bendrinimo arba naršyklės meniu.',
        'Ieškokite „Pridėti prie pradžios ekrano“.',
        'Jei parinkties nėra, atverkite puslapį „Safari“ ir rinkitės „Bendrinti“ → „Pridėti prie pradžios ekrano“.',
      ],
      firefoxWindows: [
        'Windows · Firefox',
        'Adreso juostoje ieškokite internetinės programėlės piktogramos.',
        'Pasirinkite pridėti svetainę kaip programėlę, jei ši parinktis yra.',
        'Jei parinkties nėra, naudokite „Chrome“ arba „Edge“.',
      ],
      embedded: [
        'Programėlės vidinė naršyklė',
        'Naršyklės meniu pasirinkite „Atverti naršyklėje“, jei siūloma.',
        'iPhone / iPad naudokite „Safari“, o Android – „Chrome“ ir vykdykite tos naršyklės diegimo nurodymus.',
      ],
      ios: [
        'iPhone / iPad · Safari',
        'Atverkite puslapį „Safari“ ir bakstelėkite „Bendrinti“.',
        'Pasirinkite „Pridėti prie pradžios ekrano“.',
        'Jei siūloma, įjunkite „Open as Web App“ ir bakstelėkite „Pridėti“.',
      ],
      chrome: [
        'Kompiuteris · Chrome',
        'Atverkite naršyklės meniu (⋮).',
        'Pasirinkite „Cast, save, and share“ → „Install page as app“ arba diegimo piktogramą adreso juostoje.',
        'Patvirtinkite diegimą.',
      ],
      edge: [
        'Kompiuteris · Edge',
        'Atverkite naršyklės meniu (…).',
        'Pasirinkite „Apps“ → „Install this site as an app“ arba diegimo piktogramą adreso juostoje.',
        'Patvirtinkite diegimą.',
      ],
      mac: [
        'Mac · Safari',
        'Atverkite svetainę „Safari“.',
        'Pasirinkite „Bendrinti“ → „Add to Dock“, jei ši parinktis yra.',
        'Patvirtinkite pasirinkę „Add“.',
      ],
      other: [
        'Kitos naršyklės',
        'Naršyklės meniu ieškokite „Įdiegti programą“ arba „Pridėti prie pradžios ekrano“.',
        'Jei tokios parinkties nėra, išbandykite „Chrome“, „Edge“ arba „Safari“ palaikomame įrenginyje.',
      ],
    },
  },
};

export function guideFor(os: PwaOS, browser: PwaBrowser): PwaGuideKey {
  let guide: PwaGuideKey = 'other';
  if (browser === 'embedded') guide = 'embedded';
  else if (os === 'ios')
    guide =
      browser === 'safari'
        ? 'ios'
        : browser === 'chrome'
          ? 'iosChrome'
          : 'iosOther';
  else if (os === 'android') {
    const androidMap: Partial<Record<PwaBrowser, PwaGuideKey>> = {
      chrome: 'android',
      firefox: 'firefoxAndroid',
      samsung: 'samsung',
    };
    guide = androidMap[browser] || 'androidOther';
  } else if (browser === 'edge') guide = 'edge';
  else if (browser === 'chrome' || browser === 'chromium') guide = 'chrome';
  else if (os === 'macos' && browser === 'safari') guide = 'mac';
  else if (os === 'windows' && browser === 'firefox') guide = 'firefoxWindows';
  return guide;
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
    brands?: Array<{ brand: string }>;
  };
}

export function detectEnvironment(nav: NavigatorWithUAData = navigator): {
  os: PwaOS;
  browser: PwaBrowser;
  locale: PwaLocale;
  guide: PwaGuideKey;
} {
  const ua = nav.userAgent || '';
  const platform = nav.userAgentData?.platform || nav.platform || '';
  const brands = (nav.userAgentData?.brands || []).map((x) => x.brand).join(' ');

  const os: PwaOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Mac/i.test(platform) && nav.maxTouchPoints > 1)
      ? 'ios'
      : /Android/i.test(`${ua} ${platform}`)
        ? 'android'
        : /CrOS|Chrome OS/i.test(`${ua} ${platform}`)
          ? 'chromeos'
          : /Win/i.test(platform) || /Windows/i.test(ua)
            ? 'windows'
            : /Mac/i.test(`${platform} ${ua}`)
              ? 'macos'
              : /Linux/i.test(`${platform} ${ua}`)
                ? 'linux'
                : 'unknown';

  const browser: PwaBrowser =
    /FBAN|FBAV|Instagram|MicroMessenger|Line\/|; wv\)|WebView/i.test(ua)
      ? 'embedded'
      : /Edg(?:A|iOS)?\//i.test(ua) || /Microsoft Edge/i.test(brands)
        ? 'edge'
        : /SamsungBrowser/i.test(ua)
          ? 'samsung'
          : /Firefox|FxiOS/i.test(ua)
            ? 'firefox'
            : /OPR\/|OPiOS/i.test(ua)
              ? 'opera'
              : /Chrome\/|CriOS/i.test(ua) || /Google Chrome/i.test(brands)
                ? 'chrome'
                : /Safari\//i.test(ua) && /Version\//i.test(ua)
                  ? 'safari'
                  : /Chromium/i.test(`${ua} ${brands}`)
                    ? 'chromium'
                    : 'unknown';

  const langs = [...(nav.languages || []), nav.language || 'lt']
    .map((x) => x.toLowerCase().split(/[-_]/)[0]);
  const locale: PwaLocale = langs.includes('en') && !langs.includes('lt') ? 'en' : 'lt';

  return { os, browser, locale, guide: guideFor(os, browser) };
}

export const osNames: Record<PwaOS, string> = {
  ios: 'iOS / iPadOS',
  android: 'Android',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  chromeos: 'ChromeOS',
  unknown: '',
};

export const browserNames: Record<PwaBrowser, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  safari: 'Safari',
  firefox: 'Firefox',
  samsung: 'Samsung Internet',
  opera: 'Opera',
  chromium: 'Chromium',
  embedded: 'In-app browser',
  unknown: '',
};

export const choices: Record<PwaOS, PwaBrowser[]> = {
  ios: ['safari', 'chrome', 'edge', 'firefox', 'opera', 'embedded', 'unknown'],
  android: [
    'chrome',
    'samsung',
    'firefox',
    'edge',
    'opera',
    'chromium',
    'embedded',
    'unknown',
  ],
  windows: ['edge', 'chrome', 'firefox', 'opera', 'chromium', 'embedded', 'unknown'],
  macos: ['safari', 'chrome', 'edge', 'firefox', 'opera', 'chromium', 'embedded', 'unknown'],
  linux: ['chrome', 'firefox', 'edge', 'opera', 'chromium', 'embedded', 'unknown'],
  chromeos: ['chrome', 'chromium', 'firefox', 'edge', 'opera', 'embedded', 'unknown'],
  unknown: Object.keys(browserNames) as PwaBrowser[],
};

export const actions: Record<PwaLocale, Record<PwaGuideKey, string>> = {
  lt: {
    android: 'Įdiegti / Pridėti prie ekrano',
    firefoxAndroid: 'Įdiegti / Pridėti prie ekrano',
    samsung: 'Add page to → Home screen',
    androidOther: 'Įdiegti / Pridėti prie ekrano',
    ios: 'Pridėti prie pradžios ekrano',
    iosChrome: 'Pridėti prie pradžios ekrano',
    iosOther: 'Pridėti prie pradžios ekrano',
    chrome: 'Install page as app',
    edge: 'Apps → Install this site as an app',
    mac: 'Add to Dock',
    firefoxWindows: 'Pridėti kaip programėlę',
    embedded: 'Atverti naršyklėje',
    other: 'Įdiegti programą',
  },
  en: {
    android: 'Install / Add to home screen',
    firefoxAndroid: 'Install / Add to Home Screen',
    samsung: 'Add page to → Home screen',
    androidOther: 'Install / Add to Home Screen',
    ios: 'Add to Home Screen',
    iosChrome: 'Add to Home Screen',
    iosOther: 'Add to Home Screen',
    chrome: 'Install page as app',
    edge: 'Apps → Install this site as an app',
    mac: 'Add to Dock',
    firefoxWindows: 'Add as a web app',
    embedded: 'Open in browser',
    other: 'Install app',
  },
};
