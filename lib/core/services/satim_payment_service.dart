import 'package:cloud_functions/cloud_functions.dart';

import 'safe_log.dart';

class SatimCheckoutResult {
  const SatimCheckoutResult({
    required this.success,
    this.orderNumber,
    this.formUrl,
  });

  final bool success;
  final String? orderNumber;
  final String? formUrl;
}

/// CIB / Edahabia payments through SATIM-IPAY.
///
/// All credentials and the order amount live in the Cloud Function: the app
/// only sends the plan tier and gets back the payment page URL. The server
/// confirms the payment with SATIM and activates the subscription, so the
/// client never grants itself a plan.
class SatimPaymentService {
  static Future<SatimCheckoutResult> createCheckout({
    required String planTier,
    required String language,
  }) async {
    try {
      final callable = FirebaseFunctions.instanceFor(region: 'us-central1')
          .httpsCallable(
            'createSatimCheckout',
            options: HttpsCallableOptions(
              timeout: const Duration(seconds: 45),
            ),
          );
      final result = await callable.call<Object?>({
        'planTier': planTier,
        'language': language,
      });
      final data = result.data;
      if (data is Map && data['formUrl'] is String) {
        return SatimCheckoutResult(
          success: true,
          orderNumber: data['orderNumber'] as String?,
          formUrl: data['formUrl'] as String,
        );
      }
      return const SatimCheckoutResult(success: false);
    } on FirebaseFunctionsException catch (e) {
      safeDebugPrint('[Satim] Checkout failed: ${e.code}');
      return const SatimCheckoutResult(success: false);
    } catch (e) {
      safeDebugPrint('[Satim] Checkout failed: ${e.runtimeType}');
      return const SatimCheckoutResult(success: false);
    }
  }
}
