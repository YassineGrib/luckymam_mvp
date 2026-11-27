import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useEffect, useRef } from "react";
import {
  Search,
  Plus,
  Video,
  Heart,
  MessageCircle,
  Bookmark,
  Eye,
  Play,
  Sparkles,
  Flame,
  TrendingUp,
  MoreHorizontal,
  Pencil,
  Trash2,
  Settings,
  X,
  Upload,
  AlertTriangle,
  Film,
  ImagePlus,
  Link2,
  Tags,
} from "lucide-react";

import { AppShell } from "@/components/admin/AppShell";
import { ReelCategoriesDialog } from "@/components/admin/ReelCategoriesDialog";
import { useI18n } from "@/i18n";
import {
  ReelCategoriesContext,
  categoryIcon,
  categoryLabel,
  useReelCategories,
  useReelCategoriesData,
} from "@/lib/reelCategories";
import "@/i18n/pages/reels-catalog";
import "@/i18n/pages/reels-catalog-form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cn, errorMessage } from "@/lib/utils";
import { formatCount, type Reel, type ReelTopic } from "@/data/reels.mock";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";

// Firebase imports
import { 
  collection, 
  onSnapshot, 
  query, 
  doc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  setDoc, 
  getDoc 
} from "firebase/firestore";
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from "firebase/storage";
import { db, storage } from "@/lib/firebase";
import {
  mapReelFromFirestore,
  resolvePlayableVideoUrl,
  storagePathFromDownloadUrl,
} from "@/lib/reelsFirestore";

export const Route = createFileRoute("/reels-catalog")({
  head: () => ({
    meta: [
      { title: "فيديوهات Reels — Luckymam Admin" },
      {
        name: "description",
        content:
          "إدارة الفيديوهات القصيرة، مراجعة المحتوى، وإبراز أفضل الفيديوهات للأمهات.",
      },
    ],
  }),
  component: ReelsPage,
});

type TopicFilter = "all" | ReelTopic;

// Gradients for the built-in categories; custom categories use the brand one.
const DEFAULT_GRADIENT = "from-cherry-500 to-cherry-600";
const CATEGORY_GRADIENTS: Record<string, string> = {
  vaccins: "from-blue-500 to-indigo-600",
  grossessehta: "from-rose-500 to-red-600",
  grossessediabete: "from-emerald-500 to-teal-600",
  soutienEnfants: "from-amber-500 to-orange-600",
  soinsQuotidiens: "from-pink-500 to-pink-700",
  nutrition: "from-green-500 to-emerald-600",
};
const gradientFor = (id: ReelTopic) => CATEGORY_GRADIENTS[id] ?? DEFAULT_GRADIENT;

// Cover Emojis mapping for database compatibility
const CATEGORY_EMOJIS: Record<string, string> = {
  vaccins: "🔬",
  grossessehta: "🫀",
  grossessediabete: "🩸",
  soutienEnfants: "👨‍👩‍👧",
  soinsQuotidiens: "👶",
  nutrition: "🥗",
};
const emojiFor = (id: ReelTopic) => CATEGORY_EMOJIS[id] ?? "🎬";

const MAX_IMAGE_MB = 5;
const MAX_GALLERY_IMAGES = 8;

function ReelsPage() {
  const categoriesData = useReelCategoriesData();
  return (
    <ReelCategoriesContext.Provider value={categoriesData}>
      <ReelsPageContent />
    </ReelCategoriesContext.Provider>
  );
}

function ReelsPageContent() {
  const { tr, lang, dir } = useI18n();
  const { categories, byId } = useReelCategories();
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);

  // Firestore state
  const [items, setItems] = useState<Reel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [topic, setTopic] = useState<TopicFilter>("all");
  const [queryStr, setQueryStr] = useState("");

  // Dialog States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingReel, setEditingReel] = useState<Reel | null>(null);
  
  // Settings Config State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [maxSizeMb, setMaxSizeMb] = useState(15);
  const [maxDurationSec, setMaxDurationSec] = useState(60);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadConfig, setUploadConfig] = useState({ maxSizeMb: 15, maxDurationSec: 60 });

  // Form Fields State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assetPath, setAssetPath] = useState("");
  const [author, setAuthor] = useState("");
  const [duration, setDuration] = useState("0:30");
  const [category, setCategory] = useState<ReelTopic>("vaccins");
  const [vaccineTagsStr, setVaccineTagsStr] = useState("");
  const [featured, setFeatured] = useState(false);

  // Images
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [imageUploads, setImageUploads] = useState(0);
  const [imageError, setImageError] = useState<string | null>(null);
  // Images uploaded in the current form session (safe to delete if removed).
  const sessionImages = useRef<Set<string>>(new Set());

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Load upload settings from Firestore
  useEffect(() => {
    async function loadSettings() {
      try {
        const docRef = doc(db, "settings", "reels_config");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          const mb = Math.round((data.maxSizeBytes || 15728640) / (1024 * 1024));
          const sec = data.maxDurationSeconds || 60;
          setMaxSizeMb(mb);
          setMaxDurationSec(sec);
          setUploadConfig({ maxSizeMb: mb, maxDurationSec: sec });
        }
      } catch (err) {
        console.warn("Could not load reels settings from Firestore, using defaults.", err);
      }
    }
    loadSettings();
  }, []);

  // Listen to Firestore reels
  useEffect(() => {
    const q = query(collection(db, "reels"));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const reelsList = snapshot.docs
          .map((d) => mapReelFromFirestore(d))
          .sort((a, b) => {
            const dateCmp = (b.publishedAt || "").localeCompare(a.publishedAt || "");
            if (dateCmp !== 0) return dateCmp;
            return b.views - a.views;
          });
        setItems(reelsList);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error("Firestore listening error:", err);
        setError(err.message);
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  // Set form fields for editing or creation
  const openForm = (reel: Reel | null = null) => {
    setUploadError(null);
    setUploadProgress(0);
    setUploading(false);
    setImageError(null);
    setImageUploads(0);
    sessionImages.current = new Set();

    if (reel) {
      setEditingReel(reel);
      setTitle(reel.title);
      setDescription(reel.description || "");
      setAssetPath(reel.assetPath || "");
      setAuthor(reel.creator.name || "");
      setDuration(reel.duration || "0:30");
      setCategory(reel.topic);
      setVaccineTagsStr((reel.vaccineTags || []).join(", "));
      setFeatured(reel.featured || false);
      setCoverImageUrl(reel.coverImageUrl || "");
      setGalleryImages(reel.images || []);
    } else {
      setEditingReel(null);
      setTitle("");
      setDescription("");
      setAssetPath("");
      setAuthor("");
      setDuration("0:30");
      setCategory("vaccins");
      setVaccineTagsStr("");
      setFeatured(false);
      setCoverImageUrl("");
      setGalleryImages([]);
    }
    setIsFormOpen(true);
  };

  // Upload one image to Storage; resolves to its download URL.
  async function uploadImageFile(file: File): Promise<string> {
    if (!file.type.startsWith("image/")) {
      throw new Error(`«${file.name}» ليس ملف صورة.`);
    }
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
      throw new Error(`«${file.name}» يتجاوز ${MAX_IMAGE_MB} ميغابايت.`);
    }
    const fileName = `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${file.name.replace(/\s+/g, "_")}`;
    const storageRef = ref(storage, `reels/${fileName}`);
    await uploadBytesResumable(storageRef, file);
    const url = await getDownloadURL(storageRef);
    sessionImages.current.add(url);
    return url;
  }

  function discardImage(url: string) {
    if (!sessionImages.current.has(url)) return;
    sessionImages.current.delete(url);
    const path = storagePathFromDownloadUrl(url);
    if (path) deleteObject(ref(storage, path)).catch(() => {});
  }

  async function handleCoverChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImageError(null);
    setImageUploads((n) => n + 1);
    try {
      const url = await uploadImageFile(file);
      if (coverImageUrl) discardImage(coverImageUrl);
      setCoverImageUrl(url);
    } catch (err) {
      setImageError(errorMessage(err));
    } finally {
      setImageUploads((n) => n - 1);
    }
  }

  async function handleGalleryChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setImageError(null);
    const room = MAX_GALLERY_IMAGES - galleryImages.length;
    const batch = files.slice(0, Math.max(room, 0));
    if (files.length > batch.length) {
      setImageError(`الحد الأقصى ${MAX_GALLERY_IMAGES} صور في المعرض.`);
    }
    setImageUploads((n) => n + batch.length);
    for (const file of batch) {
      try {
        const url = await uploadImageFile(file);
        setGalleryImages((prev) => [...prev, url]);
      } catch (err) {
        setImageError(errorMessage(err));
      } finally {
        setImageUploads((n) => n - 1);
      }
    }
  }

  // Closing without saving: drop images uploaded during this session.
  function handleFormOpenChange(open: boolean) {
    if (!open) {
      sessionImages.current.forEach((url) => discardImage(url));
      sessionImages.current = new Set();
    }
    setIsFormOpen(open);
  }

  function removeCover() {
    discardImage(coverImageUrl);
    setCoverImageUrl("");
  }

  function removeGalleryImage(url: string) {
    discardImage(url);
    setGalleryImages((prev) => prev.filter((u) => u !== url));
  }

  // Video Upload validation and Storage uploading
  async function handleVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadError(null);
    setUploadProgress(0);

    const allowedSizeBytes = uploadConfig.maxSizeMb * 1024 * 1024;
    if (file.size > allowedSizeBytes) {
      setUploadError(`حجم الفيديو يتجاوز الحد المسموح به وهو ${uploadConfig.maxSizeMb} ميغابايت.`);
      return;
    }

    setUploading(true);

    const video = document.createElement("video");
    video.preload = "metadata";
    video.src = URL.createObjectURL(file);

    video.onerror = () => {
      URL.revokeObjectURL(video.src);
      setUploadError("تعذّر قراءة ملف الفيديو. تأكد من أنه بصيغة MP4 صالحة.");
      setUploading(false);
    };

    video.onloadedmetadata = () => {
      URL.revokeObjectURL(video.src);
      const durationVal = video.duration;
      if (durationVal > uploadConfig.maxDurationSec) {
        setUploadError(`مدة الفيديو تتجاوز الحد المسموح به وهو ${uploadConfig.maxDurationSec} ثانية.`);
        setUploading(false);
        return;
      }

      // Format duration mm:ss
      const minutes = Math.floor(durationVal / 60);
      const seconds = Math.floor(durationVal % 60);
      setDuration(`${minutes}:${seconds < 10 ? "0" : ""}${seconds}`);

      // Start upload
      const fileName = `reel_${Date.now()}_${file.name.replace(/\s+/g, "_")}`;
      const storageRef = ref(storage, `reels/${fileName}`);
      const uploadTask = uploadBytesResumable(storageRef, file);

      uploadTask.on(
        "state_changed",
        (snapshot) => {
          const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          setUploadProgress(progress);
        },
        (err) => {
          console.error("Storage upload error:", err);
          setUploadError(`خطأ في الرفع: ${err.message}`);
          setUploading(false);
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
            setAssetPath(downloadUrl);
            setUploading(false);
            setUploadProgress(100);
          } catch (err) {
            setUploadError(`خطأ في الحصول على رابط التحميل: ${errorMessage(err)}`);
            setUploading(false);
          }
        }
      );
    };
  }

  // Save changes to Firestore
  async function handleSaveReel(e: React.FormEvent) {
    e.preventDefault();
    if (uploading || imageUploads > 0) return;
    if (!assetPath) {
      setUploadError("يرجى تحميل فيديو أو إدخال رابط فيديو صالح.");
      return;
    }

    const initials = author
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2);

    const data = {
      title,
      description,
      assetPath,
      author,
      creator: {
        name: author,
        handle: `@${author.toLowerCase().replace(/\s+/g, ".")}`,
        initials: initials || "LM",
      },
      duration,
      topic: category,
      category,
      vaccineTags:
        category === "vaccins"
          ? vaccineTagsStr
              .split(",")
              .map((t) => t.trim().toUpperCase())
              .filter((t) => t.length > 0)
          : [],
      status: "published",
      featured,
      coverImageUrl,
      images: galleryImages,
      publishedAt: editingReel ? editingReel.publishedAt : new Date().toISOString().split("T")[0],
      cover: emojiFor(category),
      gradient: gradientFor(category),
    };

    try {
      if (editingReel) {
        // Engagement counters are produced by the app; never overwrite them here.
        const docRef = doc(db, "reels", editingReel.id);
        await updateDoc(docRef, data);
      } else {
        const collRef = collection(db, "reels");
        await addDoc(collRef, {
          ...data,
          views: 0,
          likes: 0,
          likeCount: 0,
          comments: 0,
          saves: 0,
        });
      }
      sessionImages.current = new Set(); // saved: keep them
      setIsFormOpen(false);
      setEditingReel(null);
    } catch (err) {
      console.error("Error saving doc:", err);
      alert(`خطأ أثناء حفظ الفيديو: ${errorMessage(err)}`);
    }
  }

  // Delete from Firestore and Storage
  async function handleDeleteReel(reel: Reel) {
    if (!confirm(tr("هل أنت متأكد من رغبتك في حذف هذا الفيديو نهائيًا؟"))) return;

    try {
      const docRef = doc(db, "reels", reel.id);
      await deleteDoc(docRef);

      // Delete the video and every image of this reel from Firebase Storage
      // (external URLs are skipped: storagePathFromDownloadUrl returns null).
      const files = [reel.assetPath, reel.coverImageUrl, ...(reel.images ?? [])];
      await Promise.all(
        files.map(async (url) => {
          const storagePath = url ? storagePathFromDownloadUrl(url) : null;
          if (!storagePath) return;
          try {
            await deleteObject(ref(storage, storagePath));
          } catch (storageErr) {
            console.warn("Storage deletion failed or file did not exist.", storageErr);
          }
        }),
      );
    } catch (err) {
      console.error("Firestore deletion error:", err);
      alert(`خطأ أثناء الحذف: ${errorMessage(err)}`);
    }
  }

  // Save settings constraints
  async function handleSaveSettings() {
    setSavingSettings(true);
    try {
      const docRef = doc(db, "settings", "reels_config");
      await setDoc(docRef, {
        maxSizeBytes: maxSizeMb * 1024 * 1024,
        maxDurationSeconds: maxDurationSec,
      });
      setUploadConfig({ maxSizeMb, maxDurationSec });
      setIsSettingsOpen(false);
    } catch (err) {
      console.error("Error saving upload constraints settings:", err);
      alert(`خطأ في الإعدادات: ${errorMessage(err)}`);
    } finally {
      setSavingSettings(false);
    }
  }

  // Compute stats
  const stats = useMemo(() => {
    const published = items.length;
    const viewsSum = items.reduce((s, r) => s + r.views, 0);
    const engagement = items.reduce(
      (s, r) => s + r.likes + r.comments + r.saves,
      0
    );
    return { published, views: viewsSum, engagement };
  }, [items]);

  // Compute counts per category
  const categoryCounts = useMemo(() => {
    const base: Record<string, number> = { all: items.length };
    for (const c of categories) base[c.id] = 0;
    for (const r of items) {
      base[r.topic] = (base[r.topic] ?? 0) + 1;
    }
    return base;
  }, [items, categories]);

  // Trending
  const trending = useMemo(
    () => [...items].sort((a, b) => b.views - a.views).slice(0, 3),
    [items]
  );

  // Filtered Reels
  const filtered = useMemo(() => {
    return items.filter((r) => {
      if (topic !== "all" && r.topic !== topic) return false;
      if (queryStr) {
        const q = queryStr.toLowerCase().trim();
        if (
          !r.title.toLowerCase().includes(q) &&
          !r.creator.name.toLowerCase().includes(q) &&
          !r.creator.handle.toLowerCase().includes(q) &&
          !(r.description || "").toLowerCase().includes(q)
        )
          return false;
      }
      return true;
    });
  }, [items, topic, queryStr]);

  return (
    <AppShell>
      <div className="p-6 lg:p-10 space-y-8 max-w-[1600px]">
        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.2em] text-cherry-600 mb-2 inline-flex items-center gap-2">
              <Video className="size-3.5" /> {tr("استوديو Reels")}
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-4xl tracking-tight">
              {tr("فيديوهات Reels")}
            </h1>
            <p className="text-sm text-ink-muted mt-2 max-w-[56ch]">
              {tr("كل الفيديوهات القصيرة التي تشاهدها الأمهات. راجعي، أبرزي، وحلّلي أداء المحتوى في مكان واحد.")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setIsCategoriesOpen(true)}
              className="rounded-full border-cherry-200 text-cherry-600 hover:bg-cherry-50 hover:text-cherry-600 font-semibold"
            >
              <Tags className="size-4 me-1.5" />
              {tr("إدارة الفئات")}
            </Button>
            <Button
              variant="outline"
              onClick={() => setIsSettingsOpen(true)}
              className="rounded-full border-cherry-200 text-cherry-600 hover:bg-cherry-50 hover:text-cherry-600 size-10 p-0"
              aria-label={tr("إعدادات الرفع")}
            >
              <Settings className="size-4" />
            </Button>
            <Button 
              onClick={() => openForm()}
              className="rounded-full bg-cherry-600 hover:bg-cherry-500 text-white shadow-sm shadow-cherry-600/30 font-semibold"
            >
              <Plus className="size-4 ml-1.5" />
              {tr("رفع فيديو")}
            </Button>
          </div>
        </header>

        {/* KPI Panel */}
        {loading ? (
          <div className="text-center py-6 text-sm text-ink-muted">{tr("جاري تحميل البيانات...")}</div>
        ) : error ? (
          <div className="text-center py-6 text-sm text-rose-500 border border-rose-100 rounded-2xl bg-rose-50/50">{error}</div>
        ) : (
          <>
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <KpiCard
                label={tr("فيديوهات منشورة")}
                value={String(stats.published)}
                hint={`${tr("من أصل")} ${items.length}`}
                icon={Sparkles}
                hero
              />
              <KpiCard
                label={tr("إجمالي المشاهدات")}
                value={formatCount(stats.views)}
                hint={tr("آخر 30 يومًا")}
                icon={Eye}
              />
              <KpiCard
                label={tr("تفاعلات")}
                value={formatCount(stats.engagement)}
                hint={tr("إعجاب + تعليق + حفظ")}
                icon={Heart}
              />
            </section>

            {/* Trending */}
            {trending.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display font-bold text-lg tracking-tight inline-flex items-center gap-2">
                    <Flame className="size-5 text-cherry-600" /> {tr("الأكثر مشاهدة الآن")}
                  </h2>
                  <span className="text-[11px] text-ink-muted">
                    {tr("محدَّث لحظيًا")}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {trending.map((r, i) => (
                    <TrendingCard key={r.id} reel={r} rank={i + 1} />
                  ))}
                </div>
              </section>
            )}

            {/* Filters */}
            <section className="flex flex-wrap items-center gap-2">
              <TopicChip
                active={topic === "all"}
                onClick={() => setTopic("all")}
                label={tr("كل المواضيع")}
                icon={Sparkles}
                count={categoryCounts.all}
              />
              {categories.map((c) => (
                <TopicChip
                  key={c.id}
                  active={topic === c.id}
                  onClick={() => setTopic(c.id)}
                  label={categoryLabel(c, lang, tr)}
                  icon={categoryIcon(c)}
                  count={categoryCounts[c.id] ?? 0}
                />
              ))}
            </section>

            {/* Toolbar */}
            <section className="flex flex-wrap items-center justify-end gap-3">
              <div className="relative">
                <Search className="size-4 text-ink-muted absolute right-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={queryStr}
                  onChange={(e) => setQueryStr(e.target.value)}
                  placeholder={tr("بحث بالعنوان أو المنشئة…")}
                  className="w-72 rounded-full pr-9 bg-white border-border/70 focus-visible:ring-cherry-200"
                />
              </div>
            </section>

            <div className="text-xs text-ink-muted -mt-4">
              <span className="font-bold text-ink">{filtered.length}</span> {tr("فيديو مطابق")}
            </div>

            {/* Grid */}
            <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
              {filtered.map((r) => (
                <ReelCard 
                  key={r.id} 
                  reel={r} 
                  onEdit={() => openForm(r)}
                  onDelete={() => handleDeleteReel(r)}
                />
              ))}
              {filtered.length === 0 && (
                <div className="col-span-full px-5 py-16 text-center">
                  <div className="mx-auto size-12 rounded-2xl bg-cherry-100 grid place-items-center text-cherry-600 mb-3">
                    <Video className="size-5" />
                  </div>
                  <div className="text-sm font-semibold">{tr("لا توجد فيديوهات مطابقة")}</div>
                  <div className="text-xs text-ink-muted mt-1">
                    {tr("جرّبي تعديل الفلاتر أو مصطلح البحث.")}
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <ReelCategoriesDialog
        open={isCategoriesOpen}
        onOpenChange={setIsCategoriesOpen}
        categories={categories}
        usage={categoryCounts}
      />

      {/* Constraints Settings Dialog */}
      <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
        <DialogContent className="max-w-md text-right font-sans" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-display font-extrabold text-xl text-ink">
              {tr("إعدادات قيود الفيديوهات")}
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-muted mt-1">
              {tr("قم بتحديد قيود الحجم والمدة المسموحة لرفع الفيديوهات من قبل المسؤولين دون الحاجة للمبرمج.")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="max-size" className="text-xs font-semibold text-ink">
                {tr("أقصى حجم للملف (ميغابايت)")}
              </Label>
              <Input
                id="max-size"
                type="number"
                value={maxSizeMb}
                onChange={(e) => setMaxSizeMb(Number(e.target.value))}
                className="rounded-xl border-border/80 focus-visible:ring-cherry-200"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="max-duration" className="text-xs font-semibold text-ink">
                {tr("أقصى مدة للفيديو (ثانية)")}
              </Label>
              <Input
                id="max-duration"
                type="number"
                value={maxDurationSec}
                onChange={(e) => setMaxDurationSec(Number(e.target.value))}
                className="rounded-xl border-border/80 focus-visible:ring-cherry-200"
              />
            </div>
          </div>

          <DialogFooter className="flex justify-end gap-2 mt-2">
            <Button
              variant="outline"
              disabled={savingSettings}
              onClick={() => setIsSettingsOpen(false)}
              className="rounded-full"
            >
              {tr("إلغاء")}
            </Button>
            <Button
              onClick={handleSaveSettings}
              disabled={savingSettings}
              className="rounded-full bg-cherry-600 hover:bg-cherry-700 text-white font-semibold"
            >
              {savingSettings ? tr("جاري الحفظ...") : tr("حفظ الإعدادات")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit/Add Form Dialog */}
      <Dialog open={isFormOpen} onOpenChange={handleFormOpenChange}>
        <DialogContent
          dir={dir}
          className={cn(
            "max-w-5xl w-[calc(100%-2rem)] max-h-[92vh] p-0 gap-0 flex flex-col overflow-hidden font-sans [&>button]:top-5",
            dir === "rtl" ? "text-right [&>button]:right-auto [&>button]:left-5" : "text-left",
          )}
        >
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/60 text-start sm:text-start space-y-1">
            <DialogTitle className="font-display font-extrabold text-xl text-ink">
              {editingReel ? tr("تعديل فيديو Reel") : tr("نشر فيديو جديد")}
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-muted">
              {tr("أضف الفيديو والصور ثم أكمل التفاصيل. الحقول المميزة بـ * إلزامية.")}
            </DialogDescription>
          </DialogHeader>

          <form
            id="reel-form"
            onSubmit={handleSaveReel}
            className="flex-1 min-h-0 overflow-y-auto px-6 py-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] gap-x-8 gap-y-6 items-start"
          >
            {/* Details */}
            <div className="space-y-4">
              <Field label={tr("عنوان الفيديو")} htmlFor="reel-title" required>
                <Input
                  id="reel-title"
                  required
                  placeholder={tr("أدخل عنوان الفيديو هنا...")}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className={inputCls}
                />
              </Field>

              <Field label={tr("وصف الفيديو")} htmlFor="reel-desc">
                <Textarea
                  id="reel-desc"
                  placeholder={tr("اكتب وصفاً مختصراً للفيديو...")}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="rounded-xl border-border/80 focus-visible:ring-cherry-200 min-h-[96px] resize-y"
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={tr("اسم المنشئ / الطبيب")} htmlFor="reel-author" required>
                  <Input
                    id="reel-author"
                    required
                    placeholder={tr("مثال: د. أميرة نور")}
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    className={inputCls}
                  />
                </Field>

                <Field label={tr("الفئة المستهدفة")} htmlFor="reel-category">
                  <Select
                    dir={dir}
                    value={category}
                    onValueChange={(val: ReelTopic) => setCategory(val)}
                  >
                    <SelectTrigger id="reel-category" className="h-10 rounded-xl border-border/80 focus:ring-cherry-200">
                      <SelectValue placeholder={tr("اختر الفئة")} />
                    </SelectTrigger>
                    <SelectContent dir={dir}>
                      {categories.map((c) => {
                        const IconComponent = categoryIcon(c);
                        return (
                          <SelectItem key={c.id} value={c.id}>
                            <span className="inline-flex items-center gap-2">
                              <IconComponent className="size-3.5 shrink-0" />
                              {categoryLabel(c, lang, tr)}
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={tr("مدة الفيديو (دقيقة:ثانية)")} htmlFor="reel-duration" required>
                  <Input
                    id="reel-duration"
                    required
                    inputMode="numeric"
                    dir="ltr"
                    placeholder="0:48"
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    className={cn(inputCls, "text-right")}
                  />
                </Field>

                {category === "vaccins" && (
                  <Field label={tr("وسوم اللقاحات ( tags )")} htmlFor="reel-tags">
                    <Input
                      id="reel-tags"
                      dir="ltr"
                      placeholder="BCG, HBV, ROR"
                      value={vaccineTagsStr}
                      onChange={(e) => setVaccineTagsStr(e.target.value)}
                      className={cn(inputCls, "text-right")}
                    />
                  </Field>
                )}
              </div>

              <label
                htmlFor="reel-featured"
                className="flex items-center gap-3 rounded-xl border border-border/80 px-4 py-3 cursor-pointer hover:border-cherry-200 hover:bg-cherry-50/40 transition-colors"
              >
                <Checkbox
                  id="reel-featured"
                  checked={featured}
                  onCheckedChange={(checked) => setFeatured(Boolean(checked))}
                  className="data-[state=checked]:bg-cherry-600 data-[state=checked]:border-cherry-600 rounded-md"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-ink">{tr("إبراز الفيديو كمميز")}</span>
                  <span className="block text-[11px] text-ink-muted mt-0.5">
                    {tr("يظهر بنجمة مميزة في قائمة الفيديوهات")}
                  </span>
                </span>
              </label>
            </div>

            {/* Media */}
            <div className="space-y-6">
              {/* Video */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-bold text-ink">
                  {tr("ملف الفيديو (MP4)")} <span className="text-cherry-600">*</span>
                </h3>

                {assetPath ? (
                  <div className="rounded-2xl ring-1 ring-border/70 overflow-hidden bg-black">
                    <video
                      key={assetPath}
                      src={assetPath}
                      controls
                      preload="metadata"
                      className="w-full max-h-64 object-contain"
                    />
                    <div className="flex items-center gap-2 bg-background px-3 py-2">
                      <label className="relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold text-cherry-700 ring-1 ring-cherry-200 hover:bg-cherry-50 cursor-pointer focus-within:ring-2">
                        <Upload className="size-3.5" />
                        {tr("استبدال الفيديو")}
                        <input
                          type="file"
                          accept="video/mp4,video/*"
                          onChange={handleVideoUpload}
                          disabled={uploading}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setAssetPath("")}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                        {tr("إزالة الفيديو")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="relative flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-border/90 bg-muted/20 px-4 py-8 text-center cursor-pointer hover:border-cherry-300 hover:bg-cherry-50/40 transition-colors focus-within:ring-2 focus-within:ring-cherry-200">
                    <input
                      type="file"
                      accept="video/mp4,video/*"
                      onChange={handleVideoUpload}
                      disabled={uploading}
                      className="sr-only"
                    />
                    <span className="size-11 rounded-2xl bg-cherry-100 text-cherry-600 grid place-items-center mb-1">
                      <Upload className="size-5" />
                    </span>
                    <span className="text-xs font-bold text-ink">{tr("اسحب الملف هنا أو انقر للتصفح")}</span>
                    <span className="text-[11px] text-ink-muted">
                      {tr("أقصى حجم:")} {uploadConfig.maxSizeMb}MB · {tr("أقصى مدة:")} {uploadConfig.maxDurationSec}ثانية
                    </span>
                  </label>
                )}

                {uploading && (
                  <div className="space-y-1.5 p-3 rounded-xl bg-cherry-50/50 border border-cherry-100">
                    <div className="flex justify-between items-center text-[11px] font-bold text-cherry-700">
                      <span>{tr("جاري رفع الفيديو...")}</span>
                      <span className="tabular-nums">{uploadProgress}%</span>
                    </div>
                    <Progress value={uploadProgress} className="h-1.5 bg-cherry-100" />
                  </div>
                )}

                {uploadError && <InlineError message={uploadError} />}

                <div className="relative">
                  <Link2 className="size-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="reel-url"
                    type="url"
                    dir="ltr"
                    aria-label={tr("أو أدخل رابط الفيديو مباشرة")}
                    placeholder={tr("أو أدخل رابط الفيديو مباشرة")}
                    value={assetPath}
                    onChange={(e) => setAssetPath(e.target.value)}
                    className={cn(inputCls, "pl-9 text-left")}
                  />
                </div>
              </section>

              {/* Images */}
              <section className="space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-bold text-ink">{tr("صورة الغلاف")}</h3>
                    <span className="text-[11px] text-ink-muted">{tr("تظهر كمعاينة للفيديو في القائمة")}</span>
                  </div>
                  {coverImageUrl ? (
                    <ImageTile
                      src={coverImageUrl}
                      label={tr("إزالة الصورة")}
                      onRemove={removeCover}
                      className="aspect-video"
                    />
                  ) : (
                    <AddImageTile
                      label={tr("إضافة صورة الغلاف")}
                      onChange={handleCoverChange}
                      className="aspect-video"
                    />
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-bold text-ink">{tr("معرض الصور")}</h3>
                    <span className="text-[11px] text-ink-muted tabular-nums" dir="ltr">
                      {galleryImages.length}/{MAX_GALLERY_IMAGES}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {galleryImages.map((url) => (
                      <ImageTile
                        key={url}
                        src={url}
                        label={tr("إزالة الصورة")}
                        onRemove={() => removeGalleryImage(url)}
                        className="aspect-square"
                      />
                    ))}
                    {galleryImages.length < MAX_GALLERY_IMAGES && (
                      <AddImageTile
                        multiple
                        label={tr("إضافة صور")}
                        onChange={handleGalleryChange}
                        className="aspect-square"
                      />
                    )}
                  </div>
                </div>

                {imageUploads > 0 && (
                  <div className="text-[11px] font-semibold text-cherry-700">{tr("جاري رفع الصور...")}</div>
                )}
                {imageError && <InlineError message={imageError} />}
              </section>
            </div>
          </form>

          <div className="flex items-center gap-2.5 border-t border-border/60 bg-background px-6 py-4">
            <Button
              type="submit"
              form="reel-form"
              disabled={uploading || imageUploads > 0}
              className="rounded-full bg-cherry-600 hover:bg-cherry-700 text-white font-semibold px-6 shadow-md"
            >
              {tr("حفظ ونشر الفيديو")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleFormOpenChange(false)}
              className="rounded-full"
            >
              {tr("إلغاء")}
            </Button>
            {(uploading || imageUploads > 0) && (
              <span className="text-[11px] text-ink-muted me-auto">{tr("انتظر حتى ينتهي الرفع قبل الحفظ")}</span>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

// Subcomponents

const inputCls = "h-10 rounded-xl border-border/80 focus-visible:ring-cherry-200";

function Field({
  label,
  htmlFor,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-xs font-semibold text-ink">
        {label}
        {required && <span className="text-cherry-600 ms-0.5">*</span>}
      </Label>
      {children}
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-[11px] text-rose-600 font-semibold leading-normal"
    >
      <AlertTriangle className="size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function ImageTile({
  src,
  label,
  onRemove,
  className,
}: {
  src: string;
  label: string;
  onRemove: () => void;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden rounded-xl ring-1 ring-border/70 bg-muted/30", className)}>
      <img src={src} alt="" loading="lazy" className="size-full object-cover" />
      <button
        type="button"
        onClick={onRemove}
        aria-label={label}
        title={label}
        className="absolute top-1.5 left-1.5 size-6 rounded-full bg-black/60 text-white grid place-items-center hover:bg-rose-600 transition-colors cursor-pointer"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function AddImageTile({
  label,
  onChange,
  multiple,
  className,
}: {
  label: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  multiple?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "grid place-items-center rounded-xl border-2 border-dashed border-border/90 bg-muted/20 text-center cursor-pointer transition-colors hover:border-cherry-300 hover:bg-cherry-50/40 focus-within:ring-2 focus-within:ring-cherry-200",
        className,
      )}
    >
      <input type="file" accept="image/*" multiple={multiple} onChange={onChange} className="sr-only" />
      <span className="flex flex-col items-center gap-1 px-2 text-[11px] font-semibold text-ink-muted">
        <ImagePlus className="size-5 text-cherry-600" />
        {label}
      </span>
    </label>
  );
}

function ReelVideoPreview({
  assetPath,
  coverUrl,
  topic,
  className,
  iconClassName = "size-16",
}: {
  assetPath?: string;
  coverUrl?: string;
  topic: ReelTopic;
  className?: string;
  iconClassName?: string;
}) {
  const videoUrl = resolvePlayableVideoUrl(assetPath);
  const { byId } = useReelCategories();
  const IconComponent = categoryIcon(byId.get(topic)) ?? Video;
  const gradientClass = gradientFor(topic);

  return (
    <div
      className={cn(
        "relative bg-gradient-to-br overflow-hidden",
        gradientClass,
        className,
      )}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
        />
      ) : videoUrl ? (
        <video
          src={videoUrl}
          className="absolute inset-0 size-full object-cover"
          preload="metadata"
          muted
          playsInline
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <IconComponent
            className={cn("text-white/90 drop-shadow-lg", iconClassName)}
          />
        </div>
      )}
    </div>
  );
}

interface ReelCardProps {
  reel: Reel;
  onEdit: () => void;
  onDelete: () => void;
}

function ReelCard({ reel: r, onEdit, onDelete }: ReelCardProps) {
  const { tr, lang } = useI18n();
  const { byId } = useReelCategories();
  const category = byId.get(r.topic);
  const IconComponent = categoryIcon(category);
  const categoryName = category ? categoryLabel(category, lang, tr) : r.topic;

  return (
    <article className="group rounded-3xl bg-white ring-1 ring-border/70 overflow-hidden transition-all hover:-translate-y-0.5 hover:ring-cherry-200 hover:shadow-lg hover:shadow-cherry-100/50">
      <div className="relative aspect-[9/14] overflow-hidden">
        <ReelVideoPreview
          assetPath={r.assetPath}
          coverUrl={r.coverImageUrl}
          topic={r.topic}
          className="size-full"
        />

        {/* overlay gradient */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/20 pointer-events-none" />

        {/* Featured Star */}
        {r.featured && (
          <div className="absolute top-3 right-3 flex items-center justify-center rounded-full bg-cherry-600 text-white p-1.5 shadow-md">
            <Sparkles className="size-3.5 fill-current" />
          </div>
        )}

        {/* Bottom info */}
        <div className="absolute bottom-0 inset-x-0 p-3 text-white space-y-2 text-right">
          <div className="flex items-center justify-between text-[10px] font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 backdrop-blur px-2 py-0.5" dir="rtl">
              <IconComponent className="size-3.5 ml-1" />
              <span>{categoryName}</span>
            </span>
            <span className="tabular-nums bg-black/40 px-1.5 py-0.5 rounded">
              {r.duration}
            </span>
          </div>
          <h3 className="font-semibold text-[13px] leading-snug line-clamp-2 drop-shadow">
            {r.title}
          </h3>
        </div>
      </div>

      <div className="p-3.5 space-y-3">
        <div className="flex items-center gap-2" dir="rtl">
          <div className="size-8 rounded-full bg-cherry-100 text-cherry-600 grid place-items-center text-[11px] font-bold shrink-0">
            {r.creator.initials}
          </div>
          <div className="flex-1 min-w-0 text-right">
            <div className="font-semibold text-[12px] truncate">
              {r.creator.name}
            </div>
            <div className="text-[10px] text-ink-muted truncate">
              {r.creator.handle}
            </div>
          </div>
          <ReelMenu onEdit={onEdit} onDelete={onDelete} />
        </div>

        <div className="grid grid-cols-4 gap-1 text-center">
          <Metric icon={Eye} value={formatCount(r.views)} />
          <Metric icon={Heart} value={formatCount(r.likes)} />
          <Metric icon={MessageCircle} value={formatCount(r.comments)} />
          <Metric icon={Bookmark} value={formatCount(r.saves)} />
        </div>
      </div>
    </article>
  );
}

function Metric({
  icon: Icon,
  value,
}: {
  icon: React.ElementType;
  value: string;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-lg bg-cherry-50/60 py-1.5">
      <Icon className="size-3 text-cherry-600" />
      <span className="text-[10px] font-bold tabular-nums">{value}</span>
    </div>
  );
}

function TrendingCard({ reel: r, rank }: { reel: Reel; rank: number }) {
  const { tr, lang } = useI18n();
  const { byId } = useReelCategories();
  const trendingCategory = byId.get(r.topic);
  return (
    <div className="relative rounded-3xl bg-white ring-1 ring-border/70 overflow-hidden p-3 flex items-center gap-3 hover:ring-cherry-200 transition-colors" dir="rtl">
      <div className="relative size-24 shrink-0 overflow-hidden rounded-2xl">
        <ReelVideoPreview
          assetPath={r.assetPath}
          coverUrl={r.coverImageUrl}
          topic={r.topic}
          className="size-full"
          iconClassName="size-10"
        />
        <div className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/50 text-white px-1 rounded z-10">
          {r.duration}
        </div>
      </div>
      <div className="flex-1 min-w-0 text-right">
        <div className="flex items-center gap-2 mb-1 justify-start">
          <span
            className={cn(
              "font-display font-extrabold text-lg leading-none",
              rank === 1
                ? "text-cherry-600"
                : rank === 2
                ? "text-violet-500"
                : "text-amber-500"
            )}
          >
            #{rank}
          </span>
          <span className="text-[10px] font-semibold rounded-full bg-cherry-50 text-cherry-600 px-2 py-0.5">
            {trendingCategory ? categoryLabel(trendingCategory, lang, tr) : r.topic}
          </span>
        </div>
        <h3 className="font-semibold text-[13px] leading-snug line-clamp-2">
          {r.title}
        </h3>
        <div className="mt-2 flex items-center gap-3 text-[11px] text-ink-muted justify-start">
          <span className="inline-flex items-center gap-1">
            <Eye className="size-3" /> {formatCount(r.views)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Heart className="size-3" /> {formatCount(r.likes)}
          </span>
        </div>
      </div>
    </div>
  );
}

interface TopicChipProps {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ElementType;
  count: number;
}

function TopicChip({
  active,
  onClick,
  label,
  icon: Icon,
  count,
}: TopicChipProps) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-xs font-semibold ring-1 transition-all cursor-pointer",
        active
          ? "bg-cherry-600 text-white ring-cherry-600 shadow-sm shadow-cherry-600/30"
          : "bg-white text-ink ring-border hover:ring-cherry-200 hover:text-cherry-600"
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span>{label}</span>
      <span
        className={cn(
          "rounded-full px-1.5 py-0 text-[10px] font-bold",
          active ? "bg-white/20 text-white" : "bg-cherry-100 text-cherry-600"
        )}
      >
        {count}
      </span>
    </button>
  );
}

interface ReelMenuProps {
  onEdit: () => void;
  onDelete: () => void;
}

function ReelMenu({ onEdit, onDelete }: ReelMenuProps) {
  const { tr } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={tr("خيارات")}
          className="size-7 rounded-full ring-1 ring-border grid place-items-center text-ink-muted hover:text-cherry-600 hover:ring-cherry-200 transition-colors cursor-pointer"
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="text-xs font-sans text-right">
        <DropdownMenuItem onClick={onEdit} className="text-right justify-end flex cursor-pointer">
          <Pencil className="size-3.5 ml-2" /> {tr("تعديل")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onDelete} className="text-rose-600 text-right justify-end flex cursor-pointer">
          <Trash2 className="size-3.5 ml-2" /> {tr("حذف")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface KpiCardProps {
  label: string;
  value: string;
  hint: string;
  icon: React.ElementType;
  hero?: boolean;
  tone?: "amber";
}

function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  hero,
  tone,
}: KpiCardProps) {
  return (
    <div
      className={cn(
        "rounded-2xl p-5 ring-1 relative overflow-hidden text-right",
        hero
          ? "bg-gradient-to-bl from-cherry-600 to-cherry-500 text-white ring-cherry-600/40"
          : "bg-white ring-border/70"
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "size-9 rounded-xl grid place-items-center",
            hero
              ? "bg-white/15 text-white"
              : tone === "amber"
              ? "bg-amber-100 text-amber-600"
              : "bg-cherry-100 text-cherry-600"
          )}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <div
        className={cn(
          "mt-3 text-[11px] font-semibold uppercase tracking-wider",
          hero ? "text-white/70" : "text-ink-muted"
        )}
      >
        {label}
      </div>
      <div
        className={cn(
          "font-display font-extrabold tracking-tight mt-1",
          hero ? "text-3xl" : "text-2xl"
        )}
      >
        {value}
      </div>
      <div
        className={cn(
          "text-[11px] mt-1",
          hero ? "text-white/70" : "text-ink-muted"
        )}
      >
        {hint}
      </div>
    </div>
  );
}
