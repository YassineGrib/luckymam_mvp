import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ElementType } from "react";
import {
  Apple,
  Baby,
  BookOpen,
  Droplet,
  HeartPulse,
  Moon,
  Puzzle,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Syringe,
  Users,
} from "lucide-react";
import { collection, onSnapshot, query } from "firebase/firestore";

import { db } from "@/lib/firebase";
import { TOPIC_META, type BuiltInTopic } from "@/data/reels.mock";
import type { Lang } from "@/i18n";

/**
 * Icon keys are shared with the Flutter app (`reelCategoryIcons` in
 * lib/features/reels/models/reel_item.dart). Keep both lists in sync.
 */
export const REEL_ICONS = {
  vaccine: { icon: Syringe, label: "لقاح" },
  heart: { icon: HeartPulse, label: "قلب" },
  drop: { icon: Droplet, label: "دم" },
  family: { icon: Users, label: "عائلة" },
  baby: { icon: Baby, label: "رضيع" },
  food: { icon: Apple, label: "تغذية" },
  sleep: { icon: Moon, label: "نوم" },
  puzzle: { icon: Puzzle, label: "لعب" },
  book: { icon: BookOpen, label: "تعليم" },
  shield: { icon: ShieldCheck, label: "وقاية" },
  sparkles: { icon: Sparkles, label: "عام" },
  stethoscope: { icon: Stethoscope, label: "طب" },
} as const satisfies Record<string, { icon: ElementType; label: string }>;

export type ReelIconKey = keyof typeof REEL_ICONS;

export const REEL_ICON_KEYS = Object.keys(REEL_ICONS) as ReelIconKey[];

export type ReelCategoryDef = {
  id: string;
  labelAr: string;
  labelFr: string;
  labelEn: string;
  icon: ReelIconKey;
  order: number;
  builtIn: boolean;
};

const BUILT_IN_ICONS: Record<BuiltInTopic, ReelIconKey> = {
  vaccins: "vaccine",
  grossessehta: "heart",
  grossessediabete: "drop",
  soutienEnfants: "family",
  soinsQuotidiens: "baby",
  nutrition: "food",
};

export const BUILT_IN_CATEGORIES: ReelCategoryDef[] = (
  Object.keys(TOPIC_META) as BuiltInTopic[]
).map((id, i) => ({
  id,
  // Arabic source string doubles as the i18n key for fr/en (see tr()).
  labelAr: TOPIC_META[id].label,
  labelFr: "",
  labelEn: "",
  icon: BUILT_IN_ICONS[id],
  order: i,
  builtIn: true,
}));

export function isReelIconKey(value: unknown): value is ReelIconKey {
  return typeof value === "string" && value in REEL_ICONS;
}

/** Display label in the active language; built-ins go through tr(). */
export function categoryLabel(
  cat: Pick<ReelCategoryDef, "builtIn" | "labelAr" | "labelFr" | "labelEn" | "id">,
  lang: Lang,
  tr: (ar: string) => string,
): string {
  if (cat.builtIn) return tr(cat.labelAr);
  const preferred =
    lang === "fr" ? cat.labelFr : lang === "en" ? cat.labelEn : cat.labelAr;
  return preferred || cat.labelAr || cat.labelFr || cat.labelEn || cat.id;
}

export function categoryIcon(cat: Pick<ReelCategoryDef, "icon"> | undefined): ElementType {
  return REEL_ICONS[cat?.icon ?? "sparkles"]?.icon ?? Sparkles;
}

/** Live list: built-in categories followed by admin-managed ones. */
export function useReelCategoriesData() {
  const [custom, setCustom] = useState<ReelCategoryDef[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      query(collection(db, "reel_categories")),
      (snap) => {
        const list: ReelCategoryDef[] = snap.docs
          .filter((d) => !(d.id in TOPIC_META))
          .map((d) => {
            const data = d.data();
            const str = (v: unknown) => (typeof v === "string" ? v : "");
            return {
              id: d.id,
              labelAr: str(data.labelAr),
              labelFr: str(data.labelFr),
              labelEn: str(data.labelEn),
              icon: isReelIconKey(data.icon) ? data.icon : "sparkles",
              order: typeof data.order === "number" ? data.order : 0,
              builtIn: false,
            };
          })
          .sort((a, b) => a.order - b.order);
        setCustom(list);
        setError(null);
      },
      (err) => {
        console.error("reel_categories listener error:", err);
        setError(err.message);
      },
    );
    return unsubscribe;
  }, []);

  const categories = useMemo(() => [...BUILT_IN_CATEGORIES, ...custom], [custom]);
  const byId = useMemo(
    () => new Map(categories.map((c) => [c.id, c] as const)),
    [categories],
  );
  return { categories, byId, error };
}

type ReelCategoriesValue = ReturnType<typeof useReelCategoriesData>;

export const ReelCategoriesContext = createContext<ReelCategoriesValue | null>(null);

export function useReelCategories(): ReelCategoriesValue {
  const ctx = useContext(ReelCategoriesContext);
  if (!ctx) throw new Error("useReelCategories must be used inside ReelCategoriesContext");
  return ctx;
}
