import { useEffect, type RefObject } from "react";

export type Language = "en" | "si" | "ta";

let translations: Record<string, [string, string]> = {};
let catalog: Promise<unknown> | undefined;

const originalText = new WeakMap<Text, string>();
const lastWrittenText = new WeakMap<Text, string>();
const localizedAttributes = ["placeholder", "aria-label", "title"];
const attributeSources = new WeakMap<Element, Record<string, { source: string; written: string }>>();

const lowercaseTranslations = new Map<string, [string, string]>();

export function translateText(value: string, language: Language) {
  if (language === "en") return value;
  const match = value.match(/^(\s*)(.*?)(\s*)$/s);
  if (!match || !match[2]) return value;
  const trimmed = match[2];
  const langIdx = language === "si" ? 0 : 1;

  const exact = translations[trimmed]?.[langIdx];
  if (exact) return `${match[1]}${exact}${match[3]}`;

  const stageMatch = trimmed.match(/^Stage (\d+) intelligence$/);
  if (stageMatch) {
    const stageNum = stageMatch[1];
    const text = language === "si" ? `අදියර ${stageNum} බුද්ධි තොරතුරු` : `நிலை ${stageNum} நுண்ணறிவு`;
    return `${match[1]}${text}${match[3]}`;
  }

  const helpMatch = trimmed.match(/^See how (.+) can help you\.$/);
  if (helpMatch) {
    const label = lowercaseTranslations.get(helpMatch[1].toLowerCase())?.[langIdx] ?? helpMatch[1];
    const text = language === "si" ? `${label} ඔබට උදව් කරන ආකාරය බලන්න.` : `${label} உங்களுக்கு எவ்வாறு உதவும் என்பதைப் பாருங்கள்.`;
    return `${match[1]}${text}${match[3]}`;
  }

  const exploreMatch = trimmed.match(/^Explore (.+)\.$/);
  if (exploreMatch) {
    const label = lowercaseTranslations.get(exploreMatch[1].toLowerCase())?.[langIdx] ?? exploreMatch[1];
    const text = language === "si" ? `${label} ගවේෂණය කරන්න.` : `${label} ஆராயுங்கள்.`;
    return `${match[1]}${text}${match[3]}`;
  }

  return value;
}

export function useLocalizedDocument(language: Language, rootRef: RefObject<HTMLElement | null>, routeKey: string) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const localizeTextNode = (node: Text) => {
      if (node.parentElement?.closest("[data-user-content], [lang]:not(html), script, style, textarea, select option[value='si'], select option[value='ta']")) return;
      const current = node.nodeValue ?? "";
      if (!originalText.has(node) || (lastWrittenText.has(node) && current !== lastWrittenText.get(node))) {
        originalText.set(node, current);
      }
      const source = originalText.get(node) ?? current;
      const next = translateText(source, language);
      lastWrittenText.set(node, next);
      if (current !== next) node.nodeValue = next;
    };

    const localizeElementAttributes = (el: Element) => {
      if (el.closest("[data-user-content], [lang]:not(html)")) return;
      const previous = attributeSources.get(el) ?? {};
      for (const name of localizedAttributes) {
        const current = el.getAttribute(name);
        if (current === null) { delete previous[name]; continue; }
        const source = previous[name]?.written === current ? previous[name].source : current;
        const next = translateText(source, language);
        previous[name] = { source, written: next };
        if (current !== next) el.setAttribute(name, next);
      }
      attributeSources.set(el, previous);
    };

    const localize = (target: Node) => {
      if (target.nodeType === Node.TEXT_NODE) {
        localizeTextNode(target as Text);
        return;
      }
      if (target instanceof Element) {
        localizeElementAttributes(target);
        target.querySelectorAll("[placeholder], [aria-label], [title]").forEach(localizeElementAttributes);
      }
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode() as Text | null;
      while (node) {
        localizeTextNode(node);
        node = walker.nextNode() as Text | null;
      }
    };

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(localize);
        if (mutation.type === "characterData") localize(mutation.target);
        if (mutation.type === "attributes" && mutation.target instanceof Element) {
          localizeElementAttributes(mutation.target);
        }
      });
    });
    let active = true;
    const start = () => {
      if (!active) return;
      localize(root);
      observer.observe(root, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: localizedAttributes,
      });
    };
    if (language === "en") start();
    else {
      catalog ??= import("./localeCatalog").then((module) => {
        translations = module.translations;
        Object.entries(translations).forEach(([key, value]) => lowercaseTranslations.set(key.toLowerCase(), value));
      })
        .catch(() => { catalog = undefined; });
      void catalog.then(start);
    }
    return () => { active = false; observer.disconnect(); };
  }, [language, rootRef, routeKey]);
}
