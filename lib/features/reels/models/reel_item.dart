import 'legacy_reel_translations.dart';
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';

/// Icon keys shared with the admin console (`reelCategories.ts`).
const Map<String, IconData> reelCategoryIcons = {
  'vaccine': Icons.medical_services_rounded,
  'heart': Icons.favorite_rounded,
  'drop': Icons.bloodtype_rounded,
  'family': Icons.family_restroom_rounded,
  'baby': Icons.child_care_rounded,
  'food': Icons.restaurant_rounded,
  'sleep': Icons.bedtime_rounded,
  'puzzle': Icons.extension_rounded,
  'book': Icons.menu_book_rounded,
  'shield': Icons.shield_rounded,
  'sparkles': Icons.auto_awesome_rounded,
  'stethoscope': Icons.vaccines_rounded,
};

/// Category for educational reels.
///
/// The six built-in categories ship with the app. Admins can add more in the
/// console; those live in the Firestore `reel_categories` collection and are
/// merged in by `reelCategoriesProvider`. Equality is by [id].
class ReelCategory {
  const ReelCategory({
    required this.id,
    required this.labelFr,
    this.labelAr = '',
    this.labelEn = '',
    this.iconKey = 'sparkles',
    this.order = 0,
    this.builtIn = false,
  });

  final String id;
  final String labelFr;
  final String labelAr;
  final String labelEn;
  final String iconKey;
  final int order;
  final bool builtIn;

  static const vaccins = ReelCategory(
    id: 'vaccins',
    labelFr: 'Vaccins',
    iconKey: 'vaccine',
    builtIn: true,
  );
  static const grossessehta = ReelCategory(
    id: 'grossessehta',
    labelFr: 'Grossesse & HTA',
    iconKey: 'heart',
    builtIn: true,
  );
  static const grossessediabete = ReelCategory(
    id: 'grossessediabete',
    labelFr: 'Grossesse & Diabète',
    iconKey: 'drop',
    builtIn: true,
  );
  static const soutienEnfants = ReelCategory(
    id: 'soutienEnfants',
    labelFr: 'Soutenir ses enfants',
    iconKey: 'family',
    builtIn: true,
  );
  static const soinsQuotidiens = ReelCategory(
    id: 'soinsQuotidiens',
    labelFr: 'Soins quotidiens',
    iconKey: 'baby',
    builtIn: true,
  );
  static const nutrition = ReelCategory(
    id: 'nutrition',
    labelFr: 'Nutrition',
    iconKey: 'food',
    builtIn: true,
  );

  static const List<ReelCategory> builtIns = [
    vaccins,
    grossessehta,
    grossessediabete,
    soutienEnfants,
    soinsQuotidiens,
    nutrition,
  ];

  /// Resolves a Firestore category id. Unknown ids yield a placeholder so a
  /// reel keeps its category even before the custom list has loaded.
  static ReelCategory byId(Object? id) {
    if (id is! String || id.isEmpty) return vaccins;
    for (final c in builtIns) {
      if (c.id == id) return c;
    }
    return ReelCategory(id: id, labelFr: id);
  }

  factory ReelCategory.fromMap(String id, Map<String, dynamic> data) {
    String text(String key) {
      final v = data[key];
      return v is String ? v.trim() : '';
    }

    final order = data['order'];
    final fr = text('labelFr');
    return ReelCategory(
      id: id,
      labelFr: fr.isNotEmpty
          ? fr
          : (text('labelAr').isNotEmpty ? text('labelAr') : id),
      labelAr: text('labelAr'),
      labelEn: text('labelEn'),
      iconKey: reelCategoryIcons.containsKey(data['icon'])
          ? data['icon'] as String
          : 'sparkles',
      order: order is num ? order.toInt() : 0,
    );
  }

  IconData get icon => reelCategoryIcons[iconKey] ?? Icons.auto_awesome_rounded;

  /// Label in [language] (`ar` / `en` / `fr`), falling back to any filled one.
  String labelFor(String language) {
    final preferred = switch (language) {
      'ar' => labelAr,
      'en' => labelEn,
      _ => labelFr,
    };
    if (preferred.isNotEmpty) return preferred;
    for (final v in [labelFr, labelEn, labelAr]) {
      if (v.isNotEmpty) return v;
    }
    return id;
  }

  String shortLabelL10n(AppLocalizations l10n) {
    if (builtIn) {
      switch (id) {
        case 'vaccins':
          return l10n.reelCategoryVaccins;
        case 'grossessehta':
          return l10n.reelCategoryGrossesseHta;
        case 'grossessediabete':
          return l10n.reelCategoryGrossesseDiabete;
        case 'soutienEnfants':
          return l10n.reelCategorySoutien;
        case 'soinsQuotidiens':
          return l10n.reelCategorySoins;
        case 'nutrition':
          return l10n.reelCategoryNutrition;
      }
    }
    return labelFor(l10n.localeName);
  }

  @override
  bool operator ==(Object other) => other is ReelCategory && other.id == id;

  @override
  int get hashCode => id.hashCode;
}

/// Data model representing a single educational reel video.
class ReelItem {
  final String id;
  final String title;
  final String description;
  final Map<String, String> titles;
  final Map<String, String> descriptions;
  final String assetPath;
  final String author;
  final bool isFavorite;
  final int likeCount;
  final ReelCategory category;

  /// Optional cover image shown while the video loads.
  final String coverImageUrl;

  /// Optional gallery images added by the admin.
  final List<String> images;

  /// Vaccine codes this reel is relevant to (e.g. 'BCG', 'ROR'), used to
  /// filter reels opened from a specific vaccine's fiche. Empty for reels
  /// not tied to a specific vaccine.
  final List<String> vaccineTags;

  const ReelItem({
    required this.id,
    required this.title,
    required this.description,
    required this.assetPath,
    required this.category,
    this.titles = const {},
    this.descriptions = const {},
    this.author = 'Luckymam',
    this.isFavorite = false,
    this.likeCount = 0,
    this.coverImageUrl = '',
    this.images = const [],
    this.vaccineTags = const [],
  });

  String titleFor(String language) =>
      titles[language] ?? legacyReelText(id, language, 'title') ?? title;
  String descriptionFor(String language) =>
      descriptions[language] ??
      legacyReelText(id, language, 'description') ??
      description;

  factory ReelItem.fromMap(String id, Map<String, dynamic> data) {
    String text(dynamic value, [String fallback = '']) =>
        value is String ? value : fallback;
    Map<String, String> localized(String field) {
      final result = <String, String>{};
      for (final lang in ['fr', 'en', 'ar']) {
        final suffix = '${lang[0].toUpperCase()}${lang.substring(1)}';
        final translations = data['translations'];
        final nested = translations is Map ? translations[lang] : null;
        final raw = data[field];
        final value = text(
          data['$field$suffix'],
          text(
            data['${field}_$lang'],
            text(
              nested is Map ? nested[field] : null,
              text(raw is Map ? raw[lang] : null),
            ),
          ),
        );
        if (value.trim().isNotEmpty) result[lang] = value;
      }
      return result;
    }

    final titles = localized('title');
    final descriptions = localized('description');
    final likes = data['likeCount'] ?? data['likes'];
    final creator = data['creator'];
    return ReelItem(
      id: id,
      title: text(
        data['title'],
        titles['fr'] ?? titles.values.firstOrNull ?? '',
      ),
      description: text(
        data['description'],
        descriptions['fr'] ?? descriptions.values.firstOrNull ?? '',
      ),
      titles: titles,
      descriptions: descriptions,
      assetPath: text(data['assetPath']),
      author: text(
        data['author'],
        text(creator is Map ? creator['name'] : null, 'Luckymam'),
      ),
      category: ReelCategory.byId(data['category'] ?? data['topic']),
      coverImageUrl: text(data['coverImageUrl']).trim(),
      images: data['images'] is List
          ? (data['images'] as List)
                .whereType<String>()
                .where((u) => u.trim().isNotEmpty)
                .toList()
          : const [],
      likeCount: likes is num ? likes.toInt() : int.tryParse('$likes') ?? 0,
      vaccineTags: data['vaccineTags'] is List
          ? (data['vaccineTags'] as List).whereType<String>().toList()
          : const [],
    );
  }

  ReelItem copyWith({
    String? id,
    String? title,
    String? description,
    String? assetPath,
    String? author,
    bool? isFavorite,
    int? likeCount,
    ReelCategory? category,
    String? coverImageUrl,
    List<String>? images,
    List<String>? vaccineTags,
  }) {
    return ReelItem(
      titles: titles,
      descriptions: descriptions,
      id: id ?? this.id,
      title: title ?? this.title,
      description: description ?? this.description,
      assetPath: assetPath ?? this.assetPath,
      author: author ?? this.author,
      isFavorite: isFavorite ?? this.isFavorite,
      likeCount: likeCount ?? this.likeCount,
      category: category ?? this.category,
      coverImageUrl: coverImageUrl ?? this.coverImageUrl,
      images: images ?? this.images,
      vaccineTags: vaccineTags ?? this.vaccineTags,
    );
  }
}
