// Checkout payment capability env must be applied before any src module evaluates the app config.
// Imported first by integration tests that resolve the VNPAY sandbox capability in-process.
process.env.VNPAY_SANDBOX_ENABLED = 'true';
process.env.VNPAY_TMN_CODE = 'TEST1234';
process.env.VNPAY_HASH_SECRET = 'TEST_ONLY_VNPAY_SECRET';
process.env.VNPAY_RETURN_URL = 'https://merchant.example.test/payments/vnpay/return';
process.env.VNPAY_IPN_URL = 'https://merchant.example.test/api/payments/vnpay/ipn';
process.env.VNPAY_SERVER_IP = '127.0.0.1';
