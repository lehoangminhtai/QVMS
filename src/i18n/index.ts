import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Language } from "@/types";
import { storageService } from "@/services/data/storageService";
import enCommon from "./locales/en/common.json";
import enDashboard from "./locales/en/dashboard.json";
import enTasks from "./locales/en/tasks.json";
import enGantt from "./locales/en/gantt.json";
import enSettings from "./locales/en/settings.json";
import viCommon from "./locales/vi/common.json";
import viDashboard from "./locales/vi/dashboard.json";
import viTasks from "./locales/vi/tasks.json";
import viGantt from "./locales/vi/gantt.json";
import viSettings from "./locales/vi/settings.json";
import zhCommon from "./locales/zh-CN/common.json";
import zhDashboard from "./locales/zh-CN/dashboard.json";
import zhTasks from "./locales/zh-CN/tasks.json";
import zhGantt from "./locales/zh-CN/gantt.json";
import zhSettings from "./locales/zh-CN/settings.json";

export const LANGUAGES: { code: Language; label: string; short: string }[] = [
  { code: "vi", label: "Tiếng Việt", short: "VI" },
  { code: "zh-CN", label: "简体中文", short: "中文" },
  { code: "en", label: "English", short: "EN" },
];

const LANG_KEY = "lang";

function initialLanguage(): Language {
  const saved = storageService.get<Language>(LANG_KEY);
  if (saved && LANGUAGES.some((l) => l.code === saved)) return saved;
  const nav = navigator.language.toLowerCase();
  return nav.startsWith("vi") ? "vi" : nav.startsWith("zh") ? "zh-CN" : "en";
}

i18n.use(initReactI18next).init({
  resources: {
    en: { common: enCommon, dashboard: enDashboard, tasks: enTasks, gantt: enGantt, settings: enSettings },
    vi: { common: viCommon, dashboard: viDashboard, tasks: viTasks, gantt: viGantt, settings: viSettings },
    "zh-CN": { common: zhCommon, dashboard: zhDashboard, tasks: zhTasks, gantt: zhGantt, settings: zhSettings },
  },
  lng: initialLanguage(),
  fallbackLng: "en",
  ns: ["common", "dashboard", "tasks", "gantt", "settings"],
  defaultNS: "common",
  interpolation: { escapeValue: false },
  initAsync: false, // resources are bundled; render translated on first paint
});
document.documentElement.lang = i18n.language;

export function setLanguage(lang: Language) {
  i18n.changeLanguage(lang);
  storageService.set(LANG_KEY, lang);
  document.documentElement.lang = lang;
}

export default i18n;
