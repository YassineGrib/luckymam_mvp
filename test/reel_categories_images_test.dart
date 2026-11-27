import 'package:flutter_test/flutter_test.dart';
import 'package:lukymam_mvp/features/reels/models/reel_item.dart';

void main() {
  group('ReelCategory', () {
    test('built-in ids resolve to the built-in categories', () {
      expect(ReelCategory.byId('nutrition'), same(ReelCategory.nutrition));
      expect(ReelCategory.byId('soinsQuotidiens').builtIn, isTrue);
    });

    test('missing or empty id falls back to vaccins', () {
      expect(ReelCategory.byId(null), ReelCategory.vaccins);
      expect(ReelCategory.byId(''), ReelCategory.vaccins);
      expect(ReelCategory.byId(42), ReelCategory.vaccins);
    });

    test('unknown id becomes a placeholder that still compares by id', () {
      final c = ReelCategory.byId('abc123');
      expect(c.builtIn, isFalse);
      expect(c.id, 'abc123');
      expect(
        c,
        ReelCategory.fromMap('abc123', {'labelFr': 'Sommeil', 'icon': 'sleep'}),
      );
    });

    test('custom category picks the label for the language with fallbacks', () {
      final c = ReelCategory.fromMap('x', {
        'labelAr': 'النوم',
        'labelFr': 'Sommeil',
        'icon': 'sleep',
        'order': 3,
      });
      expect(c.labelFor('ar'), 'النوم');
      expect(c.labelFor('fr'), 'Sommeil');
      // No English label: falls back to French.
      expect(c.labelFor('en'), 'Sommeil');
      expect(c.iconKey, 'sleep');
      expect(c.order, 3);
    });

    test('unknown icon key falls back to sparkles', () {
      final c = ReelCategory.fromMap('x', {'labelAr': 'ا', 'icon': 'nope'});
      expect(c.iconKey, 'sparkles');
    });
  });

  group('ReelItem images and category', () {
    test('reads cover image, gallery and custom category id', () {
      final reel = ReelItem.fromMap('r1', {
        'title': 'T',
        'assetPath': 'https://example.com/v.mp4',
        'category': 'custom42',
        'coverImageUrl': ' https://example.com/c.jpg ',
        'images': ['https://example.com/1.jpg', 7, '', 'https://example.com/2.jpg'],
      });
      expect(reel.category.id, 'custom42');
      expect(reel.coverImageUrl, 'https://example.com/c.jpg');
      expect(reel.images, [
        'https://example.com/1.jpg',
        'https://example.com/2.jpg',
      ]);
    });

    test('images default to empty and survive copyWith', () {
      final reel = ReelItem.fromMap('r2', {'title': 'T', 'topic': 'nutrition'});
      expect(reel.images, isEmpty);
      expect(reel.coverImageUrl, isEmpty);
      expect(reel.category, ReelCategory.nutrition);
      final withImages = ReelItem.fromMap('r3', {
        'images': ['https://example.com/a.jpg'],
      }).copyWith(isFavorite: true);
      expect(withImages.images, hasLength(1));
    });
  });
}
