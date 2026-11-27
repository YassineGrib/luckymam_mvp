import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { addDoc, collection, deleteDoc, doc, updateDoc } from "firebase/firestore";

import { db } from "@/lib/firebase";
import { useI18n } from "@/i18n";
import "@/i18n/pages/reels-catalog-form";
import {
  REEL_ICONS,
  REEL_ICON_KEYS,
  categoryIcon,
  categoryLabel,
  type ReelCategoryDef,
  type ReelIconKey,
} from "@/lib/reelCategories";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Draft = {
  id: string | null;
  labelAr: string;
  labelFr: string;
  labelEn: string;
  icon: ReelIconKey;
};

const EMPTY_DRAFT: Draft = { id: null, labelAr: "", labelFr: "", labelEn: "", icon: "sparkles" };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: ReelCategoryDef[];
  /** Number of reels per category id, used to block deleting a category in use. */
  usage: Record<string, number>;
}

export function ReelCategoriesDialog({ open, onOpenChange, categories, usage }: Props) {
  const { tr, lang, dir } = useI18n();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const custom = categories.filter((c) => !c.builtIn);
  const editing = draft.id !== null;

  function handleOpenChange(next: boolean) {
    if (!next) {
      setDraft(EMPTY_DRAFT);
      setError(null);
    }
    onOpenChange(next);
  }

  function startEdit(cat: ReelCategoryDef) {
    setError(null);
    setDraft({
      id: cat.id,
      labelAr: cat.labelAr,
      labelFr: cat.labelFr,
      labelEn: cat.labelEn,
      icon: cat.icon,
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const labelAr = draft.labelAr.trim();
    if (!labelAr) {
      setError(tr("اسم الفئة بالعربية مطلوب."));
      return;
    }
    const duplicate = categories.some(
      (c) => c.id !== draft.id && c.labelAr.trim() === labelAr,
    );
    if (duplicate) {
      setError(tr("توجد فئة بهذا الاسم بالفعل."));
      return;
    }

    setSaving(true);
    setError(null);
    const payload = {
      labelAr,
      labelFr: draft.labelFr.trim(),
      labelEn: draft.labelEn.trim(),
      icon: draft.icon,
    };
    try {
      if (draft.id) {
        await updateDoc(doc(db, "reel_categories", draft.id), payload);
      } else {
        const nextOrder = custom.reduce((m, c) => Math.max(m, c.order), 0) + 1;
        await addDoc(collection(db, "reel_categories"), {
          ...payload,
          order: nextOrder,
          createdAt: new Date().toISOString(),
        });
      }
      setDraft(EMPTY_DRAFT);
    } catch (err) {
      console.error("Saving reel category failed:", err);
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(cat: ReelCategoryDef) {
    if ((usage[cat.id] ?? 0) > 0) return;
    if (!confirm(tr("هل تريد حذف هذه الفئة نهائيًا؟"))) return;
    try {
      await deleteDoc(doc(db, "reel_categories", cat.id));
      if (draft.id === cat.id) setDraft(EMPTY_DRAFT);
    } catch (err) {
      console.error("Deleting reel category failed:", err);
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        dir={dir}
        className={cn(
          "max-w-2xl w-[calc(100%-2rem)] max-h-[90vh] p-0 gap-0 flex flex-col overflow-hidden font-sans",
          dir === "rtl" ? "text-right [&>button]:right-auto [&>button]:left-5" : "text-left",
          "[&>button]:top-5",
        )}
      >
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/60 space-y-1 text-start sm:text-start">
          <DialogTitle className="font-display font-extrabold text-xl text-ink">
            {tr("إدارة الفئات المستهدفة")}
          </DialogTitle>
          <DialogDescription className="text-xs text-ink-muted">
            {tr("أضف فئات جديدة للفيديوهات وعدّلها. الفئات الأساسية ثابتة ولا يمكن حذفها.")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-6">
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-ink">{tr("الفئات الحالية")}</h3>
            <ul className="divide-y divide-border/60 rounded-2xl ring-1 ring-border/70 overflow-hidden">
              {categories.map((cat) => {
                const Icon = categoryIcon(cat);
                const used = usage[cat.id] ?? 0;
                return (
                  <li key={cat.id} className="flex items-center gap-3 bg-white px-4 py-2.5">
                    <span className="size-8 shrink-0 rounded-lg bg-cherry-100 text-cherry-600 grid place-items-center">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">
                        {categoryLabel(cat, lang, tr)}
                      </span>
                      <span className="block text-[11px] text-ink-muted">
                        {cat.builtIn ? tr("أساسية") : tr("مخصّصة")} · {used} {tr("فيديو")}
                      </span>
                    </span>
                    {!cat.builtIn && (
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(cat)}
                          aria-label={tr("تعديل")}
                          title={tr("تعديل")}
                          className="size-8 rounded-full grid place-items-center text-ink-muted hover:text-cherry-600 hover:bg-cherry-50 cursor-pointer"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(cat)}
                          disabled={used > 0}
                          aria-label={tr("حذف")}
                          title={used > 0 ? tr("لا يمكن حذف فئة مستخدمة في فيديوهات") : tr("حذف")}
                          className="size-8 rounded-full grid place-items-center text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <form
            onSubmit={handleSave}
            className="space-y-4 rounded-2xl bg-cherry-50/40 ring-1 ring-cherry-100 p-4"
          >
            <h3 className="text-xs font-bold text-cherry-700">
              {editing ? tr("تعديل الفئة") : tr("فئة جديدة")}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cat-ar" className="text-xs font-semibold text-ink">
                  {tr("الاسم بالعربية")} <span className="text-cherry-600">*</span>
                </Label>
                <Input
                  id="cat-ar"
                  dir="rtl"
                  value={draft.labelAr}
                  onChange={(e) => setDraft({ ...draft, labelAr: e.target.value })}
                  className="h-10 rounded-xl bg-white border-border/80 focus-visible:ring-cherry-200"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-fr" className="text-xs font-semibold text-ink">
                  {tr("الاسم بالفرنسية")}
                </Label>
                <Input
                  id="cat-fr"
                  dir="ltr"
                  value={draft.labelFr}
                  onChange={(e) => setDraft({ ...draft, labelFr: e.target.value })}
                  className="h-10 rounded-xl bg-white border-border/80 focus-visible:ring-cherry-200"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-en" className="text-xs font-semibold text-ink">
                  {tr("الاسم بالإنجليزية")}
                </Label>
                <Input
                  id="cat-en"
                  dir="ltr"
                  value={draft.labelEn}
                  onChange={(e) => setDraft({ ...draft, labelEn: e.target.value })}
                  className="h-10 rounded-xl bg-white border-border/80 focus-visible:ring-cherry-200"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-ink">{tr("الأيقونة")}</span>
              <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label={tr("الأيقونة")}>
                {REEL_ICON_KEYS.map((key) => {
                  const Icon = REEL_ICONS[key].icon;
                  const selected = draft.icon === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={REEL_ICONS[key].label}
                      title={REEL_ICONS[key].label}
                      onClick={() => setDraft({ ...draft, icon: key })}
                      className={cn(
                        "h-10 rounded-xl grid place-items-center ring-1 transition-colors cursor-pointer",
                        selected
                          ? "bg-cherry-600 text-white ring-cherry-600"
                          : "bg-white text-ink-muted ring-border hover:ring-cherry-200 hover:text-cherry-600",
                      )}
                    >
                      <Icon className="size-4" />
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-semibold text-rose-600">
                {error}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                disabled={saving}
                className="rounded-full bg-cherry-600 hover:bg-cherry-700 text-white font-semibold px-5"
              >
                {editing ? <Check className="size-4 me-1.5" /> : <Plus className="size-4 me-1.5" />}
                {editing ? tr("حفظ التعديلات") : tr("إضافة الفئة")}
              </Button>
              {editing && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setDraft(EMPTY_DRAFT);
                    setError(null);
                  }}
                  className="rounded-full"
                >
                  <X className="size-4 me-1.5" />
                  {tr("إلغاء")}
                </Button>
              )}
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
