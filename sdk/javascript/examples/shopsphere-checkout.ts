import { FeatureFlagClient } from '../src';

/**
 * ShopSphere Demo Checkout Integration
 *
 * Run against your local backend:
 *   $env:FEATURE_FLAG_SDK_KEY="ff_srv_your_key_here"
 *   npm run example:shopsphere --workspace=@ff-platform/sdk-js
 */
async function runShopSphereCheckoutDemo(): Promise<void> {
  const sdkKey = process.env.FEATURE_FLAG_SDK_KEY;
  if (!sdkKey) {
    console.error(
      'Missing FEATURE_FLAG_SDK_KEY. Create a SERVER SDK key via Swagger UI or API and set FEATURE_FLAG_SDK_KEY.'
    );
    process.exit(1);
  }

  const baseUrl = process.env.FEATURE_FLAG_API_URL ?? 'http://localhost:3000';
  const mode = (process.env.FEATURE_FLAG_SDK_MODE as 'remote' | 'local' | undefined) ?? 'local';

  const client = new FeatureFlagClient({
    sdkKey,
    baseUrl,
    mode,
    refreshIntervalMs: 30_000,
    logger: {
      info: (msg, meta) => console.log(`[SDK INFO] ${msg}`, meta ?? ''),
      warn: (msg, meta) => console.warn(`[SDK WARN] ${msg}`, meta ?? '')
    }
  });

  await client.initialize();

  const shoppers = [
    {
      userId: 'customer_1001',
      attributes: { plan: 'premium', country: 'India' },
      groupKeys: ['beta_testers']
    },
    {
      userId: 'customer_1002',
      attributes: { plan: 'free', country: 'India' }
    },
    {
      userId: 'customer_1003',
      attributes: { plan: 'premium', country: 'Singapore' }
    }
  ];

  console.log(`\n=== ShopSphere Checkout Evaluation (mode=${mode}, configVersion=${client.getConfigVersion()}) ===`);
  for (const shopper of shoppers) {
    const newCheckout = await client.getEvaluationDetails('new_checkout', false, shopper);
    const banner = await client.getStringValue(
      'checkout_banner_copy',
      'Standard Checkout',
      shopper
    );

    console.log({
      userId: shopper.userId,
      newCheckout: newCheckout.value,
      reason: newCheckout.reason,
      banner
    });
  }

  client.close();
}

void runShopSphereCheckoutDemo();
